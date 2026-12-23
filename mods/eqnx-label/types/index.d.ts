/** The task the session is bound to; `task` is null when it is not bound. */
export type Label = {
  sessionId: string;
  task: { title: string; url?: string } | null;
};

declare module "claude-code" {
  interface PluginState {
    /** `label` is null until EQNX has answered, and whenever it cannot. */
    "eqnx-label": { label: Label | null };
  }
}
