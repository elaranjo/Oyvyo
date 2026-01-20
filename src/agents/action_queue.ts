import type { ActionCommand } from './action_agent';

export type QueueTaskStatus = 'pending' | 'running' | 'success' | 'failed';

export interface QueueTaskSnapshot {
  id: string;
  command: ActionCommand;
  attempts: number;
  maxAttempts: number;
  status: QueueTaskStatus;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
}

export interface ActionQueueSnapshot {
  isProcessing: boolean;
  current?: QueueTaskSnapshot;
  pending: QueueTaskSnapshot[];
  completed: QueueTaskSnapshot[];
}

interface InternalQueueTask extends QueueTaskSnapshot {
  resolve: () => void;
  reject: (error: unknown) => void;
}

export interface EnqueueOptions {
  maxAttempts?: number;
}

type SnapshotListener = (snapshot: ActionQueueSnapshot) => void;

export class ActionQueue {
  private readonly queue: InternalQueueTask[] = [];

  private current: InternalQueueTask | null = null;

  private readonly completed: QueueTaskSnapshot[] = [];

  private readonly listeners = new Set<SnapshotListener>();

  constructor(
    private readonly runner: (command: ActionCommand) => Promise<void>,
    private readonly options: { maxHistory?: number } = {},
  ) {}

  public onSnapshot(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  public enqueue(command: ActionCommand, options?: EnqueueOptions): Promise<void> {
    return new Promise((resolve, reject) => {
      const task: InternalQueueTask = {
        id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        command,
        attempts: 0,
        maxAttempts: Math.max(1, options?.maxAttempts ?? 2),
        status: 'pending',
        resolve,
        reject,
      };

      this.queue.push(task);
      this.notify();
      void this.processNext();
    });
  }

  public snapshot(): ActionQueueSnapshot {
    return {
      isProcessing: this.current !== null,
      current: this.current ? { ...this.stripHandlers(this.current) } : undefined,
      pending: this.queue.map((task) => this.stripHandlers(task)),
      completed: [...this.completed],
    };
  }

  private async processNext(): Promise<void> {
    if (this.current || this.queue.length === 0) {
      return;
    }

    const task = this.queue.shift();
    if (!task) {
      this.notify();
      return;
    }

    this.current = {
      ...task,
      status: 'running',
      startedAt: Date.now(),
    };
    this.notify();

    try {
      this.current.attempts += 1;
      await this.runner(this.current.command);
      this.current.status = 'success';
      this.current.finishedAt = Date.now();
      this.completed.push(this.makeSnapshot(this.current));
      task.resolve();
    } catch (error) {
      this.current.status = 'failed';
      this.current.error = error instanceof Error ? error.message : String(error);
      this.current.finishedAt = Date.now();

      if (this.current.attempts < this.current.maxAttempts) {
        const retryTask: InternalQueueTask = {
          ...task,
          attempts: this.current.attempts,
          status: 'pending',
          resolve: task.resolve,
          reject: task.reject,
        };
        this.queue.unshift(retryTask);
      } else {
        this.completed.push(this.makeSnapshot(this.current));
        task.reject(error);
      }
    } finally {
      const snapshot = this.makeSnapshot(this.current);
      this.current = null;
      this.trimHistory();
      this.notify(snapshot);
      void this.processNext();
    }
  }

  private trimHistory(): void {
    const maxHistory = this.options.maxHistory ?? 25;
    if (this.completed.length > maxHistory) {
      this.completed.splice(0, this.completed.length - maxHistory);
    }
  }

  private notify(snapshotOverride?: QueueTaskSnapshot): void {
    const snapshot = this.snapshot();
    if (snapshotOverride && snapshot.current) {
      snapshot.current = snapshotOverride;
    }
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private makeSnapshot(task: InternalQueueTask | null): QueueTaskSnapshot {
    if (!task) {
      throw new Error('Cannot snapshot empty task');
    }
    return this.stripHandlers(task);
  }

  private stripHandlers(task: InternalQueueTask): QueueTaskSnapshot {
    const { resolve: _resolve, reject: _reject, ...rest } = task;
    void _resolve;
    void _reject;
    return { ...rest };
  }
}

export default ActionQueue;
