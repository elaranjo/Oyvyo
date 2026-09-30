/**
 * SessionMemoryL2
 *
 * Camada de memória persistente da sessão em SQLite local.
 * Armazena checkpoints de tarefas, resumos de páginas navegadas e decisões do agente com garantias transacionais.
 */

export interface CheckpointRecord {
  id: string;
  sessionId: string;
  taskId: string;
  stepIndex: number;
  state: unknown;
  createdAt: number;
}

export interface PageSummaryRecord {
  url: string;
  title: string;
  summary: string;
  visitedAt: number;
}

export interface DecisionRecord {
  id: string;
  taskId: string;
  gate: string;
  inputSummary: string;
  decision: string;
  confidence: number;
  applied: boolean;
  createdAt: number;
}

export interface DomainTrajectoryRecord {
  id: string;
  domain: string;
  goal: string;
  stepsJson: string;
  commandsJson: string;
  createdAt: number;
}

export class SessionMemoryL2 {
  private db: any = null;
  private memoryFallback = {
    checkpoints: new Map<string, CheckpointRecord>(),
    pageSummaries: new Map<string, PageSummaryRecord>(),
    decisions: new Map<string, DecisionRecord>(),
    trajectories: new Map<string, DomainTrajectoryRecord>(),
  };

  constructor(dbPath = ':memory:') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const Database = require('better-sqlite3');
      this.db = new Database(dbPath);
      this.initSchema();
    } catch {
      // Fallback em memória para ambientes sem binário nativo de SQLite
      this.db = null;
    }
  }

  private initSchema(): void {
    if (!this.db) return;

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS session_checkpoints (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        step_index INTEGER NOT NULL,
        state_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_checkpoints_task ON session_checkpoints(task_id);

      CREATE TABLE IF NOT EXISTS page_summaries (
        url TEXT PRIMARY KEY,
        title TEXT,
        summary TEXT NOT NULL,
        visited_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_decisions (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        gate TEXT NOT NULL,
        input_summary TEXT,
        decision TEXT NOT NULL,
        confidence REAL,
        applied INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_decisions_task ON agent_decisions(task_id);

      CREATE TABLE IF NOT EXISTS domain_trajectories (
        id TEXT PRIMARY KEY,
        domain TEXT NOT NULL,
        goal TEXT NOT NULL,
        steps_json TEXT NOT NULL,
        commands_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_trajectories_domain ON domain_trajectories(domain);
    `);
  }

  public saveCheckpoint(
    sessionId: string,
    taskId: string,
    stepIndex: number,
    state: unknown,
  ): CheckpointRecord {
    const record: CheckpointRecord = {
      id: `${taskId}_step_${stepIndex}_${Date.now()}`,
      sessionId,
      taskId,
      stepIndex,
      state,
      createdAt: Date.now(),
    };

    if (this.db) {
      const stmt = this.db.prepare(`
        INSERT INTO session_checkpoints (id, session_id, task_id, step_index, state_json, created_at)
        VALUES (@id, @sessionId, @taskId, @stepIndex, @stateJson, @createdAt)
      `);
      stmt.run({
        id: record.id,
        sessionId: record.sessionId,
        taskId: record.taskId,
        stepIndex: record.stepIndex,
        stateJson: JSON.stringify(record.state),
        createdAt: record.createdAt,
      });
    } else {
      this.memoryFallback.checkpoints.set(record.id, record);
    }

    return record;
  }

  public getCheckpoints(taskId: string): CheckpointRecord[] {
    if (this.db) {
      const stmt = this.db.prepare(`
        SELECT id, session_id as sessionId, task_id as taskId, step_index as stepIndex, state_json, created_at as createdAt
        FROM session_checkpoints
        WHERE task_id = ?
        ORDER BY step_index ASC
      `);
      const rows = stmt.all(taskId) as any[];
      return rows.map((r) => ({
        id: r.id,
        sessionId: r.sessionId,
        taskId: r.taskId,
        stepIndex: r.stepIndex,
        state: JSON.parse(r.state_json),
        createdAt: r.createdAt,
      }));
    }

    return Array.from(this.memoryFallback.checkpoints.values())
      .filter((c) => c.taskId === taskId)
      .sort((a, b) => a.stepIndex - b.stepIndex);
  }

  public savePageSummary(url: string, title: string, summary: string): void {
    const record: PageSummaryRecord = {
      url,
      title,
      summary,
      visitedAt: Date.now(),
    };

    if (this.db) {
      const stmt = this.db.prepare(`
        INSERT OR REPLACE INTO page_summaries (url, title, summary, visited_at)
        VALUES (@url, @title, @summary, @visitedAt)
      `);
      stmt.run(record);
    } else {
      this.memoryFallback.pageSummaries.set(url, record);
    }
  }

  public getPageSummary(url: string): PageSummaryRecord | undefined {
    if (this.db) {
      const stmt = this.db.prepare(`
        SELECT url, title, summary, visited_at as visitedAt
        FROM page_summaries
        WHERE url = ?
      `);
      return stmt.get(url) as PageSummaryRecord | undefined;
    }

    return this.memoryFallback.pageSummaries.get(url);
  }

  public recordDecision(
    taskId: string,
    gate: string,
    inputSummary: string,
    decision: string,
    confidence: number,
    applied: boolean,
  ): DecisionRecord {
    const record: DecisionRecord = {
      id: `dec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      taskId,
      gate,
      inputSummary,
      decision,
      confidence,
      applied,
      createdAt: Date.now(),
    };

    if (this.db) {
      const stmt = this.db.prepare(`
        INSERT INTO agent_decisions (id, task_id, gate, input_summary, decision, confidence, applied, created_at)
        VALUES (@id, @taskId, @gate, @inputSummary, @decision, @confidence, @applied, @createdAt)
      `);
      stmt.run({
        ...record,
        applied: record.applied ? 1 : 0,
      });
    } else {
      this.memoryFallback.decisions.set(record.id, record);
    }

    return record;
  }

  public getDecisions(taskId: string): DecisionRecord[] {
    if (this.db) {
      const stmt = this.db.prepare(`
        SELECT id, task_id as taskId, gate, input_summary as inputSummary, decision, confidence, applied, created_at as createdAt
        FROM agent_decisions
        WHERE task_id = ?
        ORDER BY created_at ASC
      `);
      const rows = stmt.all(taskId) as any[];
      return rows.map((r) => ({
        ...r,
        applied: Boolean(r.applied),
      }));
    }

    return Array.from(this.memoryFallback.decisions.values())
      .filter((d) => d.taskId === taskId)
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  public saveDomainTrajectory(
    domain: string,
    goal: string,
    steps: unknown[],
    commands: unknown[],
  ): DomainTrajectoryRecord {
    const cleanDomain = domain.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    const record: DomainTrajectoryRecord = {
      id: `traj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      domain: cleanDomain,
      goal,
      stepsJson: JSON.stringify(steps),
      commandsJson: JSON.stringify(commands),
      createdAt: Date.now(),
    };

    if (this.db) {
      const stmt = this.db.prepare(`
        INSERT INTO domain_trajectories (id, domain, goal, steps_json, commands_json, created_at)
        VALUES (@id, @domain, @goal, @stepsJson, @commandsJson, @createdAt)
      `);
      stmt.run(record);
    } else {
      this.memoryFallback.trajectories.set(record.id, record);
    }

    return record;
  }

  public findDomainTrajectory(domain: string, goalQuery?: string): DomainTrajectoryRecord | undefined {
    const cleanDomain = domain.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    if (this.db) {
      const stmt = this.db.prepare(`
        SELECT id, domain, goal, steps_json as stepsJson, commands_json as commandsJson, created_at as createdAt
        FROM domain_trajectories
        WHERE domain = ?
        ORDER BY created_at DESC
        LIMIT 1
      `);
      return stmt.get(cleanDomain) as DomainTrajectoryRecord | undefined;
    }

    const matches = Array.from(this.memoryFallback.trajectories.values())
      .filter((t) => t.domain === cleanDomain)
      .sort((a, b) => b.createdAt - a.createdAt);

    if (!goalQuery || matches.length === 0) return matches[0];
    const queryLower = goalQuery.toLowerCase();
    return matches.find((t) => t.goal.toLowerCase().includes(queryLower)) ?? matches[0];
  }

  public close(): void {
    if (this.db && typeof this.db.close === 'function') {
      try {
        this.db.close();
      } catch {
        // The SQLite connection is already being discarded.
      }
      this.db = null;
    }
  }
}
