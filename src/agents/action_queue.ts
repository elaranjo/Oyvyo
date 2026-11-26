import type { ActionCommand } from './action_agent';
import { safeAgentFailure } from '../security/agent_failure';

export type ActionCommandKind = ActionCommand['type'] | 'unknown';
const commandKinds = new Set<string>([
  'nativeTool', 'click', 'move', 'hover', 'selectOption', 'keyPress', 'scroll',
  'replaceText', 'type', 'toggleMode', 'navigate', 'goBack', 'goForward', 'reload',
  'checkCDP', 'clickId', 'inspectScreen', 'macroAction',
]);
/** Status is a closed vocabulary, never an echo of a caller-supplied command. */
export function actionCommandKind(command: Pick<ActionCommand, 'type'>): ActionCommandKind {
  return commandKinds.has(command.type) ? command.type : 'unknown';
}

export type QueueTaskStatus = 'pending' | 'running' | 'success' | 'failed';

export interface QueueTaskSnapshot {
  id: string;
  command: { type: ActionCommandKind };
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

interface InternalQueueTask extends Omit<QueueTaskSnapshot, 'command'> {
  command: ActionCommand;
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
      const requested = options?.maxAttempts ?? 1;
      if (!Number.isSafeInteger(requested) || requested < 1 || requested > 3) {
        reject(new Error('Invalid queue attempt budget'));
        return;
      }
      // Any input may already have changed the page when dispatch fails.
      // Only the read-only connection probe is eligible for local retries.
      const maxAttempts = command.type === 'checkCDP' ? requested : 1;
      const task: InternalQueueTask = {
        id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        command,
        attempts: 0,
        maxAttempts,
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
      current: this.current ? this.makeSnapshot(this.current) : undefined,
      pending: this.queue.map((task) => this.makeSnapshot(task)),
      completed: this.completed.map((task) => ({ ...task, command: { ...task.command } })),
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
      this.current.error = safeAgentFailure(error).code;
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
    return {
      id: task.id,
      command: { type: actionCommandKind(task.command) },
      attempts: task.attempts,
      maxAttempts: task.maxAttempts,
      status: task.status,
      ...(task.error ? { error: task.error } : {}),
      ...(task.startedAt !== undefined ? { startedAt: task.startedAt } : {}),
      ...(task.finishedAt !== undefined ? { finishedAt: task.finishedAt } : {}),
    };
  }
}

export default ActionQueue;
