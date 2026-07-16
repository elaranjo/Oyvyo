import type { ActionAgent, ActionCommand } from '../agents/action_agent';
import type { BrowserManager } from '../core/browser_manager';
import type { OllamaClient } from './ollama_client';
import { t } from '../i18n/i18n';

const ALLOWED_COMMAND_TYPES: ActionCommand['type'][] = [
  'click',

  'clickId',
  'move',
  'scroll',
  'replaceText',
  'type',
  'toggleMode',
  'navigate',
  'goBack',
  'goForward',
  'reload',
  'checkCDP',
];

/**
 * JSON Schema da resposta do agente. Providers com structured output nativo
 * (Anthropic json_schema, Gemini responseSchema) usam isto pra garantir JSON
 * válido; os demais seguem só a instrução do system prompt.
 */
export const AGENT_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'Resposta curta em pt-BR para o usuário' },
    plan: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          description: { type: 'string' },
          action: { type: 'string' },
          status: {
            type: 'string',
            enum: ['pending', 'in_progress', 'completed', 'failed'],
          },
          successCriteria: { type: 'string' },
        },
        required: ['id', 'description', 'action', 'status', 'successCriteria'],
        additionalProperties: false,
      },
    },
    currentStep: { type: 'integer' },
    mode: { type: 'string', enum: ['analyze', 'execute_plan', 'verify_result'] },
    commands: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...ALLOWED_COMMAND_TYPES] },
          data: {
            type: 'object',
            properties: {
              url: { type: 'string' },
              id: { type: 'integer' },
              text: { type: 'string' },
              submit: { type: 'boolean' },
              amount: { type: 'number' },
              x: { type: 'number' },
              y: { type: 'number' },
              dx: { type: 'number' },
              dy: { type: 'number' },
              relative: { type: 'boolean' },
              button: { type: 'string', enum: ['left', 'right', 'middle'] },
              mode: { type: 'string', enum: ['AI', 'USER'] },
            },
            additionalProperties: false,
          },
        },
        required: ['type'],
        additionalProperties: false,
      },
    },
  },
  required: ['reply', 'plan', 'commands'],
  additionalProperties: false,
};

export interface ParsedAgentResponse {
  reply: string;
  commands: ActionCommand[];
  plan: PlanStep[];
  currentStep: number;
  mode: string;
}

export interface CommandVerificationResult {
  outcome: 'passed' | 'failed' | 'skipped';
  detail: string;
}

export interface CommandExecutionSummary {
  command: ActionCommand;
  result: 'success' | 'error';
  error?: string;
  verification?: CommandVerificationResult;
  attempt: number;
}

export type AssistantProgressEvent =
  | { type: 'planReady'; plan: ActionCommand[]; attempt: number }
  | { type: 'commandStart'; index: number; total: number; command: ActionCommand; attempt: number }
  | { type: 'commandEnd'; index: number; total: number; summary: CommandExecutionSummary; attempt: number }
  | { type: 'complete'; execution: CommandExecutionSummary[]; success: boolean; attempt: number }
  | { type: 'retry'; reason: string; attempt: number }
  | { type: 'aborted'; reason: 'fallback' | 'no-commands'; raw: string };

type AssistantProgressCallback = (event: AssistantProgressEvent) => void;

function normalizeUrlForCompare(url: string): string {
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, '');
    const search = parsed.search ?? '';
    return `${parsed.origin}${pathname}${search}`;
  } catch {
    return url.replace(/\/$/, '');
  }
}

function normalizeText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, ''); // Remove diacritics (accents)
}

