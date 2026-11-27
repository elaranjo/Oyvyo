import { agentFailureMessage, safeAgentFailure } from '../security/agent_failure';
import type { PageStateDivergence } from '../core/browser_manager';
/** Browser I/O only. Operational checks do not establish task completion; Rust owns task state. */
import type { ActionCommand } from './action_agent';
import type { AssistantExecutionDeps, CommandVerificationResult, CommandExecutionSummary } from './task_contracts';

function executionCancelled(deps: AssistantExecutionDeps): boolean {
  return Boolean(deps.signal?.aborted || deps.isCancelled?.());
}

function commandTelemetry(command: ActionCommand): { commandType: string; targetId?: number } {
  const data = command.data as Record<string, unknown> | undefined;
  return {
    commandType: command.type,
    ...(typeof data?.id === 'number' ? { targetId: data.id } : {}),
  };
}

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
      await deps.browserManager.waitForStability({ signal: deps.signal });
      return;
    } catch {
      if (deps.signal?.aborted || executionCancelled(deps)) return;
      // Fallback para checagem de document.readyState
    }
  }

  const start = Date.now();
  const relaxedThreshold = timeoutMs / 2;

  while (Date.now() - start < timeoutMs) {
    if (deps.signal?.aborted || executionCancelled(deps)) return;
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
        error: agentFailureMessage(error),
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
        error: agentFailureMessage(error),
      });
    }

    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  deps.log({ event: 'navigation-wait-timeout', timeoutMs });
  return null;
}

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
            detail: 'A página atual não corresponde ao destino autorizado.',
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
          detail: 'O texto solicitado não foi confirmado no campo de entrada. Confira o estado atual e as opções de autocomplete disponíveis.',
        };
      }
    } else if (command.type === 'click' || command.type === 'clickId') {
      const normalizedPrevious = previousUrl ? normalizeUrlForCompare(previousUrl) : null;
      const normalizedCurrent = currentUrl ? normalizeUrlForCompare(currentUrl) : null;

      if (normalizedPrevious && normalizedCurrent && normalizedPrevious !== normalizedCurrent) {
        verification = {
          outcome: 'passed',
          detail: 'Clique resultou em navegação para uma nova página.',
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
        detail: 'Seleção enviada ao controle.',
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
            detail: 'Enter pressionado e navegação para nova página confirmada.',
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
          detail: 'Tecla enviada ao navegador.',
        };
      }
    } else if (command.type === 'inspectScreen') {
      verification = {
        outcome: 'passed',
        detail: 'Inspeção visual executada.',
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

    return {
      result: verification,
      currentUrl: typeof currentUrl === 'string' ? currentUrl : previousUrl ?? undefined,
    };
  } catch (error) {
    deps.log({
      event: 'verification-error',
      ...commandTelemetry(command),
      error: agentFailureMessage(error),
    });
    return null;
  }
}

