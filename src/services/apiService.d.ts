import type {
  ApiMode,
  BackendStatus,
  Clip,
  DirectorConfig,
  GenerateParams,
  ImportedWorkflow,
  JobStage,
  Mode,
  StoryboardClip,
  Settings,
  WorkflowAnalysis,
  WorkflowInfo,
  WorkflowMapping,
} from "../types";

export const DEFAULT_API_URL: string;
export function loadSettings(): Settings;
export function saveSettings(s: Settings): void;
export function normalizeClip(raw: Record<string, unknown>, base?: string): Clip;

export interface RunProgress {
  jobId?: string | null;
  step: number;
  total: number;
  stage: JobStage;
  /** segment being rendered (1-based) and total number of segments */
  segment?: number;
  segments?: number;
  /** segments already finished */
  completed?: number;
}

export interface RunHandlers {
  onProgress?: (p: RunProgress) => void;
  onPreview?: (url: string) => void;
  /** fired for every finished segment (the backend chains 1..5 segments itself) */
  onClip?: (clip: Clip) => void;
}

export interface RunHandle {
  promise: Promise<Clip>;
  cancel: () => void;
}

export interface ApiServiceType {
  mode: ApiMode;
  readonly isLive: boolean;
  status: BackendStatus;
  on(event: "mode", fn: (m: ApiMode) => void): () => void;
  on(event: "status", fn: (s: BackendStatus) => void): () => void;
  on(event: "socket", fn: (open: boolean) => void): () => void;
  on(event: string, fn: (payload: any) => void): () => void;
  configure(opts: { apiUrl?: string; forceMock?: boolean }): void;
  connect(): Promise<void>;
  stop(): void;
  ping(url: string): Promise<boolean>;
  getComfyStatus(): Promise<{ url: string; connected: boolean; mock?: boolean }>;
  setComfyUrl(url: string): Promise<{ url: string; connected: boolean; mock?: boolean }>;
  listWorkflows(): Promise<WorkflowInfo[]>;
  listHistory(): Promise<Clip[]>;
  deleteClip(id: string): Promise<{ ok: boolean; deleted: number }>;
  clearHistory(): Promise<{ ok: boolean; deleted: number }>;
  getWorkflowGraph(id: string): Promise<unknown>;
  analyzeWorkflow(id: string): Promise<WorkflowAnalysis>;
  saveMapping(id: string, mapping: WorkflowMapping): Promise<{ saved: boolean; file: string }>;
  importWorkflow(file: File, mode?: Mode): Promise<ImportedWorkflow>;
  stitch(clips: Clip[]): Promise<Clip>;
  getDirectorConfig(): Promise<DirectorConfig>;
  saveDirectorConfig(cfg: DirectorConfig): Promise<DirectorConfig>;
  testDirector(cfg: DirectorConfig): Promise<{ ok: boolean; error?: string; model?: string; reply?: string }>;
  listDirectorModels(cfg: DirectorConfig): Promise<{ models: string[]; count: number }>;
  directorExpand(params: { idea: string; numSegments: number; mode: Mode; styleHint?: string }): Promise<{ clips: StoryboardClip[]; title?: string; logline?: string; source: "llm" | "fallback"; model?: string }>;
  runJob(params: GenerateParams, handlers?: RunHandlers): RunHandle;
}

export const api: ApiServiceType;