async function waitForDomReady(
  deps: AssistantExecutionDeps,
  timeoutMs: number = 5_000,
): Promise<void> {
  if (!deps.browserManager) {
    return;
  }

  const start = Date.now();
  const relaxedThreshold = timeoutMs / 2;

  while (Date.now() - start < timeoutMs) {
    try {
      const readyState = await deps.browserManager.evaluate<string>('document.readyState');
      if (readyState === 'complete') {
        return;
      }
      if (readyState === 'interactive' && Date.now() - start > relaxedThreshold) {
        return;
      }
    } catch (error) {
      deps.log({
        event: 'dom-wait-warning',
        error: error instanceof Error ? error.message : String(error),
      });
    }

    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  deps.log({ event: 'dom-wait-timeout', timeoutMs });
}

async function waitForLocationChange(
  deps: AssistantExecutionDeps,
  previousUrl: string | null,
  timeoutMs: number = 10_000,
): Promise<string | null> {
  if (!deps.browserManager) {
    return null;
  }

  const start = Date.now();
  const normalizedPrevious = previousUrl ? normalizeUrlForCompare(previousUrl) : null;

  while (Date.now() - start < timeoutMs) {
    try {
      const href = await deps.browserManager.evaluate<string>('window.location.href');
      if (typeof href === 'string') {
        const normalizedCurrent = normalizeUrlForCompare(href);
        if (!normalizedPrevious || normalizedCurrent !== normalizedPrevious) {
          return href;
        }
      }
    } catch (error) {
      deps.log({
        event: 'navigation-wait-warning',
        error: error instanceof Error ? error.message : String(error),
      });
    }

    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  deps.log({ event: 'navigation-wait-timeout', timeoutMs, previousUrl });
  return null;
}

function summarizeExecution(execution: CommandExecutionSummary[]): string {
  const issues = execution.filter(
    (item) => item.result !== 'success' || item.verification?.outcome === 'failed',
  );

  if (issues.length === 0) {
    return 'Comandos executados, porém a verificação não confirmou o resultado esperado.';
  }

  return issues
    .map((item) => {
      const index = execution.indexOf(item) + 1;
      const parts = [`passo ${index} (${item.command.type})`];
      if (item.error) {
        parts.push(`erro: ${item.error}`);
      }
      if (item.verification) {
        parts.push(
          `verificação: ${item.verification.outcome} — ${item.verification.detail}`,
        );
      }
      return parts.join(' | ');
    })
    .join(' || ');
}

function buildRetryPrompt(basePrompt: string, attempt: number, summary: string): string {
  if (!summary.trim()) {
    return basePrompt;
  }

  const marker = 'Assistant:';
  const previousAttempt = Math.max(1, attempt - 1);
  const observation = `Observação após a tentativa ${previousAttempt}: ${summary}. Ajuste o plano para superar esse ponto e confirme o resultado antes de finalizar.\n`;

  if (basePrompt.endsWith(marker)) {
    return `${basePrompt.slice(0, -marker.length)}${observation}${marker}`;
  }

  return `${basePrompt}\n${observation}${marker}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

// function removed

async function verifyCommand(
  command: ActionCommand,
  deps: AssistantExecutionDeps,
  previousUrl: string | null,
): Promise<{ result?: CommandVerificationResult; currentUrl?: string } | null> {
  if (!deps.browserManager) {
    return null;
  }

  try {
    const currentUrl = await deps.browserManager.evaluate<string>('window.location.href');
    let verification: CommandVerificationResult | undefined;

    // Pure Visual Agent: Only verify URL changes, no DOM scraping
    if (command.type === 'navigate') {
      if (typeof currentUrl === 'string') {
        const normalizedCurrent = normalizeUrlForCompare(currentUrl);
        const expected = normalizeUrlForCompare(command.data.url);
        verification = normalizedCurrent === expected
          ? { outcome: 'passed', detail: 'Navegação chegou na URL esperada.' }
          : {
            outcome: 'failed',
            detail: `URL atual (${currentUrl ?? 'desconhecida'}) não corresponde ao destino esperado (${command.data.url}).`,
          };
      }
    } else if (command.type === 'replaceText' || command.type === 'type') {
      const data = command.data as { text: string; submit?: boolean };
      if (data.submit) {
        // Only verify navigation occurred, no content scraping
        const normalizedPrevious = previousUrl ? normalizeUrlForCompare(previousUrl) : null;
        const normalizedCurrent = currentUrl ? normalizeUrlForCompare(currentUrl) : null;

        const success = normalizedPrevious && normalizedCurrent && normalizedPrevious !== normalizedCurrent;

        verification = success
          ? {
            outcome: 'passed',
            detail: 'Comando de texto com submit executado, navegação detectada.',
          }
          : {
            outcome: 'skipped',
            detail: 'Comando executado. Verificação visual pendente.',
          };
      } else {
        verification = {
          outcome: 'passed',
          detail: 'Entrada de texto executada.',
        };
      }
    } else if (command.type === 'click' || command.type === 'clickId') {
      // Check if navigation occurred
      const normalizedPrevious = previousUrl ? normalizeUrlForCompare(previousUrl) : null;
      const normalizedCurrent = currentUrl ? normalizeUrlForCompare(currentUrl) : null;

      if (normalizedPrevious && normalizedCurrent && normalizedPrevious !== normalizedCurrent) {
        verification = {
          outcome: 'passed',
          detail: `Clique resultou em navegação para ${currentUrl}.`,
        };
      } else {
        verification = {
          outcome: 'passed',
          detail: 'Clique executado.',
        };
      }
    }

    if (!verification && typeof currentUrl === 'string' && previousUrl && command.type !== 'navigate') {
      verification = {
        outcome: 'passed',
        detail: 'Comando executado.',
      };
    }

    return {
      result: verification,
      currentUrl: typeof currentUrl === 'string' ? currentUrl : previousUrl ?? undefined,
    };
  } catch (error) {
    deps.log({
      event: 'verification-error',
      command,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export interface PlanStep {
  id: string;
  description: string;
  action: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  successCriteria: string;
  result?: string;
}

export interface ExecutionPlan {
  steps: PlanStep[];
  currentStep: number;
  mode: 'analyze' | 'execute_plan' | 'verify_result';
}

export function parseAgentResponse(raw: string): ParsedAgentResponse | null {
  try {
    const parsed = JSON.parse(raw) as any;
    if (!parsed || typeof parsed.reply !== 'string') {
      return null;
    }

    // Extrair comandos se existirem
    const rawCommands = Array.isArray(parsed.commands) ? parsed.commands : [];
    const commands = rawCommands.filter((cmd: any) =>
      cmd && typeof cmd.type === 'string' && ALLOWED_COMMAND_TYPES.includes(cmd.type)
    );

    // Extrair plano de ação se existir
    const plan = Array.isArray(parsed.plan) ? parsed.plan : [];
    const currentStep = typeof parsed.currentStep === 'number' ? parsed.currentStep : 0;
    const mode = typeof parsed.mode === 'string' ? parsed.mode : 'analyze';

    // Mostrar plano no console para debug
    if (plan.length > 0) {
      console.log('[AgentResponse] Plano de ação:', JSON.stringify(plan, null, 2));
    }

    return {
      reply: parsed.reply,
      commands: commands,
      plan: plan,
      currentStep: currentStep,
      mode: mode,
    };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[AgentResponse] Failed to parse structured response', error);
    return null;
  }
}

export interface AssistantExecutionDeps {
  actionAgent: Pick<ActionAgent, 'execute' | 'interpret'> | null;
  log: (entry: Record<string, unknown>) => void;
  browserManager?: Pick<BrowserManager, 'evaluate'>;
  progress?: AssistantProgressCallback;
}

export interface AssistantInteractionResult {
  raw: string;
  reply: string;
  parsed: ParsedAgentResponse | null;
  mode: 'parsed' | 'aborted' | 'none' | 'analyze' | 'execute_plan' | 'verify_result';
  execution: CommandExecutionSummary[];
  success: boolean;
  plan?: PlanStep[];
  currentStep?: number;
}

async function executeCommands(
  commands: ActionCommand[],
  deps: AssistantExecutionDeps,
  attempt: number,
): Promise<CommandExecutionSummary[]> {
  if (!deps.actionAgent) {
    return [];
  }

  const summaries: CommandExecutionSummary[] = [];
  let lastKnownUrl: string | null = null;
  const { progress } = deps;
  const total = commands.length;

  if (deps.browserManager) {
    try {
      const url = await deps.browserManager.evaluate<string>('window.location.href');
      if (typeof url === 'string') {
        lastKnownUrl = url;
      }
    } catch (error) {
      deps.log({
        event: 'verification-warning',
        detail: 'Falha ao capturar URL inicial.',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  for (let index = 0; index < commands.length; index += 1) {
    const command = commands[index];
    const summary: CommandExecutionSummary = {
      command,
      result: 'success',
      attempt,
    };
    await waitForDomReady(deps);
    progress?.({ type: 'commandStart', index, total, command, attempt });
    try {
      await deps.actionAgent.execute(command);
      deps.log({ event: 'command-executed', command });

      const expectsNavigation =
        command.type === 'navigate' ||
        ((command.type === 'replaceText' || command.type === 'type') &&
          Boolean((command.data as { submit?: boolean }).submit));
      if (expectsNavigation) {
        const navigatedUrl = await waitForLocationChange(deps, lastKnownUrl);
        if (navigatedUrl) {
          lastKnownUrl = navigatedUrl;
        }
      }

      await waitForDomReady(deps);
      const verification = await verifyCommand(command, deps, lastKnownUrl);
      if (verification?.result) {
        summary.verification = verification.result;
        deps.log({
          event: 'command-verified',
          command,
          verification: summary.verification,
        });
      }
      if (verification?.currentUrl) {
        lastKnownUrl = verification.currentUrl;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      summary.result = 'error';
      summary.error = message;
      deps.log({ event: 'command-error', command, error: message });
      // eslint-disable-next-line no-console
      console.error('[AgentResponse] Failed to execute command', command, error);
    }

    summaries.push(summary);
    progress?.({ type: 'commandEnd', index, total, summary, attempt });
  }

  return summaries;
}

// fallbackInterpretation removed. We favor pure structured LLM outputs.

export async function runAssistantInteraction(options: {
  ollamaClient: any; // Using any for flexibility between OllamaClient and EmbeddedModels
  providerName?: string;
  prompt: string;
  model: string;
  deps: AssistantExecutionDeps;
  localModels?: any; // Tipo simplificado para LocalModels
}): Promise<AssistantInteractionResult> {
  const { ollamaClient, prompt, model, deps, localModels } = options;
  const providerName = options.providerName ?? 'ollama';
  const basePrompt = prompt;
  const maxAttempts = 2; // retries dentro de um mesmo passo do plano
  const maxRounds = 6; // limite de passos/re-consultas por interação

  // Usar modelos locais se disponíveis
  const useLocalModels = localModels && deps.browserManager;
  let promptForAttempt = basePrompt;
  let lastParsed: ParsedAgentResponse | null = null;
  let lastExecution: CommandExecutionSummary[] = [];
  let lastRaw = '';
  let round = 1;
  const allExecution: CommandExecutionSummary[] = [];

  // Estado atual da página (Set-of-Marks re-marcado) para continuar o plano.
  const buildPageContextBlock = async (): Promise<string> => {
    if (!useLocalModels) return '';
    try {
      const analysis = await localModels.analyzePageContent();
      if (!analysis) return '';
      let ctx = `Descrição visual: ${analysis.description || analysis.mainContent || ''}\n`;
      if (Array.isArray(analysis.elements) && analysis.elements.length > 0) {
        ctx += 'Elementos interativos marcados (use "clickId" com estes números):\n';
        analysis.elements.slice(0, 20).forEach((el: any) => {
          ctx += `- ID ${el.text ?? '?'}: ${el.type}\n`;
        });
      }
      return ctx;
    } catch (error) {
      console.warn('[AssistantResponse] Falha ao reanalisar página para continuação:', error);
      return '';
    }
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    // Preferir usar o método 'chat' se estiver disponível (melhor para Ollama Cloud)
    let result: { response: string };
    try {
      console.log(`[AssistantResponse] Chamando provider "${providerName}" (modelo: ${model}, tentativa: ${attempt})`);
      if ((ollamaClient as any).chat) {
        result = await (ollamaClient as any).chat({
          messages: [{ role: 'user', content: promptForAttempt }],
          model,
          format: 'json',
          schema: AGENT_RESPONSE_SCHEMA,
        });
      } else {
        result = await (ollamaClient as any).generate({
          prompt: promptForAttempt,
          model,
          format: 'json',
          schema: AGENT_RESPONSE_SCHEMA,
        });
      }
      console.log(t('assistant_response.received'));
    } catch (ollamaError) {
      const errorMessage = ollamaError instanceof Error ? ollamaError.message : String(ollamaError);
      console.error(`[AssistantResponse] Erro ao chamar provider "${providerName}":`, errorMessage);
      deps.log?.({ event: 'model-error', provider: providerName, error: errorMessage, model, attempt });

      // Return error to user instead of failing silently
      const hint =
        providerName === 'ollama'
          ? ' Verifique se o Ollama está rodando em http://localhost:11434'
          : '';
      return {
        reply: `Erro ao chamar o modelo "${model}" (provider ${providerName}): ${errorMessage}.${hint}`,
        success: false,
        mode: 'aborted',
        parsed: null,
        execution: [],
        raw: '',
      };
    }
    lastRaw = result.response;
    const parsed = parseAgentResponse(result.response);

    // Um passo "informativo" (ex: só verificação) pode vir sem comandos — se
    // ainda há passos pendentes no plano, isso não é o fim da interação.
    const stepHasPendingWork =
      !!parsed &&
      parsed.mode === 'execute_plan' &&
      Array.isArray(parsed.plan) &&
      parsed.plan.length > 0 &&
      parsed.currentStep < parsed.plan.length;

    if (parsed && (parsed.commands.length > 0 || stepHasPendingWork)) {
      console.log('[AssistantResponse] Comandos recebidos para execução:', JSON.stringify(parsed.commands, null, 2));
      console.log('[AssistantResponse] Plano de ação:', JSON.stringify(parsed.plan, null, 2));
      deps.progress?.({ type: 'planReady', plan: parsed.commands, attempt });
      const execution = await executeCommands(parsed.commands, deps, attempt);
      allExecution.push(...execution);
      lastParsed = parsed;
      lastExecution = execution;

      // Verificar se todos os comandos foram executados com sucesso
      const executionSuccess = execution.every(
        (item) =>
          item.result === 'success' &&
          (!item.verification || item.verification.outcome !== 'failed'),
      );

      // Verificação final do resultado após todos os comandos
      let finalVerificationSuccess = executionSuccess;

      // Pure Visual Agent: Rely on VLM to evaluate success visually
      // No DOM scraping for results verification

      deps.progress?.({ type: 'complete', execution, success: finalVerificationSuccess, attempt });

      if (finalVerificationSuccess) {
        // Plano multi-passo: o modelo devolve só os comandos do passo atual.
        // Enquanto houver passos pendentes, reanalisa a página e re-consulta
        // o modelo para o próximo passo — sem isso o agente para no passo 1.
        const planSteps = Array.isArray(parsed.plan) ? parsed.plan.length : 0;
        const hasPendingSteps =
          parsed.mode === 'execute_plan' && planSteps > 0 && parsed.currentStep < planSteps;
        if (hasPendingSteps && round < maxRounds) {
          round += 1;
          const nextStep = parsed.currentStep + 1;
          console.log(`[AssistantResponse] Passo ${parsed.currentStep}/${planSteps} concluído; continuando para o passo ${nextStep} (round ${round})`);
          deps.progress?.({ type: 'planReady', plan: parsed.commands, attempt });
          const pageCtx = await buildPageContextBlock();
          promptForAttempt = `${basePrompt}

[CONTINUAÇÃO DO PLANO — passo ${nextStep} de ${planSteps}]
Plano em execução: ${JSON.stringify(parsed.plan)}
Passos até ${parsed.currentStep} já foram executados com sucesso. Resultado: ${summarizeExecution(execution)}

Estado atual da página (elementos re-marcados; IDs antigos não valem mais):
${pageCtx}
Responda com os comandos apenas do passo ${nextStep} (currentStep=${nextStep}). Não repita passos concluídos.`;
          attempt = 0; // reinicia as tentativas para o novo passo
          continue;
        }

        // Verificar se temos resultados de busca para incluir no relatório
        const searchResultsLog = allExecution
          .filter(item => item.verification?.detail?.includes('Encontrados'))
          .pop();

        let enhancedReply = parsed.reply;

        // Se encontramos resultados de busca, adicionar ao relatório
        if (searchResultsLog && searchResultsLog.verification?.detail) {
          const resultInfo = searchResultsLog.verification.detail;
          enhancedReply = `${parsed.reply}\n\nRelatório: ${resultInfo}`;
        }

        return {
          raw: result.response,
          reply: enhancedReply,
          parsed,
          mode: 'parsed',
          execution: allExecution,
          success: true,
        };
      }

      const summary = summarizeExecution(execution);
      if (attempt < maxAttempts) {
        deps.progress?.({ type: 'retry', reason: summary, attempt: attempt + 1 });
        // Adicionar contexto específico sobre o que falhou na verificação
        const failedVerifications = execution
          .filter(item => item.verification?.outcome === 'failed')
          .map(item => `${item.command.type}: ${item.verification?.detail}`)
          .join(' | ');

        const enhancedSummary = failedVerifications
          ? `${summary}
Detalhes específicos: ${failedVerifications}`
          : summary;

        promptForAttempt = buildRetryPrompt(basePrompt, attempt + 1, enhancedSummary);
        continue;
      }

      // Retries do passo atual esgotados. Se ainda há passos pendentes no
      // plano, não aborta a interação inteira — segue pro próximo passo
      // avisando o modelo do que falhou, em vez de travar o plano aqui.
      const planStepsAfterFailure = Array.isArray(parsed.plan) ? parsed.plan.length : 0;
      const hasPendingStepsAfterFailure =
        parsed.mode === 'execute_plan' &&
        planStepsAfterFailure > 0 &&
        parsed.currentStep < planStepsAfterFailure;
      if (hasPendingStepsAfterFailure && round < maxRounds) {
        round += 1;
        const nextStep = parsed.currentStep + 1;
        console.log(`[AssistantResponse] Passo ${parsed.currentStep}/${planStepsAfterFailure} falhou após ${maxAttempts} tentativas; seguindo para o passo ${nextStep} (round ${round})`);
        deps.progress?.({ type: 'retry', reason: `Passo ${parsed.currentStep} falhou: ${summary}`, attempt: 1 });
        const pageCtx = await buildPageContextBlock();
        promptForAttempt = `${basePrompt}

[CONTINUAÇÃO DO PLANO — passo ${nextStep} de ${planStepsAfterFailure}]
Plano em execução: ${JSON.stringify(parsed.plan)}
O passo ${parsed.currentStep} falhou mesmo após ${maxAttempts} tentativas. Motivo: ${summary}
Decida se deve tentar novamente esse passo de outra forma ou seguir para o passo ${nextStep}.

Estado atual da página (elementos re-marcados; IDs antigos não valem mais):
${pageCtx}
Responda com os comandos apenas do passo ${nextStep} (currentStep=${nextStep}), a menos que precise refazer o passo ${parsed.currentStep}.`;
        attempt = 0;
        continue;
      }

      return {
        raw: result.response,
        reply: `${parsed.reply} (A ação falhou mesmo após ${maxAttempts} tentativas. Motivo: ${summary})`,
        parsed,
        mode: 'parsed',
        execution: allExecution,
        success: false,
      };
    }

    if (!parsed) {
      deps.progress?.({ type: 'aborted', reason: 'no-commands', raw: result.response });
      return {
        raw: result.response,
        reply: result.response,
        parsed: null,
        mode: 'aborted',
        execution: [],
        success: false,
      };
    }

    deps.progress?.({ type: 'planReady', plan: parsed.commands, attempt });
    deps.progress?.({ type: 'complete', execution: [], success: true, attempt });
    return {
      raw: result.response,
      reply: parsed.reply,
      parsed,
      mode: 'parsed',
      execution: [],
      success: true,
    };
  }

  return {
    raw: lastRaw,
    reply: lastParsed?.reply ?? 'Não consegui concluir a ação solicitada.',
    parsed: lastParsed,
    mode: lastParsed ? 'parsed' : 'aborted',
    execution: allExecution.length > 0 ? allExecution : lastExecution,
    success: false,
  };
}

export function buildSystemPrompt(): string {
  return `You are the Ybytu automation assistant. Output strictly minified JSON (no code fences, no additional prose) and nothing else. Keep the reply natural and conversational in Brazilian Portuguese. The JSON must follow this schema:
{"reply":"<resposta curta em pt-br>","plan":[{"id":"1","description":"<descrição>","action":"<ação>","status":"pending","successCriteria":"<critério>"}],"commands":[{"type":"navigate","data":{"url":"https://example.com"}},{"type":"clickId","data":{"id":42}},{"type":"replaceText","data":{"text":"hello","submit":true}},{"type":"type","data":{"text":"hello","submit":true}},{"type":"scroll","data":{"amount":400}},{"type":"move","data":{"dx":50,"dy":0,"relative":true}},{"type":"toggleMode","data":{"mode":"AI"}},{"type":"goBack"},{"type":"goForward"},{"type":"reload"},{"type":"checkCDP"}]}

CRITICAL VISUAL AGENT RULES:
1. You are a PURELY VISUAL AGENT. You ONLY interact with elements you can SEE marked with red IDs [N].
2. ALL clickable elements are tagged with a visual ID. To click, use ONLY {"type":"clickId","data":{"id":N}}.
3. FORBIDDEN COMMANDS: "clickResult" and "click" with "selector" DO NOT EXIST. They will fail silently.
4. For search fields: ALWAYS use "submit":true when typing to auto-submit. Example: {"type":"type","data":{"text":"search query","submit":true}}
5. If an element is not visible, use {"type":"scroll","data":{"amount":400}} to find it.
6. Do NOT invent coordinates. Use visual IDs from the Set-of-Marks overlay.

Only include commands that are strictly required, in the exact order they must be executed. Omit unknown fields. Use an empty array for commands when no action is needed. The "plan" field is mandatory and should contain the high-level steps.

MULTI-STEP PLANS: also output "mode" and "currentStep". For plans with more than one step, set "mode":"execute_plan", put in "commands" ONLY the commands for the current step, and set "currentStep" to that step's number (1-based). After each step executes you will be called again with the fresh page state (new visual IDs) to provide the next step's commands. When the final step is done, set "currentStep" to the total number of steps.

Example 1
User: abrir github.com
Assistant: {"reply":"Abrindo o GitHub pra você","plan":[{"id":"1","description":"Navegar para GitHub","action":"navigate","status":"pending","successCriteria":"URL contém github.com"}],"commands":[{"type":"navigate","data":{"url":"https://github.com"}}]}

Example 2
User: clique no segundo resultado da busca
Assistant: {"reply":"Clicando no segundo resultado (ID 15)","plan":[{"id":"1","description":"Clicar no resultado visual ID 15","action":"clickId","status":"pending","successCriteria":"Página do resultado aberta"}],"commands":[{"type":"clickId","data":{"id":15}}]}

Example 3
User: pesquise por koalas
Assistant: {"reply":"Pesquisando por koalas","plan":[{"id":"1","description":"Digitar 'koalas' e submeter busca","action":"type","status":"pending","successCriteria":"Resultados exibidos"}],"commands":[{"type":"type","data":{"text":"koalas","submit":true}}]}

Example 4
User: diga olá e aguarde instruções
Assistant: {"reply":"Olá! Fico de prontidão por aqui.","plan":[],"commands":[]}`;
}
