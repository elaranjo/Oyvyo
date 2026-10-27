export interface HistoryDiagnosticEvent {
  operation: 'record_visit' | 'query' | 'search' | 'delete_item' | 'delete_range' | 'clear_all' | 'prune' | 'import';
  status: 'success' | 'partial' | 'failed';
  profileId: string;
  timestamp: string;
  errorCategory?: string;
  itemCount?: number;
  durationMs?: number;
}

export class HistoryDiagnosticsLogger {
  private events: HistoryDiagnosticEvent[] = [];
  private maxStoredEvents = 100;

  public log(event: Omit<HistoryDiagnosticEvent, 'timestamp'>): void {
    const diagnostic: HistoryDiagnosticEvent = {
      ...event,
      timestamp: new Date().toISOString(),
    };

    this.events.push(diagnostic);
    if (this.events.length > this.maxStoredEvents) {
      this.events.shift();
    }

    if (event.status === 'failed') {
      console.warn(
        `[HistoryDiagnostics] Op '${event.operation}' failed for profile '${event.profileId}'. Category: ${event.errorCategory || 'unknown'}`
      );
    }
  }

  public getRecentEvents(): HistoryDiagnosticEvent[] {
    return [...this.events];
  }

  public clear(): void {
    this.events = [];
  }
}

export const historyDiagnostics = new HistoryDiagnosticsLogger();
