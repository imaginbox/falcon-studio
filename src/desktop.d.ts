export interface UpdateState {
  state: "idle" | "checking" | "available" | "downloading" | "ready" | "current" | "error";
  version: string | null;
  percent: number;
  error: string | null;
  lastCheck: string | null;
}

interface FalconDesktop {
  backendUrl: string | null;
  getVersion(): string;
  getBackendInfo(): Promise<{ apiUrl: string | null; ready: boolean }>;
  getUpdateState(): Promise<UpdateState>;
  checkForUpdates(): Promise<{ ok?: boolean; skipped?: boolean; version?: string | null; error?: string }>;
  installUpdate(): Promise<void>;
  openWorkflowsFolder(): Promise<{ ok: boolean; path: string; error?: string }>;
  openExternal(url: string): Promise<void>;
  on(channel: string, callback: (payload: any) => void): () => void;
}

declare global {
  interface Window {
    falconDesktop?: FalconDesktop;
  }
}
