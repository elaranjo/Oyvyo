import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  PageContextManager,
  WorkingMemoryL1,
  SessionMemoryL2,
  SemanticMemoryL3,
} from '../ai/memory';
import type { AXNodeSnapshot } from '../ai/accessibility_tree';

describe('AgentMemorySystem (4-Tier Memory)', () => {
  describe('PageContextManager', () => {
    let manager: PageContextManager;

    beforeEach(() => {
      manager = new PageContextManager();
    });

    it('creates and manages contexts per tab', () => {
      const ctx = manager.getOrCreateContext('tab-1', 'https://example.com', 'Example');
      expect(ctx.tabId).toBe('tab-1');
      expect(ctx.url).toBe('https://example.com');
      expect(manager.size).toBe(1);
    });

    it('syncs complete AX Tree and extracts actionable elements and forms', () => {
      const mockTree: AXNodeSnapshot[] = [
        {
          nodeId: 'root',
          role: 'rootwebarea',
          isActionable: false,
          children: [
            {
              nodeId: 'form-1',
              role: 'form',
              name: 'Login Form',
              isActionable: false,
              children: [
                {
                  nodeId: 'input-user',
                  role: 'textbox',
                  name: 'Username',
                  isActionable: true,
                },
                {
                  nodeId: 'btn-submit',
                  role: 'button',
                  name: 'Entrar',
                  isActionable: true,
                },
              ],
            },
          ],
        },
      ];

      const ctx = manager.syncFromAXTree('tab-1', mockTree, 'https://example.com/login', 'Login');
      expect(ctx.actionableElements).toHaveLength(2);
      expect(ctx.forms).toHaveLength(1);
      expect(ctx.forms[0].name).toBe('Login Form');
      expect(ctx.forms[0].fieldNames).toContain('Username');
    });

    it('updates subtrees incrementally without losing parent references', () => {
      const initialTree: AXNodeSnapshot[] = [
        {
          nodeId: 'root',
          role: 'rootwebarea',
          isActionable: false,
          children: [
            {
              nodeId: 'container',
              role: 'generic',
              isActionable: false,
              children: [
                {
                  nodeId: 'old-button',
                  role: 'button',
                  name: 'Carregar',
                  isActionable: true,
                },
              ],
            },
          ],
        },
      ];

      manager.syncFromAXTree('tab-1', initialTree, 'https://example.com');

      const newButton: AXNodeSnapshot = {
        nodeId: 'old-button',
        role: 'button',
        name: 'Carregado com Sucesso',
        isActionable: true,
      };

      const updated = manager.updateSubtree('tab-1', 'old-button', newButton);
      expect(updated).toBe(true);

      const ctx = manager.getContext('tab-1');
      expect(ctx?.actionableElements[0].name).toBe('Carregado com Sucesso');
    });

    it('releases memory immediately on tab close', () => {
      manager.getOrCreateContext('tab-1', 'https://example.com');
      manager.getOrCreateContext('tab-2', 'https://google.com');
      expect(manager.size).toBe(2);

      manager.onTabClosed('tab-1');
      expect(manager.size).toBe(1);
      expect(manager.getContext('tab-1')).toBeUndefined();
      expect(manager.getContext('tab-2')).toBeDefined();
    });
  });

  describe('WorkingMemoryL1', () => {
    let l1: WorkingMemoryL1;

    beforeEach(() => {
      l1 = new WorkingMemoryL1();
    });

    it('tracks active task, steps, and plan progress', () => {
      const taskId = l1.startTask('Comprar passagens', [
        { id: '1', description: 'Abrir site', status: 'pending' },
        { id: '2', description: 'Preencher datas', status: 'pending' },
      ]);

      expect(l1.getTaskId()).toBe(taskId);
      expect(l1.getStatus()).toBe('running');

      l1.addStep('navigate', 'ok', 'Página carregada');
      l1.setPlanItemStatus('1', 'done');
      l1.setVariable('originCity', 'São Paulo');

      expect(l1.getSteps()).toHaveLength(1);
      expect(l1.getPlan()[0].status).toBe('done');
      expect(l1.getVariable('originCity')).toBe('São Paulo');

      const snap = l1.snapshot();
      expect(snap.steps).toHaveLength(1);
      expect(snap.variables.originCity).toBe('São Paulo');
    });

    it('clears state on reset to prevent context contamination', () => {
      l1.startTask('Tarefa 1');
      l1.addStep('step 1');
      l1.setVariable('token', '12345');

      l1.clear();

      expect(l1.getTaskId()).toBeUndefined();
      expect(l1.getSteps()).toHaveLength(0);
      expect(l1.getVariable('token')).toBeUndefined();
      expect(l1.getStatus()).toBe('idle');
    });
  });

  describe('SessionMemoryL2', () => {
    let l2: SessionMemoryL2;

    beforeEach(() => {
      l2 = new SessionMemoryL2(':memory:');
    });

    afterEach(() => {
      l2.close();
    });

    it('saves and retrieves task checkpoints in sequential order', () => {
      l2.saveCheckpoint('sess_1', 'task_1', 1, { action: 'click', status: 'done' });
      l2.saveCheckpoint('sess_1', 'task_1', 2, { action: 'type', status: 'done' });

      const checkpoints = l2.getCheckpoints('task_1');
      expect(checkpoints).toHaveLength(2);
      expect(checkpoints[0].stepIndex).toBe(1);
      expect(checkpoints[1].stepIndex).toBe(2);
      expect((checkpoints[1].state as any).action).toBe('type');
    });

    it('persists and retrieves page summaries', () => {
      l2.savePageSummary('https://news.ycombinator.com', 'Hacker News', 'Agregador de notícias sobre tecnologia');

      const summary = l2.getPageSummary('https://news.ycombinator.com');
      expect(summary).toBeDefined();
      expect(summary?.title).toBe('Hacker News');
      expect(summary?.summary).toContain('Agregador');
    });

    it('records agent decisions and confidence metrics', () => {
      l2.recordDecision('task_1', 'pre-execution', 'Clique sensível em delete', 'ask_user', 0.95, true);

      const decisions = l2.getDecisions('task_1');
      expect(decisions).toHaveLength(1);
      expect(decisions[0].decision).toBe('ask_user');
      expect(decisions[0].confidence).toBe(0.95);
      expect(decisions[0].applied).toBe(true);
    });

    it('saves and retrieves domain trajectories for in-context demonstration', () => {
      const steps = [
        { id: '1', description: 'Preencher origem com Rio de Janeiro', action: 'replaceText' },
        { id: '2', description: 'Selecionar opção no autocomplete', action: 'click' },
      ];
      const commands = [
        { type: 'replaceText', data: { text: 'Rio de Janeiro', id: 30 } },
        { type: 'clickId', data: { id: 31 } },
      ];

      l2.saveDomainTrajectory('https://app.onfly.com/v2/#/reserve/flight', 'Reservar voo para Recife', steps, commands);

      const found = l2.findDomainTrajectory('app.onfly.com', 'voo');
      expect(found).toBeDefined();
      expect(found?.domain).toBe('app.onfly.com');
      expect(found?.goal).toContain('Reservar voo');
      expect(found?.stepsJson).toContain('Rio de Janeiro');
    });
  });

  describe('SemanticMemoryL3', () => {
    let l3: SemanticMemoryL3;

    beforeEach(() => {
      l3 = new SemanticMemoryL3();
    });

    it('stores and retrieves long-term semantic knowledge by category', async () => {
      await l3.upsert({
        id: 'pref_1',
        text: 'O usuário prefere modo escuro e navegação em português',
        category: 'preference',
      });

      await l3.upsert({
        id: 'dom_1',
        text: 'O site github.com requer autenticação 2FA via chave física',
        category: 'domain_knowledge',
      });

      const prefs = await l3.search('modo escuro', 5, 'preference');
      expect(prefs).toHaveLength(1);
      expect(prefs[0].id).toBe('pref_1');

      const domains = await l3.search('github', 5, 'domain_knowledge');
      expect(domains).toHaveLength(1);
      expect(domains[0].id).toBe('dom_1');

      await l3.delete('pref_1');
      const empty = await l3.search('modo escuro', 5, 'preference');
      expect(empty).toHaveLength(0);
    });
  });
});
