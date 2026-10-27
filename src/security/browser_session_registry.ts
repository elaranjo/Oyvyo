import type { Session } from 'electron';

export interface BrowserSessionPolicies {
  permissions: (session: Session, partition: string) => void;
  cookies: (session: Session, partition: string) => void;
  downloads: (session: Session, partition: string) => void;
  teardown: (session: Session, partition: string) => void;
}

/**
 * Installs browser security policies once per effective Electron session.
 * Call this before constructing the first WebContents that uses the session.
 */
export class BrowserSessionRegistry {
  private readonly sessions = new Map<string, Session>();
  private readonly installed = new WeakSet<Session>();

  constructor(private readonly policies: BrowserSessionPolicies) {
    for (const [name, handler] of Object.entries(policies)) {
      if (typeof handler !== 'function') throw new Error(`Missing required browser session policy: ${name}`);
    }
  }

  public register(partition: string, browserSession: Session): Session {
    if (!partition || !browserSession) throw new Error('A trusted partition and Electron session are required.');
    const existing = this.sessions.get(partition);
    if (existing && existing !== browserSession) {
      throw new Error(`Partition '${partition}' resolved to more than one Electron session.`);
    }
    if (!this.installed.has(browserSession)) {
      // A failed install is fatal. Do not publish the session as ready.
      this.policies.permissions(browserSession, partition);
      this.policies.cookies(browserSession, partition);
      this.policies.downloads(browserSession, partition);
      this.installed.add(browserSession);
    }
    this.sessions.set(partition, browserSession);
    return browserSession;
  }

  public get(partition: string): Session | undefined {
    return this.sessions.get(partition);
  }

  public unregister(partition: string, browserSession?: Session): void {
    const registered = this.sessions.get(partition);
    if (!registered || (browserSession && registered !== browserSession)) return;
    this.policies.teardown(registered, partition);
    this.sessions.delete(partition);
    this.installed.delete(registered);
  }

  public getRegisteredPartitions(): string[] {
    return [...this.sessions.keys()];
  }
}
