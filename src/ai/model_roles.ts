export const AGENT_MODEL_ROLES = ['controller', 'action'] as const;
export type AgentModelConfig = Record<(typeof AGENT_MODEL_ROLES)[number], string>;
