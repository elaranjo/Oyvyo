import type { ActionCommand } from './action_agent';

export type CommandRisk = 'read' | 'reversible' | 'mutating' | 'sensitive';
export type PermissionDecision = 'deny' | 'allow' | 'ask';

export interface PermissionRule {
  commandType?: ActionCommand['type'];
  host?: string;
  decision: Exclude<PermissionDecision, 'ask'>;
  reason: string;
}

export interface PermissionRequest {
  id: string;
  command: ActionCommand;
  risk: CommandRisk;
  description: string;
  createdAt: number;
}

export interface PermissionManagerOptions {
  timeoutMs?: number;
  onRequest?: (request: PermissionRequest) => void;
}

export function classifyCommand(command: ActionCommand): CommandRisk {
  const explicitlySensitive = 'data' in command && Boolean((command.data as { sensitive?: boolean } | undefined)?.sensitive);
  switch (command.type) {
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
    case 'toggleMode':
      return 'mutating';
    case 'click':
    case 'clickId':
      return explicitlySensitive ? 'sensitive' : 'reversible';
    case 'keyPress':
    case 'replaceText':
    case 'type':
    case 'selectOption':
      return command.type === 'keyPress' || command.type === 'type' || command.type === 'replaceText' || command.type === 'selectOption'
        ? 'mutating'
        : 'sensitive';
  }
}

function commandHost(command: ActionCommand): string | undefined {
  return command.type === 'navigate' ? new URL(command.data.url).host : undefined;
}

export function evaluatePermission(command: ActionCommand, rules: PermissionRule[] = []): { decision: PermissionDecision; risk: CommandRisk; reason: string } {
  const risk = classifyCommand(command);
  const host = commandHost(command);
  const matches = rules.filter((rule) => (!rule.commandType || rule.commandType === command.type) && (!rule.host || rule.host === host));
  const deny = matches.find((rule) => rule.decision === 'deny');
  if (deny) return { decision: 'deny', risk, reason: deny.reason };
  const allow = matches.find((rule) => rule.decision === 'allow');
  if (allow) return { decision: 'allow', risk, reason: allow.reason };
  if (risk === 'read' || risk === 'reversible') return { decision: 'allow', risk, reason: 'Ação sem efeito externo sensível.' };
  return { decision: 'ask', risk, reason: 'Confirmação explícita necessária para ação mutável.' };
}

export class PermissionManager {
  private readonly pending = new Map<string, { resolve: (approved: boolean) => void; timer: ReturnType<typeof setTimeout> }>();
  private readonly timeoutMs: number;
  private onRequest?: (request: PermissionRequest) => void;

  public constructor(options: PermissionManagerOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.onRequest = options.onRequest;
  }

  public setRequestHandler(handler: (request: PermissionRequest) => void): void {
    this.onRequest = handler;
  }

  public request(command: ActionCommand): Promise<boolean> {
    const id = `permission-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const request: PermissionRequest = { id, command, risk: classifyCommand(command), description: `${command.type} requer confirmação explícita`, createdAt: Date.now() };
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.pending.delete(id); resolve(false); }, this.timeoutMs);
      this.pending.set(id, { resolve, timer });
      this.onRequest?.(request);
    });
  }

  public resolve(id: string, approved: boolean): boolean {
    const pending = this.pending.get(id);
    if (!pending) return false;
    clearTimeout(pending.timer);
    this.pending.delete(id);
    pending.resolve(approved);
    return true;
  }

  public cancelAll(): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      this.pending.delete(id);
      pending.resolve(false);
    }
  }
}

export const sharedPermissionManager = new PermissionManager();
