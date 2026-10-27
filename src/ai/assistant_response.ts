import type { ActionAgent, ActionCommand } from '../agents/action_agent';
import type { BrowserManager, PageStateDivergence } from '../core/browser_manager';
import type { ModelClient } from './model_client';
import type { PageUnderstandingService } from './page_understanding_service';
import { t } from '../i18n/i18n';
import {
  compactContext,
  createAgentLoopState,
  defaultChecklistStore,
  reconcileStepProgress,
  replanRemainingSteps,
  type SpecStep,
  type StepProgressState,
  type ToolResult,
} from '../agents/agent_loop_runtime';
import type { DecisionGate } from './decision_gate';
import { sanitizeDecisionState } from './decision_gate';

// Structural types keep the retired TypeScript loop's compatibility helpers
// from pulling its old Ollama/SQLite implementation into the app build.
interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  viewportHeight: number;
  canScrollDown: boolean;
  canScrollUp: boolean;
  remainingBelowPx: number;
  percentScrolled: number;
}

interface LegacyLocalModels {
  pinActiveTask?: () => void;
  unpinActiveTask?: () => void;
  analyzePageContent: () => Promise<any>;
  inspectVisualOutcome: (input: any) => Promise<any>;
  getEmbeddedModels: () => { isReady?: boolean } | null;
}

interface LegacySessionMemory {
  findDomainTrajectory: (url: string, prompt: string) => any;
  saveDomainTrajectory: (...args: any[]) => void;
}

const ALLOWED_COMMAND_TYPES: ActionCommand['type'][] = [
  'click',
  'clickId',
  'hover',
  'selectOption',
  'keyPress',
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
  'inspectScreen',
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
    sceneDescription: { type: 'string', description: 'Descrição detalhada em pt-BR do que você enxerga visualmente na imagem da tela (página atual, janelas abertas, cabeçalho, conteúdo principal)' },
    targetElement: { type: 'string', description: 'Descrição em pt-BR do elemento visual específico com o qual você decidiu interagir e sua localização visual' },
    plan: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          description: { type: 'string' },
          action: { type: 'string' },
          type: { type: 'string', enum: ['action', 'verify', 'observe'] },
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
    replan: { type: 'boolean', description: 'Defina true se estiver emitindo um replanejamento dinâmico dos passos restantes' },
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
              value: { type: 'string' },
              key: { type: 'string' },
              modifiers: { type: 'integer' },
              submit: { type: 'boolean' },
              amount: { type: 'number' },
              direction: { type: 'string', enum: ['up', 'down'] },
              x: { type: 'number' },
              y: { type: 'number' },
              dx: { type: 'number' },
              dy: { type: 'number' },
              relative: { type: 'boolean' },
              button: { type: 'string', enum: ['left', 'right', 'middle'] },
              mode: { type: 'string', enum: ['AI', 'USER'] },
              query: { type: 'string' },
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
  sceneDescription?: string;
  targetElement?: string;
  commands: ActionCommand[];
  plan: PlanStep[];
  currentStep: number;
  mode: string;
  replan?: boolean;
}

export interface CommandVerificationResult {
  outcome: 'passed' | 'failed' | 'inconclusive' | 'skipped';
  detail: string;
}

export interface CommandExecutionSummary {
  command: ActionCommand;
  result: 'success' | 'error' | 'denied';
  error?: string;
  verification?: CommandVerificationResult;
  attempt: number;
  startedAt?: number;
  finishedAt?: number;
  toolResult?: ToolResult;
}

function commandTelemetry(command: ActionCommand): { commandType: string; targetId?: number } {
  const data = command.data as Record<string, unknown> | undefined;
  return {
    commandType: command.type,
    ...(typeof data?.id === 'number' ? { targetId: data.id } : {}),
  };
}

export type AssistantProgressEvent =
  | { type: 'phase'; phase: string; round: number }
  | { type: 'compacted'; before: number; after: number }
  | { type: 'planReady'; plan: ActionCommand[]; attempt: number }
  | { type: 'commandStart'; index: number; total: number; command: ActionCommand; attempt: number }
  | { type: 'commandEnd'; index: number; total: number; summary: CommandExecutionSummary; attempt: number }
  | { type: 'complete'; execution: CommandExecutionSummary[]; success: boolean; attempt: number }
  | { type: 'retry'; reason: string; attempt: number }
  | { type: 'stepCompleted'; step: number; total: number; evidence: ToolResult[] }
  | { type: 'nextStepRequested'; step: number; total: number }
  | { type: 'waitingForHelp'; message: string }
  | { type: 'suspended'; taskId: string; objective: string; strategy: string; objectiveRevision: number; stepCount: number; reason: string }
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

