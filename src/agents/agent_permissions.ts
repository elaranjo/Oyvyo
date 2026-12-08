import { browserToolPolicy } from '../tools/browser_task_contracts';
import type { ActionCommand } from './action_agent';

export type CommandRisk = 'read' | 'reversible' | 'mutating' | 'sensitive';
export type PermissionDecision = 'deny' | 'allow' | 'ask';
export type AgentTransferPurpose = 'navigation' | 'link' | 'form_input' | 'form_submission' | 'clipboard_paste' | 'clipboard_copy' | 'clipboard_cut' | 'file_export' | 'native_share';

export interface ElementContextInfo {
  tagName?: string;
  inputType?: string;
  role?: string;
  name?: string;
  placeholder?: string;
  ariaLabel?: string;
  text?: string;
  semanticHint?: string;
}

export interface PermissionContext {
  destinationOrigin?: string;
  transferPurpose?: AgentTransferPurpose;
  targetElement?: ElementContextInfo;
  currentUrl?: string;
  /** Browser tab that owns the action requiring approval. */
  tabId?: string;
}

export interface PermissionRule {
  commandType?: ActionCommand['type'];
  host?: string;
  decision: Exclude<PermissionDecision, 'ask'>;
  reason: string;
}

export interface PermissionRequest {
  destinationOrigin?: string;
  transferPurpose?: AgentTransferPurpose;
  id: string;
  command: ActionCommand;
  risk: CommandRisk;
  description: string;
  createdAt: number;
  expiresAt: number;
  taskId?: string;
  pageGeneration?: number;
  actionId?: string;
  currentUrl?: string;
  tabId?: string;
  target?: ElementContextInfo;
}

export interface ReviewField { label: string; value?: string }
export interface PermissionApprovalMetadata {
  reviewId?:string;
  reviewDestination?:string;
  /** Display-safe observation. Protected fields have no value. */
  reviewFields?: ReviewField[];
  risk?: CommandRisk;
  taskId?: string;
  pageGeneration?: number;
  actionId?: string;
  /** Local cancellation signal; deliberately excluded from the renderer request payload. */
  signal?: AbortSignal;
}

export interface PermissionManagerOptions {
  timeoutMs?: number;
  onRequest?: (request: PermissionRequest) => void;
}

const SENSITIVE_KEYWORDS = [
  'senha', 'password', 'pass', 'pwd',
  'cartao', 'cartão', 'credit card', 'creditcard', 'credit_card', 'cardnumber', 'card_number', 'cc', 'cvv', 'cvc',
  'cpf', 'ssn', 'segredo', 'secret', 'token',
  'username', 'user name', 'user id', 'login', 'usuario',
  'email', 'phone', 'telephone', 'telefone', 'celular',
  'address', 'street address', 'home address', 'passport', 'passaporte', 'date of birth', 'birth date', 'dob',
  'national id', 'identity number', 'document number', 'rg', 'cnh', 'pis', 'pasep', 'nit',
  'medical record', 'health insurance', 'medical', 'patient', 'diagnosis', 'diagnostico', 'prontuario', 'saude', 'doenca', 'allergy', 'alergia',
  'postal code', 'postcode', 'zip code', 'zipcode', 'cep',
  'checkout', 'pix'
];

function containsAnyKeyword(text: string, keywords: string[]): boolean {
  // Split identifiers too (creditCard, current_password). Never match short
  // secrets such as 'pass' or 'cc' inside ordinary navigation labels.
  const normalize = (value: string) => value
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const normalized = ` ${normalize(text)} `;
  return keywords.some((kw) => normalized.includes(` ${normalize(kw)} `));
}

export function isExplicitlySensitiveElement(element?: ElementContextInfo): boolean {
  if (!element) return false;
  if (element.inputType === 'password') return true;

  const isNavigationTarget = isSearchOrNavigationElement(element);

  const combined = [
    element.name ?? '',
    element.placeholder ?? '',
    element.semanticHint ?? '',
    ...(isNavigationTarget ? [] : [element.ariaLabel ?? '', element.text ?? ''])
  ].join(' ');

  return containsAnyKeyword(combined, SENSITIVE_KEYWORDS);
}

export function isSearchOrNavigationElement(element?: ElementContextInfo): boolean {
  if (!element) return false;
  if (element.inputType === 'search') return true;

  const tag = (element.tagName ?? '').toLowerCase();
  const role = (element.role ?? '').toLowerCase();

  return tag === 'a' || ['searchbox', 'link', 'tab', 'menuitem'].includes(role);
}

