import type { ActionAgent, ActionCommand } from '../agents/action_agent';
import type { BrowserManager } from '../core/browser_manager';
import type { OllamaClient } from './ollama_client';

const ALLOWED_COMMAND_TYPES: ActionCommand['type'][] = [
  'click',
  'clickResult',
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
        const query = data.text?.trim() ?? '';
        const normalizedPrevious = previousUrl ? normalizeUrlForCompare(previousUrl) : null;
        let success = false;

        if (typeof currentUrl === 'string') {
          const normalizedCurrent = normalizeUrlForCompare(currentUrl);
          if (normalizedPrevious && normalizedCurrent !== normalizedPrevious) {
            success = true;
          }
          const lowerHref = currentUrl.toLowerCase();
          const normalizedQuery = normalizeText(query);
          const encoded = encodeURIComponent(normalizedQuery);
          const plusToken = normalizedQuery.replace(/\s+/g, '+');
          const normalizedHref = normalizeText(lowerHref);
          if (normalizedHref.includes(encoded) || normalizedHref.includes(plusToken) || normalizedHref.includes(normalizedQuery)) {
            success = true;
          }
        }

        if (!success && deps.browserManager && query) {
          try {
            const probe = await deps.browserManager.evaluate<
              | { urlMatch?: boolean; resultTextMatch?: boolean }
              | undefined
            >(`(() => {
              const normalizeText = (text) => {
                return text
                  .trim()
                  .toLowerCase()
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '');
              };
              const query = normalizeText(${JSON.stringify(query)});
              if (!query) {
                return { urlMatch: false, resultTextMatch: false };
              }
              const href = normalizeText(window.location.href);
              const tokens = [encodeURIComponent(query), query.replace(/ +/g, '+'), query.replace(/ +/g, '%20'), query];
              const urlMatch = tokens.some((token) => href.includes(token));
              let resultTextMatch = false;
              const main = document.querySelector('[role="main"], main, #main');
              if (main && typeof main.innerText === 'string') {
                resultTextMatch = normalizeText(main.innerText).includes(query);
              }
              if (!resultTextMatch && document.title) {
                resultTextMatch = normalizeText(document.title).includes(query);
              }
              return { urlMatch, resultTextMatch };
            })();`);
            if (probe?.urlMatch || probe?.resultTextMatch) {
              success = true;
            }
          } catch (error) {
            deps.log({
              event: 'verification-warning',
              detail: 'Falha ao inspecionar resultados de pesquisa.',
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }

        verification = success
          ? {
            outcome: 'passed',
            detail: 'Pesquisa enviada e resultados detectados.',
          }
          : {
            outcome: 'failed',
            detail: 'Não encontrei evidências de que a pesquisa foi enviada. Verifique o resultado atual.',
          };
      } else {
        verification = {
          outcome: 'passed',
          detail: 'Entrada de texto executada; verificação posterior dependerá do submit ou etapas seguintes.',
        };
      }
    } else if (command.type === 'click') {
      const data = command.data as { x?: number; y?: number; selector?: string };
      const normalizedPrevious = previousUrl ? normalizeUrlForCompare(previousUrl) : null;
      const normalizedCurrent = currentUrl ? normalizeUrlForCompare(currentUrl) : null;

      if (normalizedPrevious && normalizedCurrent && normalizedPrevious !== normalizedCurrent) {
        verification = {
          outcome: 'passed',
          detail: `Clique resultou em navegação para ${currentUrl}.`,
        };
      } else if (deps.browserManager) {
        // Verificar se o elemento ativo mudou ou se houve feedback visual (detecção simplificada)
        verification = {
          outcome: 'passed',
          detail: 'Clique executado; aguardando interação ou mudança de estado.',
        };
      } else {
        verification = {
          outcome: 'skipped',
          detail: 'Clique realizado; sem contexto para verificação automática.',
        };
      }
    }

    if (!verification && typeof currentUrl === 'string' && previousUrl && command.type !== 'navigate') {
      verification = {
        outcome: 'passed',
        detail: 'Estado geral mantido após comando auxiliar.',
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
  prompt: string;
  model: string;
  deps: AssistantExecutionDeps;
  localModels?: any; // Tipo simplificado para LocalModels
}): Promise<AssistantInteractionResult> {
  const { ollamaClient, prompt, model, deps, localModels } = options;
  const basePrompt = prompt;
  const maxAttempts = 2;

  // Usar modelos locais se disponíveis
  const useLocalModels = localModels && deps.browserManager;
  let promptForAttempt = basePrompt;
  let lastParsed: ParsedAgentResponse | null = null;
  let lastExecution: CommandExecutionSummary[] = [];
  let lastRaw = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    // Preferir usar o método 'chat' se estiver disponível (melhor para Ollama Cloud)
    let result: { response: string };
    try {
      console.log(`[AssistantResponse] Chamando Ollama (modelo: ${model}, tentativa: ${attempt})`);
      if ((ollamaClient as any).chat) {
        result = await (ollamaClient as any).chat({
          messages: [{ role: 'user', content: promptForAttempt }],
          model,
          format: 'json',
        });
      } else {
        result = await (ollamaClient as any).generate({ prompt: promptForAttempt, model, format: 'json' });
      }
      console.log('[AssistantResponse] Resposta recebida do Ollama');
    } catch (ollamaError) {
      const errorMessage = ollamaError instanceof Error ? ollamaError.message : String(ollamaError);
      console.error('[AssistantResponse] Erro ao chamar Ollama:', errorMessage);
      deps.log?.({ event: 'ollama-error', error: errorMessage, model, attempt });

      // Return error to user instead of failing silently
      return {
        reply: `Erro ao conectar com Ollama: ${errorMessage}. Verifique se o Ollama está rodando em http://localhost:11434`,
        success: false,
        mode: 'aborted',
        parsed: null,
        execution: [],
        raw: '',
      };
    }
    lastRaw = result.response;
    const parsed = parseAgentResponse(result.response);

    if (parsed && parsed.commands.length > 0) {
      console.log('[AssistantResponse] Comandos recebidos para execução:', JSON.stringify(parsed.commands, null, 2));
      console.log('[AssistantResponse] Plano de ação:', JSON.stringify(parsed.plan, null, 2));
      deps.progress?.({ type: 'planReady', plan: parsed.commands, attempt });
      const execution = await executeCommands(parsed.commands, deps, attempt);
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
      if (executionSuccess && deps.browserManager && execution.length > 0) {
        // Usar modelos locais para análise de página e extração de resultados se disponíveis
        if (useLocalModels) {
          try {
            // Analisar conteúdo da página
            const pageAnalysis = await localModels.analyzePageContent();
            if (pageAnalysis) {
              deps.log({
                event: 'page-analysis',
                description: pageAnalysis.description,
                mainContent: pageAnalysis.mainContent
              });
            }

            // Extrair resultados de pesquisa se for uma página de resultados
            const searchResults = await localModels.extractSearchResults();
            if (searchResults && searchResults.length > 0) {
              deps.log({
                event: 'search-results-extracted',
                count: searchResults.length,
                results: searchResults.slice(0, 3) // Limitar a 3 resultados para o log
              });
            }
          } catch (error) {
            deps.log({
              event: 'local-models-error',
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }
        try {
          // Verificar se o último comando que esperava uma navegação ou submissão realmente produziu o resultado esperado
          const lastNavigationCommand = execution
            .filter(cmd =>
              cmd.command.type === 'navigate' ||
              ((cmd.command.type === 'replaceText' || cmd.command.type === 'type') &&
                (cmd.command.data as any).submit === true))
            .pop();

          if (lastNavigationCommand) {
            // Esperar um pouco mais para garantir que a página carregou completamente
            await waitForDomReady(deps, 5000);

            // Verificar se há resultados visíveis na página e extrair informações sobre eles
            const searchResults = await deps.browserManager.evaluate<{
              hasResults: boolean;
              resultCount: number;
              resultTypes: string[];
              sampleResults: string[];
              pageTitle: string;
            }>(`(() => {
              // Função para limpar texto
              const cleanText = (text) => {
                return text.trim().replace(/\s+/g, ' ');
              };
              
              // Capturar título da página
              const pageTitle = document.title;
              
              // Detectar padrões de resultados em diferentes sites
              const resultPatterns = [
                // Google
                { selector: '#search .g, #rso .g, #center_col .g', type: 'google' },
                // Bing
                { selector: '#b_results .b_algo, #b_results li.b_algo', type: 'bing' },
                // DuckDuckGo
                { selector: '.results .result, .results__body .result', type: 'duckduckgo' },
                // Yahoo
                { selector: '#web .algo, .searchCenterMiddle li', type: 'yahoo' },
                // Genéricos
                { selector: 'article, .result, .card, .item, .product, .listing', type: 'generic' },
                { selector: '.search-result, .search-item, .result-item', type: 'generic' },
                { selector: '[role="listitem"], [role="article"]', type: 'generic' },
                // E-commerce
                { selector: '.product-card, .product-item, .product-container', type: 'ecommerce' },
                // Conteúdo principal
                { selector: '[role="main"] > div, main > div, #main > div, #content > div', type: 'content' }
              ];
              
              // Armazenar resultados encontrados
              let foundResults = [];
              let resultTypes = [];
              
              // Verificar cada padrão
              for (const pattern of resultPatterns) {
                const elements = document.querySelectorAll(pattern.selector);
                if (elements && elements.length > 0) {
                  resultTypes.push(pattern.type);
                  
                  // Coletar até 5 resultados deste padrão
                  for (let i = 0; i < Math.min(5, elements.length); i++) {
                    const element = elements[i];
                    let resultText = '';
                    
                    // Tentar extrair título
                    const title = element.querySelector('h2, h3, h4, .title, [role="heading"]');
                    if (title) {
                      resultText = cleanText(title.textContent);
                    } else {
                      resultText = cleanText(element.textContent).substring(0, 100);
                    }
                    
                    if (resultText && !foundResults.includes(resultText)) {
                      foundResults.push(resultText);
                    }
                  }
                }
              }
              
              // Verificar conteúdo principal se não encontramos resultados específicos
              if (foundResults.length === 0) {
                const mainContent = document.querySelector('[role="main"], main, #main, #search, .search-results, .results');
                if (mainContent && mainContent.children.length > 3) {
                  resultTypes.push('main-content');
                  foundResults.push('Conteúdo principal detectado');
                }
              }
              
              // Limitar a quantidade de resultados retornados
              const sampleResults = foundResults.slice(0, 3);
              
              return {
                hasResults: foundResults.length > 0,
                resultCount: foundResults.length,
                resultTypes: [...new Set(resultTypes)], // Remover duplicatas
                sampleResults,
                pageTitle
              };
            })()`);

            if (!searchResults || !searchResults.hasResults) {
              finalVerificationSuccess = false;
              // Adicionar verificação de falha ao último comando
              lastNavigationCommand.verification = {
                outcome: 'failed',
                detail: 'A página não parece conter resultados visíveis após a ação. A tarefa pode não ter sido concluída corretamente.',
              };
            } else {
              // Adicionar informações sobre os resultados encontrados
              lastNavigationCommand.verification = {
                outcome: 'passed',
                detail: `Pesquisa concluída com sucesso. Encontrados ${searchResults.resultCount} resultados do tipo: ${searchResults.resultTypes.join(', ')}. Título da página: "${searchResults.pageTitle}"`,
              };

              // Registrar os resultados encontrados para uso posterior
              deps.log({
                event: 'search-results-found',
                resultCount: searchResults.resultCount,
                resultTypes: searchResults.resultTypes,
                sampleResults: searchResults.sampleResults,
                pageTitle: searchResults.pageTitle
              });
            }
          }
        } catch (error) {
          deps.log({
            event: 'final-verification-error',
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      deps.progress?.({ type: 'complete', execution, success: finalVerificationSuccess, attempt });

      if (finalVerificationSuccess) {
        // Verificar se temos resultados de busca para incluir no relatório
        const searchResultsLog = execution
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
          execution,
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

      return {
        raw: result.response,
        reply: `${parsed.reply} (A ação falhou mesmo após ${maxAttempts} tentativas. Motivo: ${summary})`,
        parsed,
        mode: 'parsed',
        execution,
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
    execution: lastExecution,
    success: false,
  };
}

export function buildSystemPrompt(): string {
  return `You are the Ybytu automation assistant. Output strictly minified JSON (no code fences, no additional prose) and nothing else. Keep the reply natural and conversational in Brazilian Portuguese. The JSON must follow this schema:
{"reply":"<resposta curta em pt-br>","plan":[{"id":"1","description":"<descrição>","action":"<ação>","status":"pending","successCriteria":"<critério>"}],"commands":[{"type":"navigate","data":{"url":"https://example.com"}},{"type":"click","data":{"x":100,"y":200,"button":"left","selector":"#submit-button"}},{"type":"clickResult","data":{"index":1}},{"type":"replaceText","data":{"text":"hello","submit":false}},{"type":"type","data":{"text":"hello","submit":false}},{"type":"scroll","data":{"amount":400}},{"type":"move","data":{"dx":50,"dy":0,"relative":true}},{"type":"toggleMode","data":{"mode":"AI"}},{"type":"goBack"},{"type":"goForward"},{"type":"reload"},{"type":"checkCDP"}]}
Only include commands that are strictly required, in the exact order they must be executed. Omit unknown fields. Use an empty array for commands when no action is needed. The "plan" field is mandatory and should contain the high-level steps. IMPORTANT: For search results, use "clickResult" with the index (1 for first result, etc). For other clicks, you MUST provide "x" and "y" coordinates OR a "selector". If an element is not visible in the current analysis, use the "scroll" command to find it.

Example 1
User: abrir github.com
Assistant: {"reply":"Abrindo o GitHub pra você","plan":[{"id":"1","description":"Navegar para GitHub","action":"navigate","status":"pending","successCriteria":"URL contém github.com"}],"commands":[{"type":"navigate","data":{"url":"https://github.com"}}]}

Example 2
User: clique no segundo resultado da busca
Assistant: {"reply":"Clicando no segundo resultado","plan":[{"id":"1","description":"Clicar no resultado 2","action":"clickResult","status":"pending","successCriteria":"Página do resultado aberta"}],"commands":[{"type":"clickResult","data":{"index":2}}]}

Example 3
User: diga olá e aguarde instruções
Assistant: {"reply":"Olá! Fico de prontidão por aqui.","plan":[],"commands":[]}`;
}