export async function executeCommands(
  commands: ActionCommand[],
  deps: AssistantExecutionDeps,
  attempt: number,
): Promise<CommandExecutionSummary[]> {
  if (!deps.actionAgent || executionCancelled(deps)) {
    return [];
  }

  const summaries: CommandExecutionSummary[] = [];
  let lastKnownUrl: string | null = null;
  const { progress } = deps;
  const total = commands.length;

  if (total > 1 && commands.every((command) => command.type === 'checkCDP') && deps.actionAgent.executeParallel) {
    if (executionCancelled(deps)) return [];
    const startedAt = Date.now();
    for (let index = 0; index < commands.length; index += 1) {
      progress?.({ type: 'commandStart', index, total, command: commands[index], attempt });
    }
    try {
      if (executionCancelled(deps)) return [];
      await deps.actionAgent.executeParallel(commands);
      if (executionCancelled(deps)) return [];
      const finishedAt = Date.now();
      return commands.map((command, index) => {
        const summary: CommandExecutionSummary = { command, result: 'success', attempt, startedAt, finishedAt };
        progress?.({ type: 'commandEnd', index, total, summary, attempt });
        return summary;
      });
    } catch (error) {
      const message = agentFailureMessage(error);
      return commands.map((command, index) => {
        const summary: CommandExecutionSummary = { command, result: 'error', error: message, attempt, startedAt, finishedAt: Date.now() };
        progress?.({ type: 'commandEnd', index, total, summary, attempt });
        return summary;
      });
    }
  }

  if (executionCancelled(deps)) return [];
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
        error: agentFailureMessage(error),
      });
    }
  }

  if (executionCancelled(deps)) return [];
  if (deps.browserManager?.startPageStateWatcher) {
    await deps.browserManager.startPageStateWatcher().catch(() => false);
    await deps.browserManager.resetPageStateDivergence?.().catch(() => {});
  }

  try {
    for (let index = 0; index < commands.length; index += 1) {
      if (executionCancelled(deps)) break;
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
        if (executionCancelled(deps)) break;
        const divergence: PageStateDivergence = await deps.browserManager.checkPageStateDivergence().catch(() => ({ diverged: false }));
        if (executionCancelled(deps)) break;
        if (divergence.diverged) {
          deps.log({
            event: 'page-state-diverged',
            reason: 'page_state_changed',
            ...commandTelemetry(command),
            index,
          });
          console.warn('[AgentResponse] Page state changed before dispatch.', { index, total });
          summary.result = 'error';
          summary.error = agentFailureMessage(new Error('stale page state'), 'pt');
          summary.finishedAt = Date.now();
          summary.toolResult = {
            id: `tool-${attempt}-${index + 1}-${summary.startedAt}`,
            command,
            status: 'failed',
            attempt,
            startedAt: summary.startedAt ?? Date.now(),
            finishedAt: summary.finishedAt,
            error: summary.error,
            evidence: [{ kind: 'dom', detail: 'Mudança inesperada no estado da página.' }],
          };
          summaries.push(summary);
          progress?.({ type: 'commandEnd', index, total, summary, attempt });
          await deps.browserManager.resetPageStateDivergence?.().catch(() => {});
          break;
        }
      }

      if (executionCancelled(deps)) break;
      if (command.type === 'navigate' && deps.browserManager?.setExpectedNavigation) {
        deps.browserManager.setExpectedNavigation((command.data as any)?.url);
      }

      await waitForDomReady(deps);
      if (executionCancelled(deps)) break;
      progress?.({ type: 'commandStart', index, total, command, attempt });
      const isClick = command.type === 'click' || command.type === 'clickId';
    const isTextSubmit =
      (command.type === 'replaceText' || command.type === 'type') &&
      Boolean((command.data as { submit?: boolean }).submit);

    let preSnapshot: DomSnapshot | null = null;
    if (deps.browserManager && (isClick || isTextSubmit)) {
      if (executionCancelled(deps)) break;
      try {
        preSnapshot = await deps.browserManager.evaluate<DomSnapshot>(DOM_SNAPSHOT_EXPRESSION) ?? null;
      } catch {
        // Ignora falha na captura de snapshot pré-ação
      }
    }
    if (executionCancelled(deps)) break;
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
        if (executionCancelled(deps)) break;
        if (!authorization.allowed) {
          summary.result = 'denied';
          summary.error = agentFailureMessage(new Error('permission denied'), 'pt');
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
      if (executionCancelled(deps)) break;
      const executionTargetId = command.data && 'id' in command.data ? command.data.id : undefined;
      if (command.type === 'clickId' && typeof executionTargetId === 'number' &&
          deps.actionAgent.visualPerception?.revealObservedLink &&
          !await deps.actionAgent.visualPerception.revealObservedLink(executionTargetId, command.targetObservation)) {
        throw new Error('O link escolhido mudou ou está coberto. É necessária uma nova observação.');
      }
      if (executionCancelled(deps)) break;
      if (typeof executionTargetId === 'number' && deps.actionAgent.visualPerception?.isElementCurrent) {
        if (!await deps.actionAgent.visualPerception.isElementCurrent(executionTargetId, command.type === 'type' || command.type === 'replaceText' ? 'text' : command.type === 'selectOption' ? 'select' : 'click', command.targetObservation)) {
          throw new Error('O alvo mudou durante o planejamento ou autorização. É necessária uma nova observação.');
        }
      }
      await deps.actionAgent.execute(command);
      if (executionCancelled(deps)) break;
      deps.log({ event: 'command-executed', ...commandTelemetry(command) });

      if (isClick) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        if (executionCancelled(deps)) break;
      }

      const isTextSubmit =
        (command.type === 'replaceText' || command.type === 'type') &&
        Boolean((command.data as { submit?: boolean }).submit);
      if (command.type === 'navigate' || isTextSubmit || isClick) {
        // Submit ou navegação pode alterar o estado e só depois trocar a URL.
        const defaultTimeout = command.type === 'navigate' ? 3000 : (isClick ? 1500 : 1000);
        const waitTimeout = deps.navigationTimeoutMs ?? defaultTimeout;
        const navigatedUrl = await waitForLocationChange(deps, lastKnownUrl, waitTimeout);
        if (executionCancelled(deps)) break;
        if (navigatedUrl) {
          lastKnownUrl = navigatedUrl;
          await deps.browserManager?.resetPageStateDivergence?.().catch(() => {});
        }
      }

      await waitForDomReady(deps);
      if (executionCancelled(deps)) break;
      // A URL anterior precisa ser preservada: waitForLocationChange atualiza
      // lastKnownUrl quando a navegação ocorre. Comparar contra o valor já
      // atualizado fazia submits válidos parecerem sem efeito.
      const verification = await verifyCommand(command, deps, previousUrlForVerification, preSnapshot);
      if (executionCancelled(deps)) break;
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
      const message = agentFailureMessage(error);
      summary.result = 'error';
      summary.error = message;
      deps.log({
        event: 'command-error',
        ...commandTelemetry(command),
        errorName: safeAgentFailure(error).name,
      });
      console.error('[AgentResponse] Failed to execute command', commandTelemetry(command), safeAgentFailure(error).name);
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
    if (!executionCancelled(deps) && deps.browserManager?.stopPageStateWatcher) {
      await deps.browserManager.stopPageStateWatcher().catch(() => {});
    }
  }

  return summaries;
}