export function classifyCommand(command: ActionCommand, context?: PermissionContext): CommandRisk {
  const explicitlySensitive = 'data' in command && Boolean((command.data as { sensitive?: boolean } | undefined)?.sensitive);
  if (explicitlySensitive) return 'sensitive';

  // These purposes cross an explicit OS/file boundary even when the underlying
  // keystroke or target would normally be treated as reversible. Form
  // submission stays contextual so a requested search is not mislabeled.
  if (context?.transferPurpose && [
    'clipboard_paste', 'clipboard_copy', 'clipboard_cut', 'file_export', 'native_share'
  ].includes(context.transferPurpose)) return 'sensitive';

  if (context?.targetElement && isExplicitlySensitiveElement(context.targetElement)) {
    return 'sensitive';
  }

  switch (command.type) {
    case 'nativeTool': return browserToolPolicy(command.data).risk;
    case 'checkCDP':
    case 'inspectScreen':
    case 'hover':
    case 'move':
    case 'scroll':
      return 'read';
    case 'goBack':
    case 'goForward':
      return 'reversible';
    case 'navigate':
    case 'reload':
      return 'reversible';
    case 'toggleMode':
      return 'sensitive';
    case 'click':
    case 'clickId': {
      if (context?.targetElement && isExplicitlySensitiveElement(context.targetElement)) {
        return 'sensitive';
      }
      const target = context?.targetElement;
      return target?.role === 'button' || target?.tagName?.toLowerCase() === 'button' ? 'mutating' : 'reversible';
    }
    case 'keyPress': {
      const key = (command.data as { key?: string })?.key;
      // Teclas comuns de navegação/confirmação inofensivas
      if (key && ['Enter', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape'].includes(key)) {
        return 'reversible';
      }
      return 'mutating';
    }
    case 'selectOption': {
      if (context?.targetElement && !isExplicitlySensitiveElement(context.targetElement)) {
        return 'reversible';
      }
      return 'mutating';
    }
    case 'replaceText':
    case 'type': {
      if (context?.targetElement) {
        if (isExplicitlySensitiveElement(context.targetElement)) {
          return 'sensitive';
        }
        if (isSearchOrNavigationElement(context.targetElement)) {
          return 'reversible';
        }
        // Elementos de entrada comuns e editáveis que não são sensíveis
        if (context.targetElement.inputType === 'text' || context.targetElement.tagName?.toLowerCase() === 'textarea') {
          return 'reversible';
        }
      }
      return 'mutating';
    }
    case 'macroAction': {
      const risks = command.data.actions.map((act) => classifyCommand(act, context));
      if (risks.includes('sensitive')) return 'sensitive';
      if (risks.includes('mutating')) return 'mutating';
      if (risks.includes('reversible')) return 'reversible';
      return 'read';
    }
    default:
      return 'mutating';
  }
}

function commandHost(command: ActionCommand): string | undefined {
  return command.type === 'navigate' ? new URL(command.data.url).host : undefined;
}

export function evaluatePermission(
  command: ActionCommand,
  rules: PermissionRule[] = [],
  context?: PermissionContext
): { decision: PermissionDecision; risk: CommandRisk; reason: string } {
  const risk = classifyCommand(command, context);
  const host = commandHost(command);
  const matches = rules.filter((rule) => (!rule.commandType || rule.commandType === command.type) && (!rule.host || rule.host === host));
  const deny = matches.find((rule) => rule.decision === 'deny');
  if (deny) return { decision: 'deny', risk, reason: deny.reason };
  const allow = matches.find((rule) => rule.decision === 'allow');
  if (allow) return { decision: 'allow', risk, reason: allow.reason };

  if (risk === 'read' || risk === 'reversible') {
    return { decision: 'allow', risk, reason: 'Ação benigna ou sem efeito externo sensível.' };
  }

  // Se o contexto indica busca ou elemento de navegação, permita
  if (risk !== 'sensitive' && context?.targetElement && isSearchOrNavigationElement(context.targetElement) && !isExplicitlySensitiveElement(context.targetElement)) {
    return { decision: 'allow', risk, reason: 'Ação contextual inofensiva em elemento de busca ou navegação.' };
  }

  return { decision: 'ask', risk, reason: 'Confirmação explícita necessária para ação mutável ou sensível.' };
}

export type ConsentOutcome = 'approved' | 'declined' | 'expired' | 'unavailable' | 'invalidated' | 'cancelled';

export interface ConsentResult {
  approved: boolean;
  outcome: ConsentOutcome;
  reason?: string;
}

export type ConsentSettlement = ConsentResult & { requestId: string };

const consentReason: Record<Exclude<ConsentOutcome, 'approved'>, string> = {
  declined: 'Ação recusada pelo usuário.',
  expired: 'A autorização expirou.',
  unavailable: 'Não foi possível apresentar o pedido de autorização.',
  invalidated: 'O contexto da autorização mudou.',
  cancelled: 'A solicitação foi encerrada.',
};

function consentResult(outcome: ConsentOutcome, detail?: string): ConsentResult {
  if (outcome === 'approved') return { approved: true, outcome };
  return { approved: false, outcome, reason: detail?.trim().slice(0, 256) || consentReason[outcome] };
}

interface PendingConsent {
  awaitingPresentation?: boolean;
  resolve: (result: ConsentResult) => void;
  timer: ReturnType<typeof setTimeout>;
  request: PermissionRequest;
  signal?: AbortSignal;
  abort?: () => void;
}

export class PermissionManager {
  private readonly pending = new Map<string, PendingConsent>();
  private readonly timeoutMs: number;
  private onRequest?: (request: PermissionRequest) => void;
  private onSettled?: (id: string, result: ConsentResult) => void;

  public constructor(options: PermissionManagerOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.onRequest = options.onRequest;
  }

  public setRequestHandler(handler: (request: PermissionRequest) => void): void {
    this.onRequest = handler;
  }

  public setSettledHandler(handler: (id: string, result: ConsentResult) => void): void {
    this.onSettled = handler;
  }

  public async request(command: ActionCommand, context?: PermissionContext, metadata: PermissionApprovalMetadata = {}): Promise<boolean> {
    return (await this.requestDecision(command, context, metadata)).approved;
  }

  public requestDecision(command: ActionCommand, context?: PermissionContext, metadata: PermissionApprovalMetadata = {}): Promise<ConsentResult> {
    const abortOutcome = () => metadata.signal?.reason === 'invalidated' ? 'invalidated' : 'cancelled';
    if (metadata.signal?.aborted) return Promise.resolve(consentResult(abortOutcome()));
    const id = metadata.reviewId ?? `permission-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const risk = metadata.risk ?? classifyCommand(command, context);
    const request: PermissionRequest = {
      id,
      command,
      risk,
      description: `${command.type}: ${context?.targetElement?.text || context?.targetElement?.ariaLabel || context?.targetElement?.name || 'ação que requer confirmação'}`,
      createdAt: Date.now(),
      expiresAt: Date.now() + this.timeoutMs,
      taskId: metadata.taskId,
      pageGeneration: metadata.pageGeneration,
      actionId: metadata.actionId,
      currentUrl: context?.currentUrl,
      destinationOrigin: context?.destinationOrigin,
      transferPurpose: context?.transferPurpose,
      tabId: context?.tabId,
      target: context?.targetElement,
    };
    if (!this.onRequest) return Promise.resolve(consentResult('unavailable'));
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.expire(id), this.timeoutMs);
      const pending: PendingConsent = {
        resolve, timer, request, signal: metadata.signal,
      };
      if (metadata.signal) {
        pending.abort = () => this.settle(id, abortOutcome());
        metadata.signal.addEventListener('abort', pending.abort, { once: true });
      }
      this.pending.set(id, pending);
      try {
        this.onRequest?.(request);
      } catch {
        this.settle(id, 'unavailable');
      }
    });
  }

  public awaitPresentation(id: string): void {
    const pending = this.pending.get(id);
    if (pending) pending.awaitingPresentation = true;
  }

  public acknowledgePresentation(id: string): boolean {
    const pending = this.pending.get(id);
    if (!pending || Date.now() >= pending.request.expiresAt) return false;
    pending.awaitingPresentation = false;
    return true;
  }

  private expire(id: string): void {
    this.settle(id, this.pending.get(id)?.awaitingPresentation ? 'unavailable' : 'expired');
  }

  public resolve(id: string, approved: boolean, reason?: string): boolean {
    const pending = this.pending.get(id);
    if (!pending) return false;
    if (Date.now() >= pending.request.expiresAt) {
      this.expire(id);
      return false;
    }
    if (pending.awaitingPresentation) return false;
    return this.settle(id, approved ? 'approved' : 'declined', reason);
  }

  public settle(id: string, outcome: ConsentOutcome, reason?: string): boolean {
    const pending = this.pending.get(id);
    if (!pending) return false;
    clearTimeout(pending.timer);
    if (pending.signal && pending.abort) pending.signal.removeEventListener('abort', pending.abort);
    this.pending.delete(id);
    const result = consentResult(outcome, reason);
    pending.resolve(result);
    this.onSettled?.(id, result);
    return true;
  }

  public cancelAll(): void {
    this.cancelMatching(() => true);
  }

  public cancelForTabs(tabIds: Iterable<string>): void {
    const owners = new Set(tabIds);
    this.cancelMatching((request) => Boolean(request.tabId && owners.has(request.tabId)));
  }

  private cancelMatching(matches: (request: PermissionRequest) => boolean): void {
    for (const [id, pending] of this.pending) {
      if (!matches(pending.request)) continue;
      this.settle(id, 'cancelled');
    }
  }
}

export const sharedPermissionManager = new PermissionManager();
