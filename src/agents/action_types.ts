/** Action intent passed between the Rust planner and the Electron browser adapter. */
export interface AgentActionIntent {
  actionId: string;
  actionType: string;
  targetId?: number;
  x?: number;
  y?: number;
  value?: string;
  thought?: string;
}
