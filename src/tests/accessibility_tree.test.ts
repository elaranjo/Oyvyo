import { describe, it, expect, vi } from 'vitest';
import { AccessibilityTreeExtractor, ACTIONABLE_ROLES } from '../ai/accessibility_tree';

describe('AccessibilityTreeExtractor', () => {
  it('preserves exact input whitespace for later backend identity checks', async () => {
    const client = { Accessibility: { enable: vi.fn(async () => {}), getFullAXTree: vi.fn(async () => ({ nodes: [{ nodeId: 'one', role: { value: 'textbox' }, value: { value: '  public text  ' }, backendDOMNodeId: 7 }] })) } };
    expect((await new AccessibilityTreeExtractor().extractTree(client, { resolveBounds: false }))[0].value).toBe('  public text  ');
  });

  it('uses the native border quad for the clickable DOM rect rather than content-only dimensions', async () => {
    const client = { Accessibility: { enable: vi.fn(async () => {}), getFullAXTree: vi.fn(async () => ({ nodes: [{ nodeId: 'one', role: { value: 'button' }, backendDOMNodeId: 7 }] })) },
      DOM: { enable: vi.fn(async () => {}), getBoxModel: vi.fn(async () => ({ model: { border: [0,0,100,0,100,40,0,40], content: [10,10,90,10,90,30,10,30] } })) } };
    const [node] = await new AccessibilityTreeExtractor().extractTree(client);
    expect(node.bounds).toEqual({ x: 0, y: 0, width: 100, height: 40 });
    expect(node.center).toEqual({ x: 50, y: 20 });
  });

  it('does not replace native AX evidence with a page-world DOM result', async () => {
    const client = { Accessibility: { enable: vi.fn(async () => {}), getFullAXTree: vi.fn(async () => ({ nodes: [{ nodeId: 'real', role: { value: 'button' }, name: { value: 'Actual' }, backendDOMNodeId: 7 }] })) },
      Runtime: { evaluate: vi.fn(async () => ({ result: { value: { nodes: [{ node_id: 'forged', role: 'button', name: 'Forged' }] } } })) } };
    const tree = await new AccessibilityTreeExtractor().extractTree(client, { resolveBounds: false });
    expect(tree[0]).toMatchObject({ nodeId: 'real', name: 'Actual', backendDOMNodeId: 7 });
    expect(client.Runtime.evaluate).not.toHaveBeenCalled();
  });

  it('identifies actionable roles correctly', () => {
    expect(ACTIONABLE_ROLES.has('button')).toBe(true);
    expect(ACTIONABLE_ROLES.has('link')).toBe(true);
    expect(ACTIONABLE_ROLES.has('textbox')).toBe(true);
    expect(ACTIONABLE_ROLES.has('generic')).toBe(false);
  });

  it('extracts, prunes ignored nodes, and builds hierarchical snapshot', async () => {
    const mockClient = {
      Accessibility: {
        enable: vi.fn().mockResolvedValue({}),
        getFullAXTree: vi.fn().mockResolvedValue({
          nodes: [
            {
              nodeId: '1',
              role: { value: 'RootWebArea' },
              name: { value: 'Test Page' },
              childIds: ['2', '3', '4'],
            },
            {
              nodeId: '2',
              role: { value: 'button' },
              name: { value: 'Comprar Agora' },
              backendDOMNodeId: 101,
              properties: [{ name: 'focused', value: { value: true } }],
            },
            {
              nodeId: '3',
              role: { value: 'none' },
              ignored: true,
              childIds: [],
            },
            {
              nodeId: '4',
              role: { value: 'navigation' },
              name: { value: 'Menu Principal' },
              childIds: ['5'],
            },
            {
              nodeId: '5',
              role: { value: 'link' },
              name: { value: 'Ajuda' },
              backendDOMNodeId: 102,
            },
          ],
        }),
      },
      DOM: {
        enable: vi.fn().mockResolvedValue({}),
        getBoxModel: vi.fn().mockImplementation(({ backendNodeId }) => {
          if (backendNodeId === 101) {
            return Promise.resolve({
              model: {
                content: [100, 200, 250, 200, 250, 240, 100, 240], // w: 150, h: 40 -> center: (175, 220)
              },
            });
          }
          if (backendNodeId === 102) {
            return Promise.resolve({
              model: {
                content: [50, 50, 90, 50, 90, 70, 50, 70], // w: 40, h: 20 -> center: (70, 60)
              },
            });
          }
          return Promise.reject(new Error('Node not found'));
        }),
      },
    };

    const extractor = new AccessibilityTreeExtractor();
    const tree = await extractor.extractTree(mockClient);

    expect(tree).toHaveLength(1);
    expect(tree[0].role).toBe('rootwebarea');
    expect(tree[0].name).toBe('Test Page');
    expect(tree[0].children).toBeDefined();

    // Node 3 is ignored and was pruned
    const childNodeIds = tree[0].children?.map((c) => c.nodeId);
    expect(childNodeIds).toContain('2');
    expect(childNodeIds).toContain('4');
    expect(childNodeIds).not.toContain('3');

    // Actionable button resolution
    const buttonNode = tree[0].children?.find((c) => c.nodeId === '2');
    expect(buttonNode).toBeDefined();
    expect(buttonNode?.isActionable).toBe(true);
    expect(buttonNode?.focused).toBe(true);
    expect(buttonNode?.bounds).toEqual({ x: 100, y: 200, width: 150, height: 40 });
    expect(buttonNode?.center).toEqual({ x: 175, y: 220 });

    // Flattening actionable nodes
    const actionable = extractor.flattenActionableNodes(tree);
    expect(actionable.length).toBeGreaterThanOrEqual(2);

    // Finding node by role and name
    const foundButton = extractor.findNodeByRoleAndName(tree, 'button', 'Comprar');
    expect(foundButton?.nodeId).toBe('2');

    const foundLink = extractor.findNodeByRoleAndName(tree, 'link', /ajuda/i);
    expect(foundLink?.nodeId).toBe('5');
    expect(foundLink?.center).toEqual({ x: 70, y: 60 });
  });

  it('ranks nodes semantically in TypeScript for Electron accessibility targets', () => {
    const extractor = new AccessibilityTreeExtractor();
    const mockNodes = [
      {
        nodeId: 'input-email',
        role: 'textbox',
        name: 'Email Address',
        description: 'Enter your work email',
        isActionable: true,
      },
      {
        nodeId: 'btn-submit',
        role: 'button',
        name: 'Submit Application',
        isActionable: true,
      },
      {
        nodeId: 'link-terms',
        role: 'link',
        name: 'Terms and Conditions',
        isActionable: true,
      },
    ];

    // Warm-up
    extractor.rankNodesByQuery(mockNodes, 'test', 1);

    const start = performance.now();
    const ranked = extractor.rankNodesByQuery(mockNodes, 'submit button', 3, 0.2);
    const duration = performance.now() - start;

    expect(duration).toBeLessThan(15);
    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked[0].node.nodeId).toBe('btn-submit');
    expect(ranked[0].score).toBeGreaterThan(0.6);
  });
});
