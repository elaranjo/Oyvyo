/**
 * WorkingMemoryL1
 *
 * Camada de memória de trabalho volátil para a tarefa em andamento.
 * Armazena objetivo atual, histórico recente de passos, plano de ação e variáveis efêmeras da execução.
 * Oferece isolamento estrito entre tarefas através de reset completo ao término ou cancelamento.
 */

export interface TaskStepRecord {
  stepIndex: number;
  action: string;
  result?: string;
  observation?: string;
  timestamp: number;
}

export interface TaskPlanItem {
  id: string;
  description: string;
  status: 'pending' | 'in_progress' | 'done' | 'failed';
}

export interface WorkingMemorySnapshot {
  taskId?: string;
  goal?: string;
  status: 'idle' | 'running' | 'paused' | 'completed' | 'failed';
  steps: TaskStepRecord[];
  plan: TaskPlanItem[];
  variables: Record<string, unknown>;
  startedAt?: number;
  completedAt?: number;
}

export class WorkingMemoryL1 {
  private taskId?: string;
  private goal?: string;
  private status: 'idle' | 'running' | 'paused' | 'completed' | 'failed' = 'idle';
  private steps: TaskStepRecord[] = [];
  private plan: TaskPlanItem[] = [];
  private variables = new Map<string, unknown>();
  private startedAt?: number;
  private completedAt?: number;

  /**
   * Inicia o rastreamento de uma nova tarefa, limpando qualquer resquício anterior.
   */
  public startTask(goal: string, plan: TaskPlanItem[] = [], taskId = `task_${Date.now()}`): string {
    this.clear();
    this.taskId = taskId;
    this.goal = goal;
    this.status = 'running';
    this.plan = [...plan];
    this.startedAt = Date.now();
    return this.taskId;
  }

  /**
   * Registra um passo concluído ou executado na memória de trabalho.
   */
  public addStep(action: string, result?: string, observation?: string): TaskStepRecord {
    const record: TaskStepRecord = {
      stepIndex: this.steps.length + 1,
      action,
      result,
      observation,
      timestamp: Date.now(),
    };
    this.steps.push(record);
    return record;
  }

  /**
   * Atualiza a lista de itens do plano de ação.
   */
  public updatePlan(plan: TaskPlanItem[]): void {
    this.plan = [...plan];
  }

  /**
   * Atualiza o status de um item específico do plano.
   */
  public setPlanItemStatus(
    id: string,
    status: 'pending' | 'in_progress' | 'done' | 'failed',
  ): boolean {
    const item = this.plan.find((p) => p.id === id);
    if (item) {
      item.status = status;
      return true;
    }
    return false;
  }

  public setVariable(key: string, value: unknown): void {
    this.variables.set(key, value);
  }

  public getVariable<T = unknown>(key: string): T | undefined {
    return this.variables.get(key) as T | undefined;
  }

  public setStatus(status: 'idle' | 'running' | 'paused' | 'completed' | 'failed'): void {
    this.status = status;
    if (status === 'completed' || status === 'failed') {
      this.completedAt = Date.now();
    }
  }

  public getStatus(): 'idle' | 'running' | 'paused' | 'completed' | 'failed' {
    return this.status;
  }

  public getTaskId(): string | undefined {
    return this.taskId;
  }

  public getGoal(): string | undefined {
    return this.goal;
  }

  public getSteps(): readonly TaskStepRecord[] {
    return this.steps;
  }

  public getPlan(): readonly TaskPlanItem[] {
    return this.plan;
  }

  /**
   * Exporta um snapshot imutável da memória de trabalho atual.
   */
  public snapshot(): WorkingMemorySnapshot {
    return {
      taskId: this.taskId,
      goal: this.goal,
      status: this.status,
      steps: [...this.steps],
      plan: this.plan.map((p) => ({ ...p })),
      variables: Object.fromEntries(this.variables.entries()),
      startedAt: this.startedAt,
      completedAt: this.completedAt,
    };
  }

  /**
   * Limpa integralmente a memória de trabalho para isolar da próxima tarefa.
   */
  public clear(): void {
    this.taskId = undefined;
    this.goal = undefined;
    this.status = 'idle';
    this.steps = [];
    this.plan = [];
    this.variables.clear();
    this.startedAt = undefined;
    this.completedAt = undefined;
  }
}