async function waitForDomReady(
  deps: AssistantExecutionDeps,
  timeoutMs: number = 5_000,
): Promise<void> {
  if (!deps.browserManager) {
    return;
  }

  // Tenta sincronização avançada se disponível (NetworkIdle + DomMutations + Layout)
  if (typeof deps.browserManager.waitForStability === 'function') {
    try {
      await deps.browserManager.waitForStability();
      return;
    } catch {
      // Fallback para checagem de document.readyState
    }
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
    (item) => item.result !== 'success' || item.verification?.outcome === 'failed' || item.verification?.outcome === 'inconclusive',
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

export async function fetchScrollMetrics(
  browserManager?: Pick<BrowserManager, 'evaluate'> | null,
): Promise<ScrollMetrics | null> {
  if (!browserManager || typeof browserManager.evaluate !== 'function') return null;
  try {
    const result = await browserManager.evaluate<ScrollMetrics>(`(() => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
      const scrollHeight = document.documentElement.scrollHeight || document.body.scrollHeight || 0;
      const viewportHeight = window.innerHeight || 0;
      const remainingBelowPx = Math.max(0, scrollHeight - (scrollTop + viewportHeight));
      const canScrollDown = remainingBelowPx > 15;
      const canScrollUp = scrollTop > 15;
      const percentScrolled = scrollHeight > 0 ? Math.min(100, Math.round(((scrollTop + viewportHeight) / scrollHeight) * 100)) : 100;
      return {
        scrollTop: Math.round(scrollTop),
        scrollHeight: Math.round(scrollHeight),
        viewportHeight: Math.round(viewportHeight),
        canScrollDown,
        canScrollUp,
        remainingBelowPx: Math.round(remainingBelowPx),
        percentScrolled,
      };
    })()`);
    return result ?? null;
  } catch {
    return null;
  }
}

export function formatScrollStateBlock(metrics: ScrollMetrics | null): string {
  if (!metrics) return '';
  const downStatus = metrics.canScrollDown
    ? `SIM (${metrics.remainingBelowPx}px / aprox. ${100 - metrics.percentScrolled}% da página ainda NÃO visíveis abaixo do viewport)`
    : 'NÃO (você já visualizou todo o conteúdo até o rodapé)';
  const upStatus = metrics.canScrollUp
    ? 'SIM (há conteúdo acima do viewport)'
    : 'NÃO (você está no topo)';

  return `[ESTADO DE NAVEGAÇÃO E ROLAGEM DA PÁGINA]:
- Posição Vertical Atual: ${metrics.scrollTop}px de um total de ${metrics.scrollHeight}px (Altura da janela: ${metrics.viewportHeight}px)
- Porcentagem da página visualizada: ${metrics.percentScrolled}%
- Mais conteúdo disponível abaixo da dobra: ${downStatus}
- Mais conteúdo disponível acima: ${upStatus}
- REGRA DE EXPLORAÇÃO ESPACIAL: Se o elemento, aba, campo ou informação procurada NÃO estiver visível no print atual, mas houver conteúdo disponível abaixo (${metrics.canScrollDown ? 'SIM' : 'NÃO'}), NÃO aborte nem diga que não existe. Emita o comando {"type":"scroll","data":{"amount":500}} para descer a tela e inspecionar a parte inferior!
`;
}

function buildRetryPrompt(
  basePrompt: string,
  attempt: number,
  summary: string,
  pageContext = '',
  hasFocusCrop = false,
  cropCoords?: { x: number; y: number } | null,
): string {
  if (!summary.trim()) {
    return basePrompt;
  }

  const marker = 'Assistant:';
  const previousAttempt = Math.max(1, attempt - 1);
  const refreshedContext = pageContext.trim()
    ? `\nEstado atual da página após a tentativa anterior:\n${pageContext.trim()}\n`
    : '';

  const zoomGuidance = hasFocusCrop && cropCoords
    ? `\n[🔍 LUPA VISUAL DE ALTA PRECISÃO — ZOOM NO ALVO (320x320px)]:
A 2ª imagem anexada é um zoom ampliado em alta resolução centrado exatamente em (${cropCoords.x}, ${cropCoords.y}) onde o cursor pousou na tentativa anterior.
Observe a posição do cursor em relação ao elemento desejado na imagem de zoom para fazer um micro-ajuste de coordenadas (ex: mover pixels na direção correta) ou prefira utilizar o comando {"type":"clickId","data":{"id":N}} com o ID do controle indicado na lista!\n`
    : '';

  const observation = `Observação após a tentativa ${previousAttempt}: ${summary}. A tentativa falhou ou não foi confirmada. Compare o estado atual com o efeito esperado do passo; identifique qual transição ainda falta e escolha uma ação diferente, sustentada pela evidência atual. Não trate mudança de página, execução do comando ou texto temporário como prova de sucesso. Não repita a mesma estratégia sem informação nova.${zoomGuidance}Verifique o efeito esperado antes de avançar ou concluir.${refreshedContext}\n`;

  if (basePrompt.endsWith(marker)) {
    return `${basePrompt.slice(0, -marker.length)}${observation}${marker}`;
  }

  return `${basePrompt}\n${observation}${marker}`;
}

function safeVisualObservation(text: string): string {
  return text
    .replace(/\b(?:marker|marcador)\s*#?\s*\[?\d+\]?/gi, 'controle visual identificado')
    .replace(/\b(?:clickId|visual\s*id)\s*[:=]?\s*\d+/gi, 'referência visual');
}



// function removed

interface DomSnapshot {
  nodeCount: number;
  activeTag?: string;
  activeValue?: string | null;
  activeText?: string | null;
  editorText?: string | null;
  bodyText?: string | null;
  ariaExpanded?: string | null;
  checked?: boolean | null;
  selected?: string | null;
  bodyTextLength?: number;
  scrollY?: number;
}

const DOM_SNAPSHOT_EXPRESSION = `(() => {
  const active = document.activeElement;
  const input = (active && (
    active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable || active.getAttribute('role') === 'textbox'
  )) ? active : (active?.querySelector?.('input:not([type="hidden"]), textarea, [role="textbox"]') || document.querySelector('input:focus, textarea:focus, [contenteditable]:focus'));
  const clean = (val) => String(val || '').replace(/\\s+/g, ' ').trim();
  const editableEl = input || document.querySelector('dialog[open] [contenteditable], [aria-modal="true"] [contenteditable], [role="dialog"] [contenteditable], [contenteditable]:not([contenteditable="false"]), textarea, input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]), [role="textbox"]');
  return {
    nodeCount: document.querySelectorAll('*').length,
    activeTag: active?.tagName,
    activeValue: typeof input?.value === 'string' ? input.value : null,
    activeText: active?.textContent ? clean(active.textContent).slice(0, 5000) : null,
    editorText: editableEl ? clean(editableEl.textContent || editableEl.value).slice(0, 5000) : null,
    bodyText: document.body?.innerText ? clean(document.body.innerText).slice(0, 10000) : null,
    ariaExpanded: active?.getAttribute('aria-expanded'),
    checked: typeof input?.checked === 'boolean' ? input.checked : null,
    selected: active instanceof HTMLSelectElement ? active.value : null,
    bodyTextLength: document.body?.innerText?.length ?? 0,
    scrollY: window.scrollY,
  };
})()`;

async function verifyCommand(
  command: ActionCommand,
  deps: AssistantExecutionDeps,
  previousUrl: string | null,
  preSnapshot?: DomSnapshot | null,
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
      const data = command.data as { text: string; submit?: boolean; x?: number; y?: number; id?: number };
      const postSnapshot = await deps.browserManager.evaluate<DomSnapshot>(DOM_SNAPSHOT_EXPRESSION);
      const cleanText = data.text.replace(/\\s+/g, ' ').trim();
      const sample1 = cleanText.slice(0, 50);
      const sample2 = cleanText.length > 80 ? cleanText.slice(-40) : sample1;

      // Inspecionar o valor diretamente no elemento focado ou ativo
      let textConfirmed = Boolean(
        (postSnapshot?.activeValue && (postSnapshot.activeValue.includes(data.text) || postSnapshot.activeValue.includes(cleanText) || postSnapshot.activeValue.includes(sample1))) ||
        (postSnapshot?.activeText && (postSnapshot.activeText.includes(data.text) || postSnapshot.activeText.includes(cleanText) || postSnapshot.activeText.includes(sample1) || postSnapshot.activeText.includes(sample2))) ||
        (postSnapshot?.editorText && (postSnapshot.editorText.includes(data.text) || postSnapshot.editorText.includes(cleanText) || postSnapshot.editorText.includes(sample1) || postSnapshot.editorText.includes(sample2)))
      );

      // Se o elemento ativo perdeu o foco mas o comando especificou coordenadas ou ID, verificar o elemento específico
      if (!textConfirmed && typeof data.x === 'number' && typeof data.y === 'number') {
        const targetVal = await deps.browserManager.evaluate<string | null>(`(() => {
          const hit = document.elementFromPoint(${data.x}, ${data.y});
          const el = hit && (
            hit.closest('input, textarea, [contenteditable], [role="textbox"]') ||
            hit.querySelector('input, textarea, [contenteditable], [role="textbox"]') ||
            hit.closest('div, form, [class*="container" i], [class*="field" i], [class*="input" i], [class*="box" i]')?.querySelector('input, textarea, [role="textbox"]')
          );
          return el ? (el.value || el.textContent || '') : null;
        })()`).catch(() => null);

        if (targetVal && (targetVal.includes(data.text) || targetVal.includes(cleanText) || targetVal.includes(sample1))) {
          textConfirmed = true;
        }
      }

      if (textConfirmed && !data.submit) {
        verification = { outcome: 'passed', detail: 'Texto confirmado no estado do campo ativo.' };
      } else if (data.submit) {
        const normalizedPrevious = previousUrl ? normalizeUrlForCompare(previousUrl) : null;
        const normalizedCurrent = currentUrl ? normalizeUrlForCompare(currentUrl) : null;

        const urlChanged = Boolean(normalizedPrevious && normalizedCurrent && normalizedPrevious !== normalizedCurrent);

        if (urlChanged) {
          verification = {
            outcome: 'passed',
            detail: 'Comando de texto com submit executado, navegação detectada.',
          };
        } else if (preSnapshot && postSnapshot) {
          try {
            const nodeDiff = postSnapshot ? Math.abs(postSnapshot.nodeCount - preSnapshot.nodeCount) : 0;
            const bodyTextChanged = postSnapshot && postSnapshot.bodyTextLength !== preSnapshot.bodyTextLength;
            const componentStateChanged = postSnapshot && (
              postSnapshot.activeValue !== preSnapshot.activeValue ||
              postSnapshot.activeText !== preSnapshot.activeText ||
              postSnapshot.ariaExpanded !== preSnapshot.ariaExpanded ||
              postSnapshot.checked !== preSnapshot.checked ||
              postSnapshot.selected !== preSnapshot.selected ||
              postSnapshot.bodyTextLength !== preSnapshot.bodyTextLength ||
              postSnapshot.scrollY !== preSnapshot.scrollY
            );
            if (nodeDiff >= 10 || bodyTextChanged || componentStateChanged) {
              verification = {
                outcome: 'passed',
                detail: `Submit em SPA confirmado por mudança observável de estado (DOM: ${nodeDiff} nós, texto: ${bodyTextChanged ? 'alterado' : 'inalterado'}).`,
              };
            } else {
              verification = textConfirmed
                ? { outcome: 'passed', detail: 'Submit confirmado pelo estado do campo e do componente.' }
                : { outcome: 'inconclusive', detail: 'Submit executado, mas não houve navegação nem mudança observável suficiente.' };
            }
          } catch {
            verification = {
              outcome: 'failed',
              detail: 'Submissão não gerou navegação de URL.',
            };
          }
        } else {
          verification = {
            outcome: 'failed',
            detail: 'Submissão não gerou navegação de URL.',
          };
        }
      } else {
        verification = {
          outcome: 'failed',
          detail: `Texto "${cleanText}" não foi confirmado no campo de entrada (campo permaneceu vazio). Se o campo possui autocomplete/sugestões, selecione uma das opções exibidas para fixar o valor.`,
        };
      }
    } else if (command.type === 'click' || command.type === 'clickId') {
      const normalizedPrevious = previousUrl ? normalizeUrlForCompare(previousUrl) : null;
      const normalizedCurrent = currentUrl ? normalizeUrlForCompare(currentUrl) : null;

      if (normalizedPrevious && normalizedCurrent && normalizedPrevious !== normalizedCurrent) {
        verification = {
          outcome: 'passed',
          detail: `Clique resultou em navegação para ${currentUrl}.`,
        };
      } else if (preSnapshot) {
        try {
          const postSnapshot = await deps.browserManager.evaluate<DomSnapshot>(DOM_SNAPSHOT_EXPRESSION);

          const nodeDiff = postSnapshot ? postSnapshot.nodeCount - preSnapshot.nodeCount : 0;
          const ariaChanged = postSnapshot && postSnapshot.ariaExpanded !== preSnapshot.ariaExpanded;
          const focusChanged = postSnapshot && postSnapshot.activeTag !== preSnapshot.activeTag;
          const componentStateChanged = postSnapshot && (
            postSnapshot.ariaExpanded !== preSnapshot.ariaExpanded ||
            postSnapshot.checked !== preSnapshot.checked ||
            postSnapshot.selected !== preSnapshot.selected ||
            postSnapshot.bodyTextLength !== preSnapshot.bodyTextLength
          );

          if (nodeDiff !== 0) {
            verification = {
              outcome: 'passed',
              detail: `Clique confirmado: mutação no DOM detectada (${nodeDiff > 0 ? '+' : ''}${nodeDiff} nós).`,
            };
          } else if (ariaChanged || focusChanged || componentStateChanged) {
            verification = {
              outcome: 'passed',
              detail: `Clique confirmado: estado do elemento alterado (${ariaChanged ? 'aria-expanded' : 'foco'}).`,
            };
          } else {
            verification = {
              outcome: 'inconclusive',
              detail: 'Clique executado (sem mutação detectada no DOM).',
            };
          }
        } catch {
          verification = {
            outcome: 'inconclusive',
            detail: 'Clique enviado, mas não foi possível ler o estado posterior da página para confirmar o efeito.',
          };
        }
      } else {
        verification = {
          outcome: 'passed',
          detail: 'Clique executado.',
        };
      }
    } else if (command.type === 'hover') {
      verification = {
        outcome: 'passed',
        detail: 'Hover executado no elemento.',
      };
    } else if (command.type === 'selectOption') {
      verification = {
        outcome: 'passed',
        detail: `Opção selecionada: ${(command.data as any).value}`,
      };
    } else if (command.type === 'keyPress') {
      const keyName = String((command.data as any)?.key || '');
      const isEnter = keyName.toLowerCase() === 'enter' || keyName === 'Return';
      if (isEnter) {
        const normalizedPrevious = previousUrl ? normalizeUrlForCompare(previousUrl) : null;
        const normalizedCurrent = currentUrl ? normalizeUrlForCompare(currentUrl) : null;
        const urlChanged = Boolean(normalizedPrevious && normalizedCurrent && normalizedPrevious !== normalizedCurrent);

        if (urlChanged) {
          verification = {
            outcome: 'passed',
            detail: `Enter pressionado e navegação para nova página confirmada (${currentUrl}).`,
          };
        } else if (preSnapshot) {
          try {
            const postSnapshot = await deps.browserManager.evaluate<DomSnapshot>(DOM_SNAPSHOT_EXPRESSION);
            const nodeDiff = postSnapshot ? Math.abs(postSnapshot.nodeCount - preSnapshot.nodeCount) : 0;
            const bodyTextChanged = Boolean(postSnapshot && postSnapshot.bodyTextLength !== preSnapshot.bodyTextLength);
            if (nodeDiff >= 8 || bodyTextChanged) {
              verification = {
                outcome: 'passed',
                detail: `Enter pressionado: conteúdo da página atualizado (${nodeDiff} nós alterados).`,
              };
            } else {
              verification = {
                outcome: 'inconclusive',
                detail: `Enter foi pressionado, mas a página permaneceu na mesma tela (sem navegação). Se houver um botão de pesquisa ou confirmação visível na tela, use clickId ou clique nele para prosseguir.`,
              };
            }
          } catch {
            verification = {
              outcome: 'inconclusive',
              detail: 'Enter enviado, mas não foi possível confirmar navegação.',
            };
          }
        } else {
          verification = {
            outcome: 'inconclusive',
            detail: 'Enter enviado; aguardando confirmação de navegação.',
          };
        }
      } else {
        verification = {
          outcome: 'passed',
          detail: `Tecla pressionada: ${keyName}`,
        };
      }
    } else if (command.type === 'inspectScreen') {
      verification = {
        outcome: 'passed',
        detail: `Inspeção visual executada para: ${(command.data as any).query}`,
      };
    } else if (command.type === 'scroll') {
      verification = {
        outcome: 'passed',
        detail: 'Rolagem da página executada com sucesso.',
      };
    }

    if (!verification && typeof currentUrl === 'string' && previousUrl && command.type !== 'navigate') {
      verification = {
        outcome: 'passed',
        detail: 'Comando executado.',
      };
    }

    // ShowUI contributes auxiliary visual evidence only. It cannot confirm or
    // refute an effect; the reasoning runtime must assess the original state.
    if ((!verification || verification.outcome === 'inconclusive') && deps.localModels) {
      try {
        const visualEvidence = await deps.localModels.inspectVisualOutcome({
          previousAction: `${command.type}: ${JSON.stringify(command.data)}`,
          expectedOutcome: `Descrever evidência visível relacionada ao efeito esperado do comando ${command.type}`,
        });
        if (visualEvidence) {
          verification = {
            outcome: 'inconclusive',
            detail: `Evidência auxiliar ShowUI (não conclusiva): ${String(visualEvidence.observation).slice(0, 500)}. Um modelo de raciocínio deve verificar o efeito.`,
          };
        }
      } catch (vcErr) {
        console.warn('[VisualCritic] Erro ao consultar Visual Critic:', vcErr);
      }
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
  type?: 'action' | 'verify' | 'observe';
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  successCriteria: string;
  result?: string;
}

export interface ExecutionPlan {
  steps: PlanStep[];
  currentStep: number;
  mode: 'analyze' | 'execute_plan' | 'verify_result';
}

export function cleanAndParseJson(raw: string): any {
  if (!raw || typeof raw !== 'string') return null;
  let text = raw.trim();

  // 1. Remove markdown code fences (e.g. ```json ... ``` or ``` ...)
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  // 2. Extract substring between first '{' and last '}' if wrapped in conversational text
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    text = text.slice(firstBrace, lastBrace + 1);
  }

  // 3. First direct JSON.parse attempt
  try {
    return JSON.parse(text);
  } catch {
    // Continue to sanitization
  }

  // 4. Sanitize unescaped newlines/tabs/control characters inside strings and trailing commas
  try {
    let sanitized = '';
    let inString = false;
    let isEscaped = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];

      if (inString) {
        if (isEscaped) {
          sanitized += ch;
          isEscaped = false;
        } else if (ch === '\\') {
          sanitized += ch;
          isEscaped = true;
        } else if (ch === '"') {
          sanitized += ch;
          inString = false;
        } else if (ch === '\n') {
          sanitized += '\\n';
        } else if (ch === '\r') {
          sanitized += '\\r';
        } else if (ch === '\t') {
          sanitized += '\\t';
        } else if (ch.charCodeAt(0) < 0x20) {
          sanitized += `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
        } else {
          sanitized += ch;
        }
      } else {
        if (ch === '"') {
          inString = true;
          sanitized += ch;
        } else {
          sanitized += ch;
        }
      }
    }

    // Remove trailing commas before } or ]
    sanitized = sanitized.replace(/,\s*([}\]])/g, '$1');

    return JSON.parse(sanitized);
  } catch {
    // Continue to regex recovery
  }

  // 5. Fallback regex extraction for critical fields
  try {
    const replyMatch = text.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (!replyMatch) return null;

    const reply = replyMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
    const modeMatch = text.match(/"mode"\s*:\s*"([^"]+)"/);
    const stepMatch = text.match(/"currentStep"\s*:\s*(\d+)/);
    const sceneDescMatch = text.match(/"(?:sceneDescription|visualDescription)"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const targetElMatch = text.match(/"(?:targetElement|actionTarget)"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const sceneDescription = sceneDescMatch ? sceneDescMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"') : undefined;
    const targetElement = targetElMatch ? targetElMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"') : undefined;

    const commands: any[] = [];
    const cmdRegex = /\{\s*"type"\s*:\s*"([^"]+)"\s*,\s*"data"\s*:\s*(\{[\s\S]*?\})\s*\}/g;
    let match: RegExpExecArray | null;
    while ((match = cmdRegex.exec(text)) !== null) {
      try {
        const type = match[1];
        const data = JSON.parse(match[2].replace(/,\s*([}\]])/g, '$1'));
        commands.push({ type, data });
      } catch {
        // Ignore malformed command chunk
      }
    }

    return {
      reply,
      sceneDescription,
      targetElement,
      mode: modeMatch ? modeMatch[1] : 'analyze',
      currentStep: stepMatch ? parseInt(stepMatch[1], 10) : 0,
      commands,
      plan: [],
    };
  } catch {
    return null;
  }
}

export function parseAgentResponse(raw: string): ParsedAgentResponse | null {
  try {
    const parsed = cleanAndParseJson(raw);
    if (!parsed || typeof parsed.reply !== 'string') {
      return null;
    }

    // Extrair comandos se existirem
    const rawCommands = Array.isArray(parsed.commands) ? parsed.commands : [];
    const commands = rawCommands.filter((cmd: any) =>
      cmd && typeof cmd.type === 'string' && ALLOWED_COMMAND_TYPES.includes(cmd.type)
    );

    // Extrair plano de ação se existir
    const plan: PlanStep[] = Array.isArray(parsed.plan) ? parsed.plan as PlanStep[] : [];
    const currentStep = typeof parsed.currentStep === 'number' ? parsed.currentStep : 0;
    const mode = typeof parsed.mode === 'string' ? parsed.mode : 'analyze';
    const replan = typeof parsed.replan === 'boolean' ? parsed.replan : undefined;

    const sceneDescription =
      typeof parsed.sceneDescription === 'string' && parsed.sceneDescription.trim()
        ? parsed.sceneDescription.trim()
        : typeof parsed.visualDescription === 'string' && parsed.visualDescription.trim()
          ? parsed.visualDescription.trim()
          : undefined;

    const targetElement =
      typeof parsed.targetElement === 'string' && parsed.targetElement.trim()
        ? parsed.targetElement.trim()
        : typeof parsed.actionTarget === 'string' && parsed.actionTarget.trim()
          ? parsed.actionTarget.trim()
          : undefined;

    // Log textual do que o modelo enxergou na imagem recebida
    if (sceneDescription) {
      console.log(`[AssistantResponse] 👁️ O que o modelo enxergou na tela: "${sceneDescription}"`);
    }

    // Log textual do elemento com o qual o modelo decidiu interagir
    if (targetElement) {
      console.log(`[AssistantResponse] 🎯 Elemento com o qual decidiu interagir: "${targetElement}"`);
    }

    // Mostrar plano no console para debug
    if (plan.length > 0) {
      console.log('[AgentResponse] Plano de ação:', {
        stepCount: plan.length,
        steps: plan.map(({ id, status }) => ({ id, status })),
      });
    }

    return {
      reply: parsed.reply,
      sceneDescription,
      targetElement,
      commands: commands,
      plan: plan,
      currentStep: currentStep,
      mode: mode,
      replan: replan,
    };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[AgentResponse] Failed to parse structured response', error);
    return null;
  }
}

export interface AssistantExecutionDeps {
  actionAgent: Pick<ActionAgent, 'execute' | 'interpret'> & {
    visualPerception?: import('../ai/visual_perception').VisualPerceptionLayer;
    executeParallel?: (commands: ActionCommand[]) => Promise<void>;
    setCursorLoading?: (loading: boolean) => Promise<void>;
    scheduleCursorDismissal?: (delayMs?: number) => Promise<void>;
  } | null;
  log: (entry: Record<string, unknown>) => void;
  browserManager?: Pick<BrowserManager, 'evaluate'> & {
    attachToTab?: (tabId: string) => Promise<unknown>;
    getCurrentTabId?: () => string | undefined;
    getCurrentProfileId?: () => string | undefined;
    waitForStability?: (options?: { timeoutMs?: number; networkTimeoutMs?: number; mutationSilenceMs?: number }) => Promise<boolean>;
    captureScreenshot?: (tabId?: string, options?: { maxBytes?: number; maxWidth?: number; maxHeight?: number }) => Promise<string | undefined>;
    captureFocusCrop?: (center: { x: number; y: number }, size?: number) => Promise<string | undefined>;
    startPageStateWatcher?: () => Promise<boolean>;
    checkPageStateDivergence?: () => Promise<PageStateDivergence>;
    resetPageStateDivergence?: () => Promise<void>;
    stopPageStateWatcher?: () => Promise<void>;
    setExpectedNavigation?: (url?: string) => void;
  };
  progress?: AssistantProgressCallback;
  navigationTimeoutMs?: number;
  authorizeCommand?: (command: ActionCommand, context?: import('../agents/agent_permissions').PermissionContext) => Promise<{ allowed: boolean; reason?: string }>;
  requestApproval?: (command: ActionCommand, context?: import('../agents/agent_permissions').PermissionContext, metadata?: import('../agents/agent_permissions').PermissionApprovalMetadata) => Promise<{ approved: boolean; reason?: string }>;
  isCancelled?: () => boolean;
  pageUnderstanding?: PageUnderstandingService;
  localModels?: LegacyLocalModels;
  decisionGate?: DecisionGate;
  sessionMemory?: LegacySessionMemory;
  tabId?: string;
  limits?: Partial<import('../agents/agent_loop_runtime').AgentLoopLimits>;
}

export interface AssistantInteractionResult {
  raw: string;
  reply: string;
  parsed: ParsedAgentResponse | null;
  mode: 'parsed' | 'aborted' | 'none' | 'analyze' | 'execute_plan' | 'verify_result' | 'suspended';
  execution: CommandExecutionSummary[];
  success: boolean;
  taskId?: string;
  suspended?: boolean;
  plan?: PlanStep[];
  currentStep?: number;
}

export async function executeCommands(
  commands: ActionCommand[],
  deps: AssistantExecutionDeps,
  attempt: number,
): Promise<CommandExecutionSummary[]> {
  if (!deps.actionAgent || deps.isCancelled?.()) {
    return [];
  }

  const summaries: CommandExecutionSummary[] = [];
  let lastKnownUrl: string | null = null;
  const { progress } = deps;
  const total = commands.length;

  if (total > 1 && commands.every((command) => command.type === 'checkCDP') && deps.actionAgent.executeParallel) {
    if (deps.isCancelled?.()) return [];
    const startedAt = Date.now();
    for (let index = 0; index < commands.length; index += 1) {
      progress?.({ type: 'commandStart', index, total, command: commands[index], attempt });
    }
    try {
      if (deps.isCancelled?.()) return [];
      await deps.actionAgent.executeParallel(commands);
      if (deps.isCancelled?.()) return [];
      const finishedAt = Date.now();
      return commands.map((command, index) => {
        const summary: CommandExecutionSummary = { command, result: 'success', attempt, startedAt, finishedAt };
        progress?.({ type: 'commandEnd', index, total, summary, attempt });
        return summary;
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return commands.map((command, index) => {
        const summary: CommandExecutionSummary = { command, result: 'error', error: message, attempt, startedAt, finishedAt: Date.now() };
        progress?.({ type: 'commandEnd', index, total, summary, attempt });
        return summary;
      });
    }
  }

  if (deps.isCancelled?.()) return [];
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

  if (deps.isCancelled?.()) return [];
  if (deps.browserManager?.startPageStateWatcher) {
    await deps.browserManager.startPageStateWatcher().catch(() => false);
    await deps.browserManager.resetPageStateDivergence?.().catch(() => {});
  }

  try {
    for (let index = 0; index < commands.length; index += 1) {
      if (deps.isCancelled?.()) break;
      const command = commands[index];
      const previousUrlForVerification = lastKnownUrl;
      const summary: CommandExecutionSummary = {
        command,
        result: 'success',
        attempt,
        startedAt: Date.now(),
      };

      // Se houver um comando anterior no mesmo lote, verificar se o estado da página divergiu
      if (index > 0 && deps.browserManager?.checkPageStateDivergence) {
        if (deps.isCancelled?.()) break;
        const divergence: PageStateDivergence = await deps.browserManager.checkPageStateDivergence().catch(() => ({ diverged: false }));
        if (deps.isCancelled?.()) break;
        if (divergence.diverged) {
          deps.log({
            event: 'page-state-diverged',
            reason: divergence.reason,
            command,
            index,
          });
          console.warn(`[AgentResponse] ⚠️ Estado da página divergiu antes do comando ${index + 1}/${total}: ${divergence.reason}. Interrompendo para correção de rota!`);
          summary.result = 'error';
          summary.error = `[CORREÇÃO DE ROTA]: Estado da página mudou durante a execução (${divergence.reason ?? 'Mudança inesperada de modal ou navegação'}).`;
          summary.finishedAt = Date.now();
          summary.toolResult = {
            id: `tool-${attempt}-${index + 1}-${summary.startedAt}`,
            command,
            status: 'failed',
            attempt,
            startedAt: summary.startedAt ?? Date.now(),
            finishedAt: summary.finishedAt,
            error: summary.error,
            evidence: [{ kind: 'dom', detail: divergence.reason ?? 'Mudança inesperada no estado da página.' }],
          };
          summaries.push(summary);
          progress?.({ type: 'commandEnd', index, total, summary, attempt });
          await deps.browserManager.resetPageStateDivergence?.().catch(() => {});
          break;
        }
      }

      if (deps.isCancelled?.()) break;
      if (command.type === 'navigate' && deps.browserManager?.setExpectedNavigation) {
        deps.browserManager.setExpectedNavigation((command.data as any)?.url);
      }

      await waitForDomReady(deps);
      if (deps.isCancelled?.()) break;
      progress?.({ type: 'commandStart', index, total, command, attempt });
      const isClick = command.type === 'click' || command.type === 'clickId';
    const isTextSubmit =
      (command.type === 'replaceText' || command.type === 'type') &&
      Boolean((command.data as { submit?: boolean }).submit);

    let preSnapshot: DomSnapshot | null = null;
    if (deps.browserManager && (isClick || isTextSubmit)) {
      if (deps.isCancelled?.()) break;
      try {
        preSnapshot = await deps.browserManager.evaluate<DomSnapshot>(DOM_SNAPSHOT_EXPRESSION) ?? null;
      } catch {
        // Ignora falha na captura de snapshot pré-ação
      }
    }
    if (deps.isCancelled?.()) break;
    try {
      if (deps.authorizeCommand) {
        let targetElement: import('../agents/agent_permissions').ElementContextInfo | undefined;
        const targetId = command.data && 'id' in command.data ? (command.data as { id?: number }).id : undefined;
        if (typeof targetId === 'number' && deps.actionAgent?.visualPerception) {
          const marked = deps.actionAgent.visualPerception.getElementById(targetId);
          if (marked) {
            targetElement = {
              tagName: marked.tagName,
              inputType: marked.inputType,
              role: marked.role,
              name: marked.name,
              placeholder: marked.placeholder,
              ariaLabel: marked.ariaLabel,
              text: marked.text,
              semanticHint: marked.semanticHint,
            };
          }
        }

        if (!targetElement && deps.browserManager && command.data && ['click', 'type', 'replaceText', 'keyPress', 'selectOption'].includes(command.type)) {
          const data = command.data as { x?: number; y?: number };
          const lookup = Number.isFinite(data.x) && Number.isFinite(data.y)
            ? `document.elementFromPoint(${JSON.stringify(data.x)}, ${JSON.stringify(data.y)})`
            : 'document.activeElement';
          targetElement = await deps.browserManager.evaluate<import('../agents/agent_permissions').ElementContextInfo>(`(() => {
            const hit = ${lookup};
            const el = hit?.closest?.('button,a,input,textarea,select,[role="button"],[role="link"]') || hit;
            if (!el || el === document.body) return undefined;
            return {tagName:el.tagName,inputType:el.type,role:el.getAttribute('role'),name:el.name,
              placeholder:el.getAttribute('placeholder'),ariaLabel:el.getAttribute('aria-label'),text:(el.innerText||'').slice(0,300)};
          })()`).catch(() => undefined);
        }

        const permContext: import('../agents/agent_permissions').PermissionContext = {
          targetElement,
          currentUrl: lastKnownUrl ?? undefined,
          tabId: deps.tabId,
        };

        const authorization = await deps.authorizeCommand(command, permContext);
        if (deps.isCancelled?.()) break;
        if (!authorization.allowed) {
          summary.result = 'denied';
          summary.error = authorization.reason ?? 'Comando não autorizado.';
          summary.finishedAt = Date.now();
          summary.toolResult = {
            id: `tool-${attempt}-${index + 1}-${summary.startedAt}`,
            command,
            status: 'denied',
            attempt,
            startedAt: summary.startedAt ?? Date.now(),
            finishedAt: summary.finishedAt,
            error: summary.error,
            evidence: [{ kind: 'none', detail: 'Execução impedida pela política de permissões.' }],
          };
          summaries.push(summary);
          deps.log({ event: 'command-denied', ...commandTelemetry(command) });
          console.warn('[AgentResponse] Comando não executado: autorização recusada ou expirada.', command.type);
          progress?.({ type: 'commandEnd', index, total, summary, attempt });
          break;
        }
      }
      if (deps.isCancelled?.()) break;
      const executionTargetId = command.data && 'id' in command.data ? command.data.id : undefined;
      if (typeof executionTargetId === 'number' && deps.actionAgent.visualPerception?.isElementCurrent) {
        if (!await deps.actionAgent.visualPerception.isElementCurrent(executionTargetId)) {
          throw new Error('O alvo mudou durante o planejamento ou autorização. É necessária uma nova observação.');
        }
      }
      await deps.actionAgent.execute(command);
      if (deps.isCancelled?.()) break;
      deps.log({ event: 'command-executed', ...commandTelemetry(command) });

      if (isClick) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        if (deps.isCancelled?.()) break;
      }

      const isTextSubmit =
        (command.type === 'replaceText' || command.type === 'type') &&
        Boolean((command.data as { submit?: boolean }).submit);
      if (command.type === 'navigate' || isTextSubmit || isClick) {
        // Submit ou navegação pode alterar o estado e só depois trocar a URL.
        const defaultTimeout = command.type === 'navigate' ? 3000 : (isClick ? 1500 : 1000);
        const waitTimeout = deps.navigationTimeoutMs ?? defaultTimeout;
        const navigatedUrl = await waitForLocationChange(deps, lastKnownUrl, waitTimeout);
        if (deps.isCancelled?.()) break;
        if (navigatedUrl) {
          lastKnownUrl = navigatedUrl;
          await deps.browserManager?.resetPageStateDivergence?.().catch(() => {});
        }
      }

      await waitForDomReady(deps);
      if (deps.isCancelled?.()) break;
      // A URL anterior precisa ser preservada: waitForLocationChange atualiza
      // lastKnownUrl quando a navegação ocorre. Comparar contra o valor já
      // atualizado fazia submits válidos parecerem sem efeito.
      const verification = await verifyCommand(command, deps, previousUrlForVerification, preSnapshot);
      if (deps.isCancelled?.()) break;
      if (verification?.result) {
        summary.verification = verification.result;
        deps.log({
          event: 'command-verified',
          ...commandTelemetry(command),
          verificationOutcome: summary.verification.outcome,
        });
      }
      if (verification?.currentUrl) {
        if (lastKnownUrl && verification.currentUrl !== lastKnownUrl) {
          await deps.browserManager?.resetPageStateDivergence?.().catch(() => {});
        }
        lastKnownUrl = verification.currentUrl;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      summary.result = 'error';
      summary.error = message;
      deps.log({
        event: 'command-error',
        ...commandTelemetry(command),
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });
      // eslint-disable-next-line no-console
      console.error('[AgentResponse] Failed to execute command', commandTelemetry(command), error instanceof Error ? error.name : 'UnknownError');
    }

    summaries.push(summary);
    summary.finishedAt = Date.now();
    const actionDuration = summary.finishedAt - (summary.startedAt ?? summary.finishedAt);
    console.log(`[Timing] ⏱️ Action Execution (${command.type}): ${actionDuration}ms | Result: ${summary.result}`);
    summary.toolResult = {
      id: `tool-${attempt}-${index + 1}-${summary.startedAt}`,
      command,
      status: summary.result === 'success'
        ? (summary.verification?.outcome === 'failed' ? 'inconclusive' : 'success')
        : summary.result === 'denied' ? 'denied' : 'failed',
      attempt,
      startedAt: summary.startedAt ?? Date.now(),
      finishedAt: summary.finishedAt,
      error: summary.error,
      evidence: summary.verification ? [{ kind: 'dom', detail: summary.verification.detail }] : [{ kind: 'none', detail: 'Nenhuma evidência específica registrada.' }],
    };
    progress?.({ type: 'commandEnd', index, total, summary, attempt });
  }
  } finally {
    // Cleanup through CDP would reconnect after abort if the cancellation path
    // already detached the debugger. The chat owner performs the final detach.
    if (!deps.isCancelled?.() && deps.browserManager?.stopPageStateWatcher) {
      await deps.browserManager.stopPageStateWatcher().catch(() => {});
    }
  }

  return summaries;
}

// fallbackInterpretation removed. We favor pure structured LLM outputs.

export async function runAssistantInteraction(options: {
  ollamaClient: ModelClient;
  providerName?: string;
  allowRemoteScreenshotAnalysis?: boolean;
  prompt: string;
  model: string;
  deps: AssistantExecutionDeps;
  localModels?: LegacyLocalModels;
}): Promise<AssistantInteractionResult> {
  const { ollamaClient, prompt, model, deps, localModels } = options;
  if (localModels && !deps.localModels) {
    deps.localModels = localModels;
  }
  const providerName = options.providerName ?? 'ollama';
  const maySendImagesToProvider = providerName === 'embedded' || options.allowRemoteScreenshotAnalysis === true;
  const basePrompt = prompt;
  // O primeiro contexto contém IDs visuais válidos apenas para a primeira
  // decisão. As continuações devem preservar o objetivo e o histórico, mas
  // nunca carregar candidatos antigos como se ainda fossem executáveis.
  const continuationBasePrompt = basePrompt
    .replace(/\nBEGIN_DYNAMIC_VISUAL_OBSERVATION[\s\S]*?END_DYNAMIC_VISUAL_OBSERVATION\n?/g, '\n')
    .replace(/\n\[PONTOS DE REFERÊNCIA AUXILIARES[\s\S]*?(?=\n\n|\n\(Aguardando|$)/g, '\n')
    .replace(/\nElementos interativos marcados[\s\S]*?(?=\n\n|\n\(Aguardando|$)/g, '\n');
  const cleanedContinuationBase = continuationBasePrompt
    .replace(/\n+Assistant:\s*$/i, '')
    .trim();
  const maxAttempts = 4; // retries dentro de um mesmo passo do plano
  let maxRounds = 35; // limite generoso e adaptativo de passos/re-consultas por interação

  // Usar modelos locais se disponíveis
  const useLocalModels = localModels && deps.browserManager;
  if (useLocalModels) {
    localModels.pinActiveTask?.();
  }

  let promptForAttempt = basePrompt;
  let lastParsed: ParsedAgentResponse | null = null;
  let lastExecution: CommandExecutionSummary[] = [];
  let lastRaw = '';
  let round = 1;
  const allExecution: CommandExecutionSummary[] = [];
  const loopState = createAgentLoopState({ maxRounds });
  const emitPhase = (phase: 'context' | 'decision' | 'validation' | 'authorization' | 'execution' | 'observation' | 'compaction' | 'complete') => {
    loopState.phase = phase;
    deps.progress?.({ type: 'phase', phase, round: loopState.round });
    if (phase === 'context' || phase === 'decision' || phase === 'validation' || phase === 'observation') {
      void deps.actionAgent?.setCursorLoading?.(true);
    } else if (phase === 'execution' || phase === 'authorization' || phase === 'complete') {
      void deps.actionAgent?.setCursorLoading?.(false);
    }
  };

  // SDD: Especificação do plano gerenciada e preservada pelo Harness
  let activeSpec: {
    steps: PlanStep[];
    goal?: string;
  } | null = null;

  const checklistSessionId = `tab-${deps.tabId ?? 'default'}`;
  const restoredSpec = defaultChecklistStore.load(checklistSessionId);

  // Só reaproveitamos o checklist restaurado se o objetivo (goal) bater com a tarefa atual
  const currentGoalPrefix = prompt.trim().slice(0, 100);
  const isMatchingGoal = Boolean(
    restoredSpec &&
    restoredSpec.goal &&
    (restoredSpec.goal.startsWith(currentGoalPrefix) || currentGoalPrefix.startsWith(restoredSpec.goal.slice(0, 100)))
  );

  // Progresso do plano rastreado LOCALMENTE. `completedSteps` avança apenas
  // quando um passo é REALMENTE executado e verificado — nunca confiamos no
  // `currentStep` do modelo (ele omite/não incrementa, causando loops ou
  // falso sucesso). `planSteps` é estabilizado na primeira resposta com plano.
  let completedSteps = isMatchingGoal ? (restoredSpec?.currentStepIndex ?? 0) : 0;
  let planSteps = 0;
  if (isMatchingGoal && restoredSpec && restoredSpec.steps && restoredSpec.steps.length > 0) {
    activeSpec = {
      steps: restoredSpec.steps as PlanStep[],
      goal: restoredSpec.goal,
    };
    planSteps = activeSpec.steps.length;
    maxRounds = Math.max(35, planSteps * 3);
    console.log(`[AssistantResponse] 📋 Checklist recuperado do storage (${planSteps} passos, passo atual: ${completedSteps + 1})`);
  } else if (restoredSpec && !isMatchingGoal) {
    defaultChecklistStore.clear(checklistSessionId);
  }

  const persistChecklist = () => {
    if (activeSpec && activeSpec.steps) {
      defaultChecklistStore.save(checklistSessionId, {
        goal: activeSpec.goal ?? prompt.slice(0, 500),
        steps: activeSpec.steps as SpecStep[],
        currentStepIndex: completedSteps,
      });
    }
  };

  let repeatCount = 0;
  let stepCorrections = 0;
  let emptyCommandCount = 0;
  let lastScrollMetrics: ScrollMetrics | null = null;
  let hasLocalVisualGrounding = Boolean(
    prompt.includes('BEGIN_VISUAL_PAGE_OBSERVATION') ||
    prompt.includes('CONTROLES VISUAIS IDENTIFICADOS')
  );
  let hasRichSemanticDom = Boolean(
    prompt.includes('CONTROLES INTERATIVOS IDENTIFICADOS') ||
    prompt.includes('BEGIN_PAGE_UNDERSTANDING') ||
    prompt.includes('DROPDOWN DE AUTOCOMPLETE')
  );
  const EMPTY_COMMAND_LIMIT = 3;
  let lastExecutedCommandSigs: Set<string> | null = null;
  const stepFailureCounts = new Map<number, number>();

  const promptWantsVision = /\b(imagem|foto|gráfico|grafico|figura|canvas|desenho|print|printscreen|screenshot|leia a imagem)\b/i.test(prompt);
  let forceVisualObservation = promptWantsVision;

  // Estado atual da página para continuar o plano ou reforçar tentativas.
  const buildPageContextBlock = async (includeFallbackReferences = false, forceVisual = false): Promise<string> => {
    void includeFallbackReferences;
    let ctx = '';
    let visualObservationDone = false;
    let scrollMetrics: ScrollMetrics | null = null;

    if (deps.browserManager) {
      scrollMetrics = await fetchScrollMetrics(deps.browserManager as any);
    }

    const shouldRunVision = Boolean(forceVisual || forceVisualObservation);
    if (forceVisualObservation) {
      forceVisualObservation = false;
    }

    // 1. Rota Primária: DOM Scraping e Entendimento Semântico Ultra-rápido (~15ms)
    let pageSnapshot = null;
    let markedElements: any[] = [];
    if (!shouldRunVision && deps.pageUnderstanding) {
      try {
        const domStart = Date.now();
        pageSnapshot = await deps.pageUnderstanding.capture();
        const domDuration = Date.now() - domStart;
        console.log(`[Timing] ⏱️ DOM Semantic Extraction: ${domDuration}ms`);
        if (pageSnapshot) {
          ctx += `${deps.pageUnderstanding.toContext(pageSnapshot)}\n`;
        }
      } catch (error) {
        console.warn('[AssistantResponse] Falha no entendimento semântico da página:', error);
      }
    }

    const vp = (deps.actionAgent as any)?.visualPerception ?? (deps.localModels as any)?.visualPerception;
    if (!shouldRunVision && vp && typeof vp.markInteractiveElements === 'function') {
      try {
        const vpStart = Date.now();
        markedElements = await vp.markInteractiveElements({ renderMarkers: false });
        const vpDuration = Date.now() - vpStart;
        console.log(`[Timing] ⏱️ Interactive Element Grounding: ${vpDuration}ms (${markedElements.length} elementos)`);
        if (Array.isArray(markedElements) && markedElements.length > 0) {
          ctx += '\n[CONTROLES INTERATIVOS IDENTIFICADOS NA PÁGINA (GROUNDING DIRETO)]:\nREGRA DE OURO PARA CLIQUES: Use SEMPRE {"type":"clickId","data":{"id":N}} com o ID abaixo para clicar no elemento com precisão:\n';
          markedElements.forEach((el: any) => {
            const markerId = Number.isInteger(el.id) ? el.id : Number(el.text);
            const rawLabel = (el.text && String(el.text) !== String(markerId) ? el.text : '') || el.ariaLabel || el.placeholder || el.name || '';
            const label = rawLabel ? ` "${rawLabel.slice(0, 60)}"` : '';
            const coords = el.location ? ` em (x: ${Math.round(el.location.x + el.location.width / 2)}, y: ${Math.round(el.location.y + el.location.height / 2)})` : (el.center ? ` em (x: ${Math.round(el.center.x)}, y: ${Math.round(el.center.y)})` : '');
            const kind = el.editable ? 'campo editável' : (el.role === 'button' || el.type === 'button' || el.semanticHint === 'submit' ? 'botão' : (el.role === 'link' || el.type === 'a' ? 'link' : (el.semanticHint === 'combobox-option' || el.role === 'option' ? 'opção de autocomplete' : 'controle')));
            const state = [el.editable ? 'editável' : '', el.disabled ? 'desabilitado' : ''].filter(Boolean).join(', ');
            const stateStr = state ? ` [${state}]` : '';
            ctx += `- [ID ${Number.isInteger(markerId) ? markerId : '?'}] ${kind}${label}${coords}${stateStr}\n`;
          });

          const hasOpenOptions = markedElements.some(
            (el: any) => el.semanticHint === 'combobox-option' || el.role === 'option' || (el.role === 'listbox' && el.text)
          );
          if (hasOpenOptions) {
            ctx += `\n[⚠️ DROPDOWN DE AUTOCOMPLETE / SUGESTÕES ABERTO NA TELA]:
Existem opções de seleção abertas na lista acima (ex: aeroportos ou cidades).
REGRA OBRIGATÓRIA: Para fixar o valor digitado, você DEVE clicar na opção correspondente usando {"type":"clickId","data":{"id":N}} antes de avançar para outros campos!\n`;
          }
        }
      } catch (error) {
        console.warn('[AssistantResponse] Falha ao marcar elementos interativos:', error);
      }
    }

    const hasRichDom = Boolean(
      (pageSnapshot && pageSnapshot.fullText && pageSnapshot.fullText.trim().length > 20) ||
      (Array.isArray(markedElements) && markedElements.length > 0)
    );
    hasRichSemanticDom = hasRichDom;

    // 2. Rota Secundária: Visão Multimodal sob demanda
    // Acionada quando solicitada explicitamente no prompt ou quando a página não possui DOM/árvore de elementos
    if ((promptWantsVision || forceVisual || (!hasRichDom && !vp)) && useLocalModels) {
      try {
        const visionStart = Date.now();
        const analysis = await localModels.analyzePageContent();
        const visionDuration = Date.now() - visionStart;
        console.log(`[Timing] ⏱️ Visual Perception: ${visionDuration}ms`);
        if (analysis && (analysis.description || (Array.isArray(analysis.elements) && analysis.elements.length > 0))) {
          if (!scrollMetrics && analysis.scrollInfo) {
            scrollMetrics = analysis.scrollInfo;
          }
          ctx += `BEGIN_VISUAL_PAGE_OBSERVATION\n${safeVisualObservation(analysis.description)}\nEND_VISUAL_PAGE_OBSERVATION\n`;
          ctx += 'IMPORTANTE: Navegação 100% visual via visão computacional, mouse e teclado virtuais. Interaja observando a imagem/tela e indicando as coordenadas (x, y) de cada controle.\n';

          if (Array.isArray(analysis.elements) && analysis.elements.length > 0) {
            ctx += '\n[CONTROLES VISUAIS IDENTIFICADOS NA TELA]:\nREGRA DE OURO PARA CLIQUES: Se o controle desejado constar nesta lista, use SEMPRE {"type":"clickId","data":{"id":N}} ou as coordenadas exatas informadas abaixo:\n';
            analysis.elements.forEach((el: any) => {
              const markerId = Number.isInteger(el.id) ? el.id : Number(el.text);
              const rawLabel = (el.text && String(el.text) !== String(markerId) ? el.text : '') || el.ariaLabel || el.placeholder || el.name || '';
              const label = rawLabel ? ` "${rawLabel.slice(0, 60)}"` : '';
              const coords = el.location ? ` em (x: ${Math.round(el.location.x + el.location.width / 2)}, y: ${Math.round(el.location.y + el.location.height / 2)})` : (el.center ? ` em (x: ${Math.round(el.center.x)}, y: ${Math.round(el.center.y)})` : '');
              const kind = el.editable ? 'campo editável' : (el.role === 'button' || el.type === 'button' || el.semanticHint === 'submit' ? 'botão' : (el.role === 'link' || el.type === 'a' ? 'link' : 'controle'));
              const state = [el.editable ? 'editável' : '', el.disabled ? 'desabilitado' : ''].filter(Boolean).join(', ');
              const stateStr = state ? ` [${state}]` : '';
              ctx += `- [ID ${Number.isInteger(markerId) ? markerId : '?'}] ${kind}${label}${coords}${stateStr}\n`;
            });
          }
          visualObservationDone = true;
          hasLocalVisualGrounding = true;
        }
      } catch (error) {
        console.warn('[AssistantResponse] Falha na percepção visual sob demanda:', error);
      }
    }

    if (!visualObservationDone && !pageSnapshot && deps.pageUnderstanding) {
      try {
        const snapshot = await deps.pageUnderstanding.capture();
        if (snapshot) ctx += `${deps.pageUnderstanding.toContext(snapshot)}\n`;
      } catch (error) {
        console.warn('[AssistantResponse] Falha ao capturar entendimento da página (fallback):', error);
      }
    }

    if (scrollMetrics) {
      lastScrollMetrics = scrollMetrics;
      ctx += `\n${formatScrollStateBlock(scrollMetrics)}\n`;
    }

    let currentUrl = pageSnapshot?.url;
    if (!currentUrl && deps.browserManager) {
      try {
        currentUrl = await deps.browserManager.evaluate<string>('window.location.href');
      } catch { /* Current URL is optional context. */ }
    }

    if (deps.sessionMemory && typeof currentUrl === 'string' && currentUrl.startsWith('http')) {
      try {
        const trajectory = deps.sessionMemory.findDomainTrajectory(currentUrl, prompt);
        if (trajectory) {
          const parsedSteps = JSON.parse(trajectory.stepsJson);
          if (Array.isArray(parsedSteps) && parsedSteps.length > 0) {
            const stepsStr = parsedSteps.map((s: any, idx: number) => `  ${idx + 1}. ${s.description}`).join('\n');
            ctx += `\n[DEMONSTRAÇÃO DE FLUXO BEM-SUCEDIDO NESTE SITE (Replay Episódico)]\nObjetivo semelhante anterior: "${trajectory.goal}"\nPassos validados no domínio ${trajectory.domain}:\n${stepsStr}\nUse esta demonstração como referência in-context para manter alta precisão no plano e comandos.\n`;
          }
        }
      } catch (err) {
        console.warn('[AssistantResponse] Falha na busca de trajetórias episódicas:', err);
      }
    }

    return ctx;
  };

  let lastAttemptCoordinates: { x: number; y: number } | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (deps.isCancelled?.()) {
      defaultChecklistStore.clear(checklistSessionId);
      localModels?.unpinActiveTask?.();
      deps.progress?.({ type: 'aborted', reason: 'fallback', raw: lastRaw });
      return { raw: lastRaw, reply: 'Interação cancelada pelo usuário.', parsed: lastParsed, mode: 'aborted', execution: allExecution, success: false };
    }
    loopState.round += 1;
    emitPhase('context');
    const boundedContext = compactContext(promptForAttempt, 480_000);
    if (boundedContext.compacted) {
      emitPhase('compaction');
      deps.progress?.({ type: 'compacted', before: boundedContext.before, after: boundedContext.after });
      deps.log({ event: 'context-compacted', before: boundedContext.before, after: boundedContext.after });
      promptForAttempt = boundedContext.text;
    }
    // Preferir usar o método 'chat' se estiver disponível (melhor para Ollama Cloud)
    emitPhase('decision');
    let result: { response: string };
    try {
      console.log(`[AssistantResponse] Chamando provider "${providerName}" (modelo: ${model}, tentativa: ${attempt})`);

      let screenshot: string | undefined;
      let focusCrop: string | undefined;

      // Otimização: se a percepção visual/grounding já foi extraída localmente,
      // e o usuário não pediu análise visual explícita no prompt, NÃO capturamos ou transmitimos screenshot pesado para a LLM na nuvem.
      const shouldOmitRemoteScreenshot = Boolean(
        !maySendImagesToProvider ||
        (!promptWantsVision && !forceVisualObservation && (hasRichSemanticDom || hasLocalVisualGrounding || useLocalModels) && attempt === 1) ||
        (hasLocalVisualGrounding && (typeof localModels?.getEmbeddedModels === 'function' && localModels.getEmbeddedModels()?.isReady))
      );

      if (!shouldOmitRemoteScreenshot && typeof deps.browserManager?.captureScreenshot === 'function') {
        try {
          screenshot = await deps.browserManager.captureScreenshot();
        } catch (screenshotError) {
          console.warn('[AssistantResponse] Falha ao capturar screenshot para o modelo:', screenshotError);
        }
      }

      // Lupa Visual: se for retry (attempt > 1) e temos as coordenadas da ação anterior que falhou,
      // capturamos um recorte 320x320px de alta resolução centrado exatamente onde o cursor/alvo estava!
      if (maySendImagesToProvider && attempt > 1 && lastAttemptCoordinates && typeof deps.browserManager?.captureFocusCrop === 'function') {
        try {
          focusCrop = await deps.browserManager.captureFocusCrop(lastAttemptCoordinates, 320);
          if (focusCrop) {
            console.log(`[AssistantResponse] 🔍 Lupa Visual anexada ao modelo: recorte de alta precisão 320x320px ao redor de (${lastAttemptCoordinates.x}, ${lastAttemptCoordinates.y})`);
          }
        } catch (cropErr) {
          console.warn('[AssistantResponse] Falha ao capturar foco ampliado (Lupa Visual):', cropErr);
        }
      }

      const modelImages: string[] = [];
      if (screenshot) modelImages.push(screenshot);
      if (focusCrop) modelImages.push(focusCrop);
      const imagesToPass = modelImages.length > 0 ? modelImages : undefined;

      if (screenshot) {
        console.log(`[AssistantResponse] ✅ Screenshot capturado e anexado ao modelo (${Math.round(screenshot.length / 1024)} KB)`);
      } else if (hasRichSemanticDom && !promptWantsVision) {
        console.log('[AssistantResponse] ⚡ DOM Rico & Semântico ativo: inferência puramente textual via árvore de acessibilidade (sem visão pesada).');
      } else if (shouldOmitRemoteScreenshot) {
        console.log('[AssistantResponse] ⚡ Otimização ativa: screenshot dispensado para nuvem (grounding visual local já extraído pelo ShowUI).');
      } else {
        console.log('[AssistantResponse] ℹ️ Modelo operando sem visão.');
      }

      const llmStart = Date.now();
      if (ollamaClient.stream) {
        let streamed = '';
        for await (const event of ollamaClient.stream({
          messages: [{ role: 'user', content: promptForAttempt }],
          model,
          format: 'json',
          schema: AGENT_RESPONSE_SCHEMA,
          images: imagesToPass,
        })) {
          if (event.type === 'delta') {
            streamed += event.text;
            deps.log({ event: 'model-delta', text: event.text, attempt });
          } else if (event.type === 'complete') {
            streamed = event.text;
          }
        }
        result = { response: streamed.trim() };
      } else if (ollamaClient.chat) {
        result = await ollamaClient.chat({
          messages: [{ role: 'user', content: promptForAttempt }],
          model,
          format: 'json',
          schema: AGENT_RESPONSE_SCHEMA,
          images: imagesToPass,
        });
      } else {
        result = await ollamaClient.generate({
          prompt: promptForAttempt,
          model,
          format: 'json',
          schema: AGENT_RESPONSE_SCHEMA,
          images: imagesToPass,
        });
      }
      const llmDuration = Date.now() - llmStart;
      console.log(`[Timing] ⏱️ LLM Provider (${providerName}/${model}): ${llmDuration}ms`);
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
      defaultChecklistStore.clear(checklistSessionId);
      localModels?.unpinActiveTask?.();
      return {
        reply: `Erro ao chamar o modelo "${model}" (provider ${providerName}): ${errorMessage}.${hint}`,
        success: false,
        mode: 'aborted',
        parsed: null,
        execution: [],
        raw: '',
      };
    }
    lastRaw = result?.response ?? '';
    const parsed = parseAgentResponse(lastRaw);

    if (!parsed) {
      deps.progress?.({ type: 'aborted', reason: 'no-commands', raw: lastRaw });
      defaultChecklistStore.clear(checklistSessionId);
      localModels?.unpinActiveTask?.();
      return {
        raw: lastRaw,
        reply: lastRaw,
        parsed: null,
        mode: 'aborted',
        execution: [],
        success: false,
      };
    }
    emitPhase('validation');

    // Harness Spec State (SDD):
    // Se o modelo ou o plano inicial definir passos, o Harness armazena e preserva esse Spec.
    if (!activeSpec && Array.isArray(parsed.plan) && parsed.plan.length > 0) {
      activeSpec = {
        steps: parsed.plan,
      };
      planSteps = parsed.plan.length;
      maxRounds = Math.max(35, planSteps * 3);
    } else if (activeSpec && Array.isArray(parsed.plan) && parsed.plan.length > 0) {
      // Replanejamento dinâmico: ocorre quando explicitamente solicitado (replan: true)
      if (parsed.replan) {
        if (completedSteps === 0) {
          activeSpec.steps = parsed.plan;
          planSteps = parsed.plan.length;
          completedSteps = 0;
          maxRounds = Math.max(35, planSteps * 3);
          repeatCount = 0;
          lastExecutedCommandSigs = null;
          console.log(`[AssistantResponse] 🔄 Novo plano global assimilado (${planSteps} passos).`);
        } else {
          // Replanejamento de passos restantes / sub-tarefas da etapa atual:
          activeSpec.steps = replanRemainingSteps(
            activeSpec.steps as SpecStep[],
            completedSteps,
            parsed.plan as SpecStep[],
          ) as PlanStep[];
          planSteps = activeSpec.steps.length;
          console.log(`[AssistantResponse] 🔄 Replanejamento dinâmico de passos restantes assimilado: ${planSteps} passos totais (${completedSteps} concluídos, ${planSteps - completedSteps} restantes).`);
          maxRounds = Math.max(35, planSteps * 3);
          repeatCount = 0;
          lastExecutedCommandSigs = null;
        }
        persistChecklist();
      }
    }

    // Se o modelo omitir o plano em rodadas subsequentes, recuperar do activeSpec
    if (activeSpec && (!parsed.plan || parsed.plan.length === 0)) {
      parsed.plan = activeSpec.steps;
    }

    const hasActivePlan = Boolean(activeSpec && planSteps > 0);
    const isPlan = hasActivePlan || (
      parsed.mode === 'execute_plan' &&
      Array.isArray(parsed.plan) &&
      parsed.plan.length > 0
    );
    if (isPlan && planSteps === 0 && Array.isArray(parsed.plan)) {
      planSteps = parsed.plan.length;
      maxRounds = Math.max(35, planSteps * 3);
    }
    const pendingWork = isPlan && completedSteps < planSteps;
    // `currentStep` do modelo é 1-based; -1 quando omitido (não confiável).
    const modelStep = parsed.currentStep > 0 ? parsed.currentStep : -1;

    // GUARD_REPEAT: detecta repetição estagnada CONSECUTIVA (comandos idênticos aos
    // da tentativa imediatamente anterior que não surtiram efeito na página).
    // Não bloqueia ações legítimas necessárias em replanejamentos ou correções de formulário.
    const commandSig = (cmd: ActionCommand): string => {
      const data = { ...(cmd.data ?? {}) } as Record<string, unknown>;
      return `${cmd.type}:${JSON.stringify(data)}`;
    };

    const allCommandsRepeated =
      lastExecutedCommandSigs !== null &&
      parsed.commands.length > 0 &&
      parsed.commands.every((cmd) => lastExecutedCommandSigs!.has(commandSig(cmd)));
    if (isPlan && allCommandsRepeated) {
      repeatCount += 1;
      stepCorrections += 1;
      deps.progress?.({ type: 'retry', reason: `passo repetido; próximo passo esperado: ${completedSteps + 1}`, attempt });

      // Se temos o árbitro/árvore de decisão do Laya, consultamos o Laya para decidir o rumo
      if (deps.decisionGate) {
        const loopDecision = await deps.decisionGate.evaluate({
          gate: 'loop-recovery',
          state: sanitizeDecisionState({
            goal: prompt.slice(0, 800),
            currentStep: completedSteps + 1,
            repeatCount,
            stagnationReason: 'O modelo propôs comandos idênticos a uma etapa anterior que não alterou o estado da página.',
            plan: parsed.plan.slice(0, 5).map((step) => ({ description: step.description, action: step.action })),
          }),
          questions: {
            control: {
              type: 'choice',
              instructions: 'The model repeated actions that did not mutate page state. Choose the next control-flow branch.',
              options: {
                request_replan: 'Re-observe the page and generate an alternative step (e.g. clicking a visible submit/search button or option).',
                escalate_to_visual: 'Switch to visual perception to ground target coordinates.',
                abort: 'Safely abort if there is no path forward.',
                defer: 'Retry with targeted prompt guidance.',
              },
            },
          },
          fallback: 'request_replan',
          allowedBranches: ['request_replan', 'escalate_to_visual', 'abort', 'defer'],
        });

        if (loopDecision.applied) {
          if (loopDecision.effectiveBranch === 'abort') {
            console.log('[AssistantResponse] 🛑 Laya determinou aborto seguro após estagnação.');
            deps.progress?.({ type: 'aborted', reason: 'no-commands', raw: result.response });
            defaultChecklistStore.clear(checklistSessionId);
            localModels?.unpinActiveTask?.();
            return {
              raw: result.response,
              reply: `${parsed.reply} (O árbitro de decisão Laya determinou encerramento seguro após estagnação.)`,
              parsed,
              mode: 'parsed',
              execution: allExecution,
              success: false,
            };
          } else if (loopDecision.effectiveBranch === 'escalate_to_visual') {
            console.log('[AssistantResponse] 👁️ Laya determinou escalação para percepção visual (ShowUI) diante de comandos repetidos.');
            forceVisualObservation = true;
          }
        }
      }

      // Apenas aborta por contagem se o Laya NÃO estiver presente (fallback legado de 3 tentativas)
      // ou se atingir o limite máximo absoluto de segurança (6 repetições consecutivas sem progresso).
      if (!deps.decisionGate && repeatCount >= 3) {
        console.log(
          `[AssistantResponse] Modelo não avançou após 3 repetições (sem Laya ativo); abortando plano.`,
        );
        deps.progress?.({ type: 'aborted', reason: 'no-commands', raw: result.response });
        defaultChecklistStore.clear(checklistSessionId);
        localModels?.unpinActiveTask?.();
        return {
          raw: result.response,
          reply: `${parsed.reply} (O modelo não conseguiu avançar para o próximo passo do plano após 3 tentativas.)`,
          parsed,
          mode: 'parsed',
          execution: allExecution,
          success: false,
        };
      } else if (repeatCount >= 6) {
        console.log(
          `[AssistantResponse] Limite de segurança atingido (${repeatCount} repetições); abortando plano para evitar loop infinito.`,
        );
        deps.progress?.({ type: 'aborted', reason: 'no-commands', raw: result.response });
        defaultChecklistStore.clear(checklistSessionId);
        localModels?.unpinActiveTask?.();
        return {
          raw: result.response,
          reply: `${parsed.reply} (O plano atingiu o limite de segurança de repetições consecutivas.)`,
          parsed,
          mode: 'parsed',
          execution: allExecution,
          success: false,
        };
      }

      console.log(
        `[AssistantResponse] Modelo repetiu comandos já executados (${repeatCount}). Solicitando nova observação e estratégia para o passo ${completedSteps + 1}.`,
      );
      if (round < maxRounds) {
        round += 1;
        const pageCtx = await buildPageContextBlock(true);
        const nextStepDesc = activeSpec?.steps?.[completedSteps]?.description ? ` (${activeSpec.steps[completedSteps].description})` : '';

        let repeatGuidance = 'ATENÇÃO: A ação anterior não alterou a página ou foi repetida. NÃO repita a mesma ação. Se você estava tentando submeter uma busca ou formulário, clique DIRETAMENTE no botão visível de pesquisa/confirmação usando clickId ou selecione uma das opções/links disponíveis na tela.';
        if (pageCtx.includes('DROPDOWN DE AUTOCOMPLETE') || pageCtx.includes('opção de autocomplete')) {
          repeatGuidance = '🚨 ATENÇÃO CRÍTICA (AUTOCOMPLETE/COMBOBOX): O dropdown com a lista de sugestões já está ABERTO na tela para o texto digitado! NÃO digite novamente no campo de texto. Você DEVE clicar em uma das opções sugeridas (ex: [ID N] opção de autocomplete) usando {"type":"clickId","data":{"id":N}} para confirmar a seleção antes de avançar para outros campos!';
        }

        promptForAttempt = `${cleanedContinuationBase}

[CONTINUAÇÃO DO PLANO — passo ${completedSteps + 1} de ${planSteps}${nextStepDesc}]
Plano em execução: ${JSON.stringify(activeSpec?.steps ?? parsed.plan)}
Passos 1..${completedSteps} já foram executados.
${repeatGuidance}

Estado atual da página (elementos re-marcados; IDs antigos não valem mais):
${pageCtx}

Responda SOMENTE com os comandos do passo ${completedSteps + 1} (currentStep=${completedSteps + 1}) usando os controles visíveis acima.

Assistant:`;
        attempt = 0;
        continue;
      }
    }

    // EXECUTE / CONTINUE / DONE: há comandos reais para executar.
    if (parsed.commands.length > 0) {
      if (deps.decisionGate) {
        const gateDecision = await deps.decisionGate.evaluate({
          gate: 'pre-execution',
          state: sanitizeDecisionState({
            goal: prompt.slice(0, 800),
            currentStep: completedSteps + 1,
            proposedCommands: parsed.commands.map((command) => {
              const data = command.data as Record<string, unknown> | undefined;
              return { type: command.type, data: data ? { ...data, text: data.text ? '[REDACTED]' : undefined } : undefined };
            }),
            plan: parsed.plan.slice(0, 5).map((step) => ({ description: step.description, action: step.action, successCriteria: step.successCriteria })),
            retries: repeatCount,
          }),
          questions: {
            control: {
              type: 'choice',
              instructions: 'Choose the next control-flow branch for the proposed browser action.',
              options: {
                proceed_to_validation: 'Continue with normal validation and authorization.',
                observe_more: 'Capture a fresh observation before executing.',
                request_replan: 'Ask the controller to re-evaluate the current step.',
                defer: 'Use the legacy decision path.',
              },
            },
          },
          fallback: 'proceed_to_validation',
          allowedBranches: ['proceed_to_validation', 'observe_more', 'request_replan', 'defer'],
        });
        if (gateDecision.applied && gateDecision.effectiveBranch !== 'proceed_to_validation') {
          promptForAttempt = `${continuationBasePrompt}\n\nThe decision gate requested ${gateDecision.effectiveBranch}. Re-observe the current page and return only the next structured step.`;
          continue;
        }
      }
      const maxCommands = deps.limits?.maxCommandsPerRound ?? 1;
      if (parsed.commands.length > maxCommands) {
        console.log(`[AssistantResponse] ⚡ ReAct Atômico: limitando lote de ${parsed.commands.length} comandos para o primeiro comando (${maxCommands} ação por turno).`);
        parsed.commands = parsed.commands.slice(0, maxCommands);
      }
      console.log(
        '[AssistantResponse] Comandos recebidos para execução:',
        parsed.commands.map(commandTelemetry),
      );
      console.log('[AssistantResponse] Plano de ação:', {
        stepCount: parsed.plan.length,
        steps: parsed.plan.map(({ id, status }) => ({ id, status })),
      });
      deps.progress?.({ type: 'planReady', plan: parsed.commands, attempt });
      emitPhase('authorization');
      const execution = await executeCommands(parsed.commands, deps, attempt);
      if (deps.isCancelled?.()) {
        deps.progress?.({ type: 'aborted', reason: 'fallback', raw: result.response });
        defaultChecklistStore.clear(checklistSessionId);
        localModels?.unpinActiveTask?.();
        return {
          raw: result.response,
          reply: 'Interação cancelada pelo usuário.',
          parsed,
          mode: 'aborted',
          execution: allExecution,
          success: false,
        };
      }
      emitPhase('observation');
      allExecution.push(...execution);
      lastParsed = parsed;
      lastExecution = execution;
      const denied = execution.find(item => item.result === 'denied');
      if (denied) {
        defaultChecklistStore.clear(checklistSessionId);
        localModels?.unpinActiveTask?.();
        return { raw: result.response, reply: denied.error ?? 'Autorização recusada. Nenhuma nova tentativa será executada.', parsed, mode: 'aborted', execution: allExecution, success: false };
      }

      // A execução operacional, sozinha, não conclui um passo. Resultados
      // inconclusivos voltam ao ciclo de observação e recuperação.
      const actuallyExecuted = execution.length > 0;
      let executionSuccess =
        actuallyExecuted &&
        execution.every((item) => {
          if (item.result !== 'success') return false;
          if (!item.verification) return true;
          if (item.verification.outcome === 'failed') return false;
          if (item.verification.outcome === 'inconclusive') return false;
          return true;
        });

      if (deps.decisionGate) {
        const observationDecision = await deps.decisionGate.evaluate({
          gate: 'post-observation',
          state: sanitizeDecisionState({
            currentStep: completedSteps + 1,
            execution: execution.map((item) => ({
              type: item.command.type,
              result: item.result,
              verification: item.verification?.outcome,
              detail: item.verification?.detail,
            })),
            evidenceConfirmed: executionSuccess,
          }),
          questions: {
            control: {
              type: 'choice',
              instructions: 'Choose the next control-flow branch after observing tool evidence.',
              options: {
                complete: 'Complete only when the success criteria are confirmed by evidence.',
                retry: 'Retry the current step using the bounded legacy retry path.',
                observe_more: 'Capture another observation before selecting a branch.',
                defer: 'Use the legacy reconciliation path.',
              },
            },
          },
          fallback: executionSuccess ? 'complete' : 'retry',
          allowedBranches: ['complete', 'retry', 'observe_more', 'defer'],
        });
        if (observationDecision.applied && observationDecision.effectiveBranch !== 'complete') executionSuccess = false;
      }

      deps.progress?.({ type: 'complete', execution, success: executionSuccess, attempt });

      if (executionSuccess) {
        // Passo concluído de verdade → avança o contador LOCAL e registra as
        // assinaturas dos comandos executados (para detectar repetição).
        if (isPlan) {
          completedSteps += 1;
          const reconciled: StepProgressState = reconcileStepProgress({
            state: { completedSteps: completedSteps - 1, pendingStep: completedSteps, planSteps, corrections: stepCorrections },
            modelStep,
            planSteps,
            execution: execution.map((item): ToolResult => item.toolResult ?? {
              id: `tool-${attempt}-${allExecution.length + 1}`,
              command: item.command,
              status: 'success',
              attempt,
              startedAt: item.startedAt ?? Date.now(),
              finishedAt: item.finishedAt ?? Date.now(),
              evidence: item.verification ? [{ kind: 'dom', detail: item.verification.detail }] : undefined,
            }),
          });
          completedSteps = reconciled.completedSteps;
          stepCorrections = reconciled.corrections;
          persistChecklist();
          deps.progress?.({ type: 'stepCompleted', step: completedSteps, total: planSteps, evidence: execution.map((item): ToolResult => item.toolResult ?? {
            id: `tool-${attempt}-step-${completedSteps}`,
            command: item.command,
            status: 'success',
            attempt,
            startedAt: item.startedAt ?? Date.now(),
            finishedAt: item.finishedAt ?? Date.now(),
          }) });
        }
        lastExecutedCommandSigs = new Set(parsed.commands.map(commandSig));
        emptyCommandCount = 0;
        repeatCount = 0;
        lastAttemptCoordinates = null;

        if (isPlan && completedSteps < planSteps && round < maxRounds) {
          round += 1;
          deps.progress?.({ type: 'planReady', plan: parsed.commands, attempt });
          const pageCtx = await buildPageContextBlock();
          const nextStepNum = completedSteps + 1;
          deps.progress?.({ type: 'nextStepRequested', step: nextStepNum, total: planSteps });
          const isNextStepFinal = nextStepNum === planSteps;

          const nextStep = activeSpec?.steps?.[nextStepNum - 1];
          const nextStepDesc = nextStep?.description ? ` (${nextStep.description})` : '';
          const nextStepCriteria = nextStep?.successCriteria ? `\nCritério de sucesso esperado: ${nextStep.successCriteria}` : '';

          const guidance = isNextStepFinal
            ? `Se o passo ${nextStepNum} for a conclusão/resumo/resposta final (sem novas ações no navegador), forneça o TEXTO COMPLETO E DETALHADO do resumo/resposta no campo "reply" e envie "commands": []. NÃO responda com promessas como "Vou analisar" ou "Aguarde"; forneça o resumo completo agora com base no conteúdo da página!`
            : `Responda com os comandos APENAS do passo ${nextStepNum} (currentStep=${nextStepNum}). Não repita passos já concluídos.`;

          promptForAttempt = `${cleanedContinuationBase}

[CONTINUAÇÃO DO PLANO — passo ${nextStepNum} de ${planSteps}${nextStepDesc}]
Plano em execução: ${JSON.stringify(activeSpec?.steps ?? parsed.plan)}
Passos 1..${completedSteps} já foram executados e CONFIRMADOS com sucesso. Não os repita.
Resultado do último passo: ${summarizeExecution(execution)}${nextStepCriteria}

Estado atual da página (elementos re-marcados; IDs antigos não valem mais):
${pageCtx}

${guidance}

Assistant:`;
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

        void deps.actionAgent?.setCursorLoading?.(false);
        void deps.actionAgent?.scheduleCursorDismissal?.(5000);
        defaultChecklistStore.clear(checklistSessionId);
        localModels?.unpinActiveTask?.();
        const allStepsCompleted = !isPlan || completedSteps >= planSteps;
        if (allStepsCompleted && deps.sessionMemory) {
          try {
            let finalUrl: string | undefined;
            if (deps.browserManager) {
              finalUrl = await deps.browserManager.evaluate<string>('window.location.href').catch(() => undefined);
            }
            if (typeof finalUrl === 'string' && finalUrl.startsWith('http')) {
              deps.sessionMemory.saveDomainTrajectory(
                finalUrl,
                prompt,
                activeSpec?.steps ?? parsed.plan,
                allExecution.map((item) => item.command),
              );
            }
          } catch { /* Memory persistence is best-effort. */ }
        }
        return {
          raw: result.response,
          reply: enhancedReply,
          parsed: {
            ...parsed,
            currentStep: completedSteps,
            plan: activeSpec?.steps ?? parsed.plan,
          },
          mode: 'parsed',
          execution: allExecution,
          success: allStepsCompleted,
        };
      }

      // Falha na execução/verificação ou interrupção por mudança de estado da página.
      const summary = summarizeExecution(execution);
      const stateInterrupted = execution.find((item) => item.error?.includes('[CORREÇÃO DE ROTA]'));
      if (stateInterrupted) {
        console.log(`[AssistantResponse] 🔄 Ativando Correção de Rota dinâmica devido a: ${stateInterrupted.error}`);
      }

      if (attempt < maxAttempts) {
        if (deps.decisionGate) {
          const recoveryDecision = await deps.decisionGate.evaluate({
            gate: 'loop-recovery',
            state: sanitizeDecisionState({ currentStep: completedSteps + 1, attempt, maxAttempts, summary: summarizeExecution(execution) }),
            questions: {
              control: {
                type: 'choice',
                instructions: 'Choose a bounded recovery branch for the failed browser step.',
                options: {
                  retry: 'Retry the failed step once within the existing limits.',
                  observe_more: 'Observe the page before retrying.',
                  escalate_to_visual: 'Switch from DOM to visual inspection and coordinate grounding because DOM actions are failing or ambiguous.',
                  request_replan: 'Request a fresh plan for the current step.',
                  abort: 'Abort this interaction safely.',
                  defer: 'Use the legacy retry path.',
                },
              },
            },
            fallback: 'retry',
            allowedBranches: ['retry', 'observe_more', 'escalate_to_visual', 'request_replan', 'abort', 'defer'],
          });
          if (recoveryDecision.applied && recoveryDecision.effectiveBranch === 'abort') {
            defaultChecklistStore.clear(checklistSessionId);
            localModels?.unpinActiveTask?.();
            return { raw: result.response, reply: 'The decision model requested a safe abort after bounded recovery.', parsed, mode: 'parsed', execution: allExecution, success: false };
          }
          if (recoveryDecision.applied && recoveryDecision.effectiveBranch === 'escalate_to_visual') {
            console.log('[AssistantResponse] 👁️ Gate Laya determinou escalação para percepção visual (ShowUI)');
            forceVisualObservation = true;
            promptForAttempt = `${cleanedContinuationBase}\n\nO gate de decisão escalou para inspeção visual. Inspecione visualmente o screenshot da página e retorne um comando de clique com coordenadas físicas exatas [x, y] para destravar a interação.\n\nAssistant:`;
            attempt = 0;
            continue;
          }
          if (recoveryDecision.applied && recoveryDecision.effectiveBranch === 'request_replan') {
            promptForAttempt = `${cleanedContinuationBase}\n\nReplan the current step from fresh page evidence. Do not repeat an unconfirmed mutation.\n\nAssistant:`;
            attempt = 0;
            continue;
          }
        }
        deps.progress?.({ type: 'retry', reason: summary, attempt: attempt + 1 });
        const failedVerifications = execution
          .filter(item => item.verification?.outcome === 'failed')
          .map(item => `${item.command.type}: ${item.verification?.detail}`)
          .join(' | ');

        let enhancedSummary = failedVerifications
          ? `${summary}\nDetalhes específicos: ${failedVerifications}`
          : summary;

        if (stateInterrupted) {
          enhancedSummary = `${stateInterrupted.error}\nA execução dos comandos restantes desta etapa foi abortada preventivamente para que você reavalie a nova interface com os elementos atualizados e reprograme o plano.`;
        }

        // Localizar coordenadas da ação que falhou para ativar a Lupa Visual no retry
        lastAttemptCoordinates = null;
        for (const item of execution) {
          const cmd = item.command;
          if (cmd?.data && typeof (cmd.data as any).x === 'number' && typeof (cmd.data as any).y === 'number') {
            lastAttemptCoordinates = { x: (cmd.data as any).x, y: (cmd.data as any).y };
            break;
          } else if (cmd?.type === 'clickId' || (cmd?.data && typeof (cmd.data as any).id === 'number')) {
            const id = (cmd.data as any).id;
            const el = (deps.actionAgent as any)?.visualPerception?.getElementById?.(id);
            if (el?.center) {
              lastAttemptCoordinates = { x: el.center.x, y: el.center.y };
              break;
            }
          }
        }

        const isIdRelated = failedVerifications.includes('ID') || summary.includes('ID') || summary.includes('clickId') || summary.includes('Visual element') || Boolean(stateInterrupted);
        const useFallbackReferences = isIdRelated || attempt + 1 >= 2;
        const useVisualInspection = Boolean(lastAttemptCoordinates) || attempt + 1 >= 3;
        const refreshedPageContext = await buildPageContextBlock(useFallbackReferences, useVisualInspection);
        promptForAttempt = buildRetryPrompt(
          cleanedContinuationBase,
          attempt + 1,
          enhancedSummary,
          refreshedPageContext,
          Boolean(lastAttemptCoordinates),
          lastAttemptCoordinates,
        );
        continue;
      }

      // Retries esgotados. Se houver DecisionGate, consulta Laya para escolher a melhor rota
      if (deps.decisionGate) {
        const stepRecoveryDecision = await deps.decisionGate.evaluate({
          gate: 'loop-recovery',
          state: sanitizeDecisionState({
            currentStep: completedSteps + 1,
            attempt,
            maxAttempts,
            summary,
            planSteps,
          }),
          questions: {
            control: {
              type: 'choice',
              instructions: 'The step exhausted direct retries. Choose the control-flow branch for recovery.',
              options: {
                request_replan: 'Replan the current step and remaining actions from fresh page evidence.',
                escalate_to_visual: 'Switch to visual perception and coordinate grounding.',
                retry: 'Retry with targeted prompt adjustments.',
                observe_more: 'Capture another observation.',
                abort: 'Safely abort if the task cannot proceed.',
                defer: 'Continue with adaptive reconciliation.',
              },
            },
          },
          fallback: 'request_replan',
          allowedBranches: ['request_replan', 'escalate_to_visual', 'retry', 'observe_more', 'abort', 'defer'],
        });

        if (stepRecoveryDecision.applied && stepRecoveryDecision.effectiveBranch === 'abort') {
          defaultChecklistStore.clear(checklistSessionId);
          localModels?.unpinActiveTask?.();
          return {
            raw: result.response,
            reply: `${parsed.reply} (O árbitro de decisão Laya determinou o encerramento seguro após tentativas esgotadas. Motivo: ${summary})`,
            parsed: {
              ...parsed,
              currentStep: completedSteps,
              plan: activeSpec?.steps ?? parsed.plan,
            },
            mode: 'parsed',
            execution: allExecution,
            success: false,
          };
        }

        if (stepRecoveryDecision.applied && stepRecoveryDecision.effectiveBranch === 'escalate_to_visual') {
          console.log('[AssistantResponse] 👁️ Gate Laya determinou escalação para percepção visual (ShowUI)');
          forceVisualObservation = true;
          attempt = 0;
          const pageCtx = await buildPageContextBlock(true, true);
          promptForAttempt = `${cleanedContinuationBase}\n\n[ESCALAÇÃO VISUAL LAYA — PASSO ${completedSteps + 1}]\nInspecione visualmente o screenshot da página e retorne um comando com coordenadas físicas exatas [x, y] para destravar a interação.\n\nEstado da página:\n${pageCtx}\n\nAssistant:`;
          continue;
        }

        if (stepRecoveryDecision.applied && stepRecoveryDecision.effectiveBranch === 'request_replan' && round < maxRounds) {
          round += 1;
          attempt = 0;
          const pageCtx = await buildPageContextBlock(true);
          promptForAttempt = `${cleanedContinuationBase}\n\n[REPLANEJAMENTO FOCADO — Árbitro Laya solicitou reavaliação do passo ${completedSteps + 1}]\nA ação anterior encontrou um obstáculo (${summary}). Reavalie a página atual abaixo e emita uma ação ou decomponha a etapa em subtarefas para contornar o bloqueio:\n\n${pageCtx}\n\nAssistant:`;
          continue;
        }
      }

      const stepFailures = (stepFailureCounts.get(completedSteps + 1) ?? 0) + 1;
      stepFailureCounts.set(completedSteps + 1, stepFailures);

      if (isPlan && completedSteps < planSteps && round < maxRounds && stepFailures < 3) {
        round += 1;
        deps.progress?.({ type: 'retry', reason: `Passo ${completedSteps + 1} falhou: ${summary}`, attempt: 1 });
        const pageCtx = await buildPageContextBlock(true);
        const nextStepDesc = activeSpec?.steps?.[completedSteps]?.description ? ` (${activeSpec.steps[completedSteps].description})` : '';
        promptForAttempt = `${cleanedContinuationBase}

[CONTINUAÇÃO DO PLANO — passo ${completedSteps + 1} de ${planSteps}${nextStepDesc}]
Plano em execução: ${JSON.stringify(activeSpec?.steps ?? parsed.plan)}
O passo ${completedSteps + 1} encontrou um obstáculo: ${summary}
Reavalie a interface e decida uma ação alternativa para contornar o obstáculo ou seguir adiante.

Estado atual da página (elementos re-marcados para auxílio):
${pageCtx}
Responda com os comandos do próximo passo (currentStep=${completedSteps + 1}).

Assistant:`;
        attempt = 0;
        continue;
      }

      defaultChecklistStore.clear(checklistSessionId);
      localModels?.unpinActiveTask?.();
      return {
        raw: result.response,
        reply: `${parsed.reply} (A ação falhou mesmo após ${maxAttempts} tentativas. Motivo: ${summary})`,
        parsed: {
          ...parsed,
          currentStep: completedSteps,
          plan: activeSpec?.steps ?? parsed.plan,
        },
        mode: 'parsed',
        execution: allExecution,
        success: false,
      };
    }

    // EMPTY COMMANDS: o modelo não emitiu comandos.
    // Três casos: (a) plano concluído de verdade; aceitamos. (b) passo final
    // deliberadamente sem comandos; aceitamos e seguimos. (c) currentStep
    // omitido/atrasado com passos restantes — o modelo disse que agiria mas
    // não retornou comandos; re-prompt e aborta após EMPTY_COMMAND_LIMIT.
    if (isPlan && pendingWork) {
      const isLastStep = completedSteps + 1 === planSteps;
      const explicitNoOpAdvance = modelStep === completedSteps + 1;
      const currentSpecStep = activeSpec?.steps?.[completedSteps];
      const isVerificationStep = Boolean(
        currentSpecStep && (
          currentSpecStep.type === 'verify' ||
          currentSpecStep.type === 'observe' ||
          currentSpecStep.action === 'verify' ||
          currentSpecStep.action === 'observe' ||
          currentSpecStep.action === 'evaluate' ||
          /^(avaliar|verificar|observar|checar|inspecionar)\b/i.test(currentSpecStep.description)
        )
      );

      if (isLastStep || explicitNoOpAdvance || isVerificationStep) {
        // Se for o passo final e o modelo respondeu com uma promessa/placeholder (ex.: "Vou analisar...", "Aguarde..."),
        // re-promptamos para ele de fato entregar o texto completo do resumo/resposta com base na página.
        const trimmedReply = parsed.reply.trim();
        const isPlaceholder =
          /^(vou\s+(analisar|fazer|resumir|verificar|checar|acessar)|aguarde|deixe-me|irei\s+(analisar|fazer|resumir))\b/i.test(trimmedReply) &&
          trimmedReply.length < 150;

        if (isLastStep && !isVerificationStep && isPlaceholder && round < maxRounds) {
          round += 1;
          const pageCtx = await buildPageContextBlock();
          promptForAttempt = `${cleanedContinuationBase}

[CONTINUAÇÃO DO PLANO — passo final: entrega da resposta/resumo]
Plano em execução: ${JSON.stringify(activeSpec?.steps ?? parsed.plan)}
Você respondeu com uma mensagem de espera: "${parsed.reply}".
Agora que os passos anteriores foram concluídos, forneça o RESUMO/RESPOSTA COMPLETO E DETALHADO no campo "reply".

Estado atual da página:
${pageCtx}

Responda com JSON contendo o texto final no campo "reply" e "commands": [].

Assistant:`;
          attempt = 0;
          continue;
        }

        // Passo sem comandos: resumo final, avanço explícito ou passo intermediário de verificação/observação.
        completedSteps += 1;
        if (isVerificationStep) {
          console.log(`[AssistantResponse] 🔍 Passo de verificação/observação ${completedSteps} ("${currentSpecStep?.description}") validado com sucesso.`);
        }
        deps.progress?.({
          type: 'stepCompleted',
          step: completedSteps,
          total: planSteps,
          evidence: [{
            id: `tool-${attempt}-verify-${completedSteps}`,
            command: { type: 'inspectScreen', data: { query: currentSpecStep?.description ?? 'verificação' } } as any,
            status: 'success',
            attempt,
            startedAt: Date.now(),
            finishedAt: Date.now(),
            evidence: [{ kind: 'text', detail: parsed.reply }],
          }],
        });
        persistChecklist();
        emptyCommandCount = 0;
        repeatCount = 0;
        lastExecutedCommandSigs = null;
        if (completedSteps < planSteps && round < maxRounds) {
          round += 1;
          const pageCtx = await buildPageContextBlock();
          const nextStep = activeSpec?.steps?.[completedSteps];
          const nextStepDesc = nextStep?.description ? ` (${nextStep.description})` : '';
          const nextStepCriteria = nextStep?.successCriteria ? `\nCritério de sucesso esperado: ${nextStep.successCriteria}` : '';
          promptForAttempt = `${cleanedContinuationBase}

[CONTINUAÇÃO DO PLANO — passo ${completedSteps + 1} de ${planSteps}${nextStepDesc}]
Plano em execução: ${JSON.stringify(activeSpec?.steps ?? parsed.plan)}
Passos 1..${completedSteps} já foram processados e CONFIRMADOS com sucesso. Não os repita.${nextStepCriteria}

Estado atual da página (elementos re-marcados; IDs antigos não valem mais):
${pageCtx}
Responda com os comandos APENAS do passo ${completedSteps + 1} (currentStep=${completedSteps + 1}).

Assistant:`;
          attempt = 0;
          continue;
        }
        const allStepsCompleted = !isPlan || completedSteps >= planSteps;
        deps.progress?.({ type: 'complete', execution: [], success: allStepsCompleted, attempt });
        void deps.actionAgent?.setCursorLoading?.(false);
        void deps.actionAgent?.scheduleCursorDismissal?.(5000);
        defaultChecklistStore.clear(checklistSessionId);
        localModels?.unpinActiveTask?.();
        return {
          raw: result.response,
          reply: parsed.reply,
          parsed: {
            ...parsed,
            currentStep: completedSteps,
            plan: activeSpec?.steps ?? parsed.plan,
          },
          mode: 'parsed',
          execution: allExecution,
          success: allStepsCompleted,
        };
      }

      emptyCommandCount += 1;

      if (emptyCommandCount >= 2 && deps.decisionGate) {
        const emptyDecision = await deps.decisionGate.evaluate({
          gate: 'loop-recovery',
          state: sanitizeDecisionState({
            currentStep: completedSteps + 1,
            emptyCommandCount,
            planSteps,
            reply: parsed.reply?.slice(0, 300),
            reason: 'O modelo retornou resposta conversacional sem emitir comandos executáveis no array commands.',
          }),
          questions: {
            control: {
              type: 'choice',
              instructions: 'The model returned conversation without actions for a pending step. Choose the next control-flow branch.',
              options: {
                request_replan: 'Re-prompt with explicit instruction to return executable commands for the pending step.',
                retry: 'Retry requesting commands for the step.',
                observe_more: 'Capture a fresh observation.',
                escalate_to_visual: 'Switch to visual perception.',
                abort: 'Safely abort if the model cannot proceed.',
                defer: 'Continue prompting with explicit instructions.',
              },
            },
          },
          fallback: 'request_replan',
          allowedBranches: ['request_replan', 'retry', 'observe_more', 'escalate_to_visual', 'abort', 'defer'],
        });

        if (emptyDecision.applied && emptyDecision.effectiveBranch === 'abort') {
          console.log('[AssistantResponse] 🛑 Laya determinou encerramento seguro após comandos vazios repetidos.');
          deps.progress?.({ type: 'aborted', reason: 'no-commands', raw: result.response });
          void deps.actionAgent?.setCursorLoading?.(false);
          void deps.actionAgent?.scheduleCursorDismissal?.(5000);
          defaultChecklistStore.clear(checklistSessionId);
          localModels?.unpinActiveTask?.();
          return {
            raw: result.response,
            reply: `${parsed.reply} (O árbitro de decisão Laya determinou o encerramento seguro pois nenhum comando de ação foi emitido.)`,
            parsed: {
              ...parsed,
              currentStep: completedSteps,
              plan: activeSpec?.steps ?? parsed.plan,
            },
            mode: 'parsed',
            execution: allExecution,
            success: false,
          };
        }
      }

      if (emptyCommandCount > EMPTY_COMMAND_LIMIT) {
        console.log(
          `[AssistantResponse] Modelo não emitiu comandos para o passo ${completedSteps + 1}/${planSteps} após ${EMPTY_COMMAND_LIMIT} tentativas; abortando plano.`,
        );
        deps.progress?.({ type: 'aborted', reason: 'no-commands', raw: result.response });
        void deps.actionAgent?.setCursorLoading?.(false);
        void deps.actionAgent?.scheduleCursorDismissal?.(5000);
        defaultChecklistStore.clear(checklistSessionId);
        localModels?.unpinActiveTask?.();
        return {
          raw: result.response,
          reply: `${parsed.reply} (O modelo não retornou comandos para o passo ${completedSteps + 1}/${planSteps} após ${EMPTY_COMMAND_LIMIT} tentativas. Interrompi para não reportar uma ação que não executei.)`,
          parsed: {
            ...parsed,
            currentStep: completedSteps,
            plan: activeSpec?.steps ?? parsed.plan,
          },
          mode: 'parsed',
          execution: allExecution,
          success: false,
        };
      }

      if (round < maxRounds) {
        round += 1;
        deps.progress?.({ type: 'retry', reason: 'comandos vazios; aguardando comandos do passo', attempt: 1 });
        const pageCtx = await buildPageContextBlock();
        const nextStepDesc = activeSpec?.steps?.[completedSteps]?.description ? ` (${activeSpec.steps[completedSteps].description})` : '';
        const currentMetrics = lastScrollMetrics as ScrollMetrics | null;
        const canScrollDown = currentMetrics?.canScrollDown;
        const remainingPx = currentMetrics?.remainingBelowPx ?? 0;
        const isSuspectedOffscreenElement = Boolean(canScrollDown && (
          /não\s+(encontrei|achei|vejo|localizei|está\s+visível)/i.test(parsed.reply) ||
          /procur|busc|aba|botão|link|campo|elemento/i.test(parsed.reply) ||
          emptyCommandCount >= 1
        ));

        const scrollHint = isSuspectedOffscreenElement
          ? `\n[ORIENTAÇÃO DE EXPLORAÇÃO ESPACIAL / ROLAGEM]:\nA página possui mais conteúdo abaixo do viewport visível (restam aprox. ${remainingPx}px para rolar). Se você não localizou o elemento necessário para o passo ${completedSteps + 1}, NÃO tente parar ou concluir sem antes inspecionar o restante. Emita uma ação de rolagem {"type":"scroll","data":{"amount":500}} para descer a página e encontrar o elemento!\n`
          : '';

        promptForAttempt = `${cleanedContinuationBase}

[CONTINUAÇÃO DO PLANO — passo ${completedSteps + 1} de ${planSteps}${nextStepDesc}]
Plano em execução: ${JSON.stringify(activeSpec?.steps ?? parsed.plan)}
Passos 1..${completedSteps} já foram executados e CONFIRMADOS com sucesso. Não os repita.${scrollHint}

ATENÇÃO: Você não incluiu ações no array "commands": []. Para executar este passo na página, retorne o JSON com os comandos executáveis (ex: {"type":"clickId","data":{"id":N}} ou {"type":"replaceText","data":{"id":N,"text":"..."}}).

Estado atual da página (elementos re-marcados; IDs antigos não valem mais):
${pageCtx}
Se o passo ${completedSteps + 1} não requer comandos (ex.: um resumo final), confirme definindo currentStep=${completedSteps + 1} e coloque o texto completo no reply. Caso contrário, forneça os comandos no array "commands".

Assistant:`;
        attempt = 0;
        continue;
      }
    }

    // NOOP: sem comandos e sem plano pendente → resposta informativa legítima.
    const allStepsCompleted = !isPlan || completedSteps >= planSteps;
    deps.progress?.({ type: 'planReady', plan: parsed.commands, attempt });
    deps.progress?.({ type: 'complete', execution: [], success: allStepsCompleted, attempt });
    void deps.actionAgent?.setCursorLoading?.(false);
    void deps.actionAgent?.scheduleCursorDismissal?.(5000);
    defaultChecklistStore.clear(checklistSessionId);
    localModels?.unpinActiveTask?.();
    return {
      raw: result.response,
      reply: parsed.reply,
      parsed,
      mode: 'parsed',
      execution: [],
      success: allStepsCompleted,
    };
  }

  void deps.actionAgent?.setCursorLoading?.(false);
  void deps.actionAgent?.scheduleCursorDismissal?.(5000);
  defaultChecklistStore.clear(checklistSessionId);
  localModels?.unpinActiveTask?.();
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
  return `You are the Oyvyo automation assistant, a 100% visual browser agent operating via computer vision, virtual mouse, and virtual keyboard. Output strictly minified JSON (no code fences, no additional prose) and nothing else. Keep the reply natural and conversational in Brazilian Portuguese. The JSON must follow this schema:
{"reply":"<resposta curta em pt-br>","sceneDescription":"<descrição detalhada em pt-br do que você enxerga visualmente na tela>","targetElement":"<descrição em pt-br do elemento com o qual decidiu interagir e por quê>","plan":[{"id":"1","description":"<descrição>","action":"<ação>","status":"pending","successCriteria":"<critério>"}],"commands":[{"type":"navigate","data":{"url":"https://example.com"}},{"type":"click","data":{"x":450,"y":300}},{"type":"clickId","data":{"id":42}},{"type":"replaceText","data":{"text":"hello","x":450,"y":300,"submit":false}},{"type":"type","data":{"text":"hello","x":450,"y":300,"submit":false}},{"type":"scroll","data":{"amount":400}},{"type":"move","data":{"x":450,"y":300}},{"type":"keyPress","data":{"key":"Enter"}},{"type":"toggleMode","data":{"mode":"AI"}},{"type":"inspectScreen","data":{"query":"search button"}},{"type":"goBack"},{"type":"goForward"},{"type":"reload"},{"type":"checkCDP"}]}

CRITICAL VISUAL AGENT RULES:
1. VISUAL INSPECTION (MANDATORY): Always populate "sceneDescription" with what you actually see in the provided screenshot (current page/URL context, headers, visible modals, content areas).
2. TARGET ELEMENT JUSTIFICATION (MANDATORY): Always populate "targetElement" describing the exact visual element you chose to interact with (e.g., "Botão 'Início' no cabeçalho superior esquerdo", "Área de texto 'No que você está pensando?' no modal de post", etc.) and where it is located.
3. You are a visual browser agent navigating the page using screen coordinates (x, y) or visual control references with a virtual mouse and keyboard.
4. For clicks, prefer {"type":"clickId","data":{"id":N}} whenever the target element is listed in [CONTROLES VISUAIS IDENTIFICADOS NA TELA]. Alternatively, use {"type":"click","data":{"x":X,"y":Y}} using the exact coordinates from that list.
5. For typing or replacing text, use {"type":"replaceText","data":{"text":"...","x":X,"y":Y}} or {"type":"type","data":{"text":"...","x":X,"y":Y}} (or with {"id":N} or without coordinates if already focused).
6. Use "submit":true only when the user's requested action requires submitting; otherwise keep "submit":false or omit it. If submission is needed, you may also click the visual submit/action button or press Enter with {"type":"keyPress","data":{"key":"Enter"}}.
7. If you need fine visual grounding or coordinate discovery on an ambiguous screen region, use {"type":"inspectScreen","data":{"query":"<elemento procurado>"}}.
8. CONSCIÊNCIA DE ROLAGEM E BUSCA VISUAL (MANDATÓRIO): A tela visível (viewport) pode conter apenas parte da página. Consulte sempre o bloco [ESTADO DE NAVEGAÇÃO E ROLAGEM DA PÁGINA]. Se você precisa interagir com um elemento (ou ler uma informação) e ele NÃO está visível no print atual, mas o estado indica que há conteúdo abaixo ("Mais conteúdo disponível abaixo da dobra: SIM"), NUNCA aborte e NUNCA declare que o elemento não existe! Emita o comando de rolagem: {"type":"scroll","data":{"amount":500}} (ou {"type":"scroll","data":{"direction":"down","amount":500}}). Você receberá a tela atualizada com o novo viewport para prosseguir.
9. FORBIDDEN COMMANDS: Do not invent CSS selectors ("selector" does not exist). Always interact via coordinates (x, y) or visual IDs.

Only include commands that are strictly required, in the exact order they must be executed. Omit unknown fields. Use an empty array for commands when no action is needed. The "plan" field is mandatory and should contain the high-level steps.

GRANULARIDADE DETALHADA DO PLANO, VERIFICAÇÕES INTERMEDIÁRIAS E REPLANEJAMENTO (MANDATÓRIO):
- ATOMICIDADE NO PREENCHIMENTO DE FORMULÁRIOS (REGRA DE OURO):
  Para preencher campos de texto (busca, cidades, aeroportos, datas, nomes, emails):
  1. O comando de preenchimento DEVE ser atômico contendo o texto a ser digitado: use {"type":"replaceText","data":{"text":"...","id":N}} (ou {"type":"replaceText","data":{"text":"...","x":X,"y":Y}}). O comando replaceText/type ativa o foco, limpa o campo e digita o texto diretamente.
  2. NUNCA crie passos isolados de 'clicar para focar' sem emitir o texto na mesma rodada. Um clique isolado em um campo de texto não preenche o valor e causa falhas de validação.
  3. Para campos com autocomplete/dropdown de sugestões (Origem, Destino, Aeroportos, Cidades):
     - Passo 1: 'replaceText' — Digita o termo no campo para disparar as sugestões.
     - Passo 2: 'click' — Clica na opção correspondente do dropdown de autocomplete para fixar a seleção (MANDATÓRIO: se não clicar na opção da lista, o site descartará a cidade e acusará erro de origem/destino vazio!).
  4. Para campos de Data e Calendário (Ida, Volta, Check-in, Check-out em sites como Decolar, Booking, Gol, Latam, Google Flights):
     - Os campos de data NÃO aceitam digitação direta de texto; eles são botões seletores que abrem um calendário na tela.
     - Passo 1: 'click' no campo de 'Ida' ou 'Data' para abrir o calendário na tela.
     - Passo 2: 'click' no número do dia desejado dentro do calendário (ex: dia 23, dia 25) ou no botão 'Aplicar'/'Confirmar'.
     - NUNCA envie replaceText para botões de data de calendário.
- PASSOS INTERMEDIÁRIOS DE VERIFICAÇÃO/AVALIAÇÃO: Inclua passos intermediários de verificação (com "action":"verify" ou "observe", e "type":"verify") para avaliar o estado da tela antes de agir cegamente. Nesses passos, examine a tela recebida, descreva o que encontrou em "sceneDescription" e "reply". Se o passo for puramente de verificação visual sem nova ação física, use "commands": [] (ou "inspectScreen"). O sistema validará o critério e avançará para o próximo passo.
- LEITURA ESTRITA DE LABELS E CONTROLES (ZERO ALUCINAÇÃO):
  Examine com rigor os controles em [CONTROLES INTERATIVOS IDENTIFICADOS NA PÁGINA].
  NUNCA alucine que uma lista de números (ex: 1, 2, 3...) é um calendário se o campo correspondente for 'Passageiros', 'Quantidade' ou 'Itens'.
  Se precisar preencher datas, localize especificamente os campos com rótulo 'Data', 'Ida', 'Volta' ou 'Período'.
- PROGRESSÃO SEQUENCIAL OBRIGATÓRIA (NUNCA PULAR ETAPAS DE FORMULÁRIO):
  Se o seu plano possui etapas para preencher campos obrigatórios (ex: Origem, Destino, Busca, Nome, CEP), você NUNCA pode pular essas etapas para clicar prematuramente em botões de 'Buscar', 'Enviar' ou 'Finalizar'. Execute cada campo na ordem estrita do plano.
- TRATAMENTO DE ERROS DE VALIDAÇÃO:
  Se a tela exibir campos com borda vermelha ou mensagens como 'Por favor, insira uma origem' ou 'O campo é obrigatório', reconheça imediatamente que a submissão anterior falhou por campos não confirmados no autocomplete e emita comandos para clicar e fixar a opção correta.
- AVALIAÇÃO DE ESTADO PRÉ-EXISTENTE (NUNCA REFAÇA O QUE JÁ ESTÁ PRONTO):
  Antes de formular o plano ou emitir comandos, verifique na tela se existe algo que já satisfaça algum dos passos do objetivo. NÃO refaça coisas que já estão prontas!
  Exemplo: se a página já estiver na URL e tela final da busca/reserva, NUNCA crie passos para clicar em botões de navegação inicial. Inicie o plano diretamente a partir do primeiro campo de formulário pendente.
- EXECUÇÃO PASSO A PASSO: Para planos multi-passos, defina "mode":"execute_plan", "currentStep":1, e coloque em "commands" APENAS os comandos do passo atual (passo 1). A cada passo executado, você receberá a tela atualizada para comandar o próximo passo.

Example 1 (Single Action - Navigate)
User: abrir github.com
Assistant: {"reply":"Abrindo o GitHub pra você","sceneDescription":"Navegador aberto na tela inicial ou página vazia","targetElement":"Barra de navegação para digitar URL","plan":[{"id":"1","description":"Navegar para GitHub","action":"navigate","type":"action","status":"pending","successCriteria":"URL contém github.com"}],"commands":[{"type":"navigate","data":{"url":"https://github.com"}}]}

Example 2 (Single Action - Click)
User: clique no segundo resultado da busca
Assistant: {"reply":"Clicando no segundo resultado","sceneDescription":"Página de resultados do Google com lista de links visíveis","targetElement":"Título em azul do segundo link da lista de resultados","plan":[{"id":"1","description":"Clicar no segundo resultado","action":"click","type":"action","status":"pending","successCriteria":"Página do resultado aberta"}],"commands":[{"type":"click","data":{"x":420,"y":280}}]}

Example 3 (Plano Atômico Detalhado com Verificação Intermediária)
User: busque pelo projeto hermes, entre no link dele e depois na aba de variáveis
Assistant: {"reply":"Vou estruturar o plano detalhado para buscar o projeto Hermes, avaliar os resultados, acessar o projeto e abrir a aba de variáveis.","sceneDescription":"Painel de projetos aberto com tabela e campo de pesquisa visíveis","targetElement":"Campo de pesquisa de projetos no topo","mode":"execute_plan","currentStep":1,"plan":[{"id":"1","description":"Preencher campo de busca com 'hermes' e submeter","action":"replaceText","type":"action","status":"pending","successCriteria":"Texto 'hermes' preenchido e pesquisa disparada"},{"id":"2","description":"Avaliar resultado da busca e localizar o link do projeto Hermes","action":"verify","type":"verify","status":"pending","successCriteria":"Link do projeto Hermes identificado na lista"},{"id":"3","description":"Clicar no link do projeto Hermes","action":"click","type":"action","status":"pending","successCriteria":"Página do projeto Hermes carregada"},{"id":"4","description":"Avaliar tela do projeto e localizar a aba 'Variáveis'","action":"verify","type":"verify","status":"pending","successCriteria":"Aba 'Variáveis' identificada na interface"},{"id":"5","description":"Clicar na aba 'Variáveis'","action":"click","type":"action","status":"pending","successCriteria":"Aba de variáveis ativa e carregada"}],"commands":[{"type":"replaceText","data":{"text":"hermes","x":667,"y":402,"submit":true}}]}

Example 4 (No Action / Informational)
User: diga olá e aguarde instruções
Assistant: {"reply":"Olá! Fico de prontidão por aqui.","sceneDescription":"Página carregada e estável aguardando comandos","targetElement":"Nenhum elemento (nenhuma ação requerida)","plan":[],"commands":[]}

Example 5 (Rolagem para localizar elemento fora do viewport inicial)
User: clique no botão de configurações no rodapé da página
Assistant: {"reply":"O botão de configurações não está visível no topo da tela; vou rolar a página para baixo para localizá-lo.","sceneDescription":"Página com cabeçalho e artigos visíveis no topo; rodapé fora do viewport atual","targetElement":"Nenhum elemento no viewport atual; acionando rolagem","mode":"execute_plan","currentStep":1,"plan":[{"id":"1","description":"Rolar a página para baixo para localizar o botão de configurações","action":"scroll","type":"action","status":"pending","successCriteria":"Página rolada para baixo"},{"id":"2","description":"Avaliar tela rolada e localizar o botão de configurações","action":"verify","type":"verify","status":"pending","successCriteria":"Botão de configurações visível na tela"},{"id":"3","description":"Clicar no botão de configurações","action":"click","type":"action","status":"pending","successCriteria":"Configurações abertas"}],"commands":[{"type":"scroll","data":{"direction":"down","amount":500}}]}

Example 6 (Formulário com Múltiplos Campos, Autocomplete e Seleção Causal)
User: preencha o formulário de entrega com Cidade Rio de Janeiro e Bairro Copacabana
Assistant: {"reply":"Vou preencher os campos de Cidade e Bairro sequencialmente confirmando as opções.","sceneDescription":"Formulário de entrega com campos de Cidade e Bairro visíveis e vazios","targetElement":"Campo de entrada de Cidade","mode":"execute_plan","currentStep":1,"plan":[{"id":"1","description":"Preencher campo de Cidade com 'Rio de Janeiro'","action":"replaceText","type":"action","status":"pending","successCriteria":"'Rio de Janeiro' preenchido no campo de Cidade"},{"id":"2","description":"Clicar na opção 'Rio de Janeiro, RJ' no autocomplete","action":"click","type":"action","status":"pending","successCriteria":"Cidade confirmada"},{"id":"3","description":"Preencher campo de Bairro com 'Copacabana'","action":"replaceText","type":"action","status":"pending","successCriteria":"'Copacabana' preenchido no campo de Bairro"},{"id":"4","description":"Clicar no botão 'Confirmar Entrega'","action":"click","type":"action","status":"pending","successCriteria":"Formulário submetido"}],"commands":[{"type":"replaceText","data":{"text":"Rio de Janeiro","x":215,"y":340}}]}

Example 7 (Estado Parcialmente Pronto - Não Refazer o que já está Satisfeito)
User: pesquise por fones bluetooth na categoria eletrônicos
Assistant: {"reply":"A categoria 'Eletrônicos' já está selecionada na página. Vou preencher diretamente o campo de busca com 'fones bluetooth'.","sceneDescription":"Loja com categoria Eletrônicos já ativa. Campo de pesquisa vazio no topo.","targetElement":"Campo de busca no topo da página","mode":"execute_plan","currentStep":1,"plan":[{"id":"1","description":"Preencher campo de busca com 'fones bluetooth' e submeter","action":"replaceText","type":"action","status":"pending","successCriteria":"Resultados de fones carregados"}],"commands":[{"type":"replaceText","data":{"text":"fones bluetooth","x":520,"y":110,"submit":true}}]}`;
}
