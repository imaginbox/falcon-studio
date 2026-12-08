export type Mode = "t2v" | "frames" | "refs" | "edit" | "extend";
export type Ratio = "16:9" | "9:16" | "1:1" | "21:9";
export type Resolution = "480p" | "720p";
export type JobStage = "queue" | "encode" | "sample" | "decode";
export type ApiMode = "probing" | "live" | "mock";

export interface Clip {
  id: string;
  mode: Mode;
  prompt: string;
  url: string;
  ratio: Ratio;
  resolution: Resolution;
  seed: number;
  /** seconds */
  duration: number;
  createdAt: number;
  parentId?: string | null;
  workflowId?: string;
  /** Optional playback window (seconds) inside `url` — used by the preview/mock backend. */
  start?: number;
  /** CSS filter applied on playback (mock "edit" results) */
  fx?: string;
  /** Edit mode: original video, used for the before/after comparison */
  sourceUrl?: string;
  sourceFx?: string;
  stitched?: boolean;
}

export interface WorkflowInfo {
  id: string;
  name: string;
  /** modes the workflow can serve (composer filtering) */
  modes: Mode[];
  /** primary mode = folder it lives in (workflows/<mode>/) */
  mode?: Mode;
  /** a .map.json exists next to the workflow */
  mapping?: boolean;
  nodes?: number;
}

export interface WorkflowNodeInput {
  name: string;
  value: unknown;
}

export interface WorkflowNode {
  id: string;
  type: string;
  title: string;
  /** editable inputs only (links to other nodes are excluded) */
  inputs: WorkflowNodeInput[];
}

export type MappingKey =
  | "prompt"
  | "negative"
  | "seed"
  | "width"
  | "height"
  | "frames"
  | "start_frame"
  | "end_frame"
  | "reference"
  | "source_video";

export interface MappingTarget {
  node: string;
  input: string;
}

/** `null` = explicitly disabled (overrides the auto-detection) */
export type WorkflowMapping = Partial<Record<MappingKey, MappingTarget | null>>;

/** The 6 standard studio slots shown in the Workflow Mapper */
export type SlotId = "prompt" | "size" | "frames" | "seed" | "start" | "endref";

export interface NodeOption {
  node: string;
  input: string;
  /** ComfyUI class_type, e.g. CLIPTextEncode */
  type: string;
  title: string;
  /** short preview of the current value in the graph */
  value: string;
}

export interface WorkflowAnalysis {
  nodes: number;
  options: Record<SlotId, NodeOption[]>;
  auto: WorkflowMapping;
  saved: WorkflowMapping | null;
}

export type ImportedWorkflow = WorkflowInfo & { analysis?: WorkflowAnalysis };

export interface Asset {
  id: string;
  name: string;
  kind: "image" | "video";
  url: string;
  file?: File;
  /** set when the asset comes from the local gallery */
  clipId?: string;
  start?: number;
  duration?: number;
  fx?: string;
}

export interface JobState {
  id: string;
  progress: number; // 0..1 overall
  step: number;
  totalSteps: number;
  stage: JobStage;
  segment: number; // 1-based, segment being rendered
  segments: number;
  completed: number;
  previewUrl: string | null;
  previews: string[];
  mode: Mode;
  ratio: Ratio;
  timelineBase: Clip[];
}

export interface BackendStatus {
  comfy: boolean;
  vramUsed: number;
  vramTotal: number;
  queue: number;
}

export interface Settings {
  apiUrl: string;
  comfyUrl: string;
  forceMock: boolean;
  autoplay: boolean;
  loop: boolean;
  autoNext: boolean;
}

export interface GenerateParams {
  mode: Mode;
  workflowId: string;
  prompt: string;
  ratio: Ratio;
  resolution: Resolution;
  width: number;
  height: number;
  seed: number;
  seedLocked?: boolean;
  segmentIndex: number;
  segmentTotal: number;
  duration?: number;
  storyboard?: StoryboardClip[] | null;
  parentClip: Clip | null;
  startFrame: Asset | null;
  endFrame: Asset | null;
  refs: Asset[];
  sourceVideo: Asset | null;
}

export interface StoryboardClip {
  index: number;
  prompt: string;
  camera?: string;
  /** voix off / narration de la scène */
  narration?: string;
  /** réplique d'un personnage */
  dialogue?: string;
  /** indication de voix (ex. "voix off masculine, calme") */
  voice?: string;
  /** musique de fond */
  music?: string;
  /** bruitages */
  sfx?: string;
  /** durée en secondes (5 par défaut) */
  duration?: number;
}

export interface Scenario {
  id: string;
  title: string;
  logline: string;
  idea: string;
  scenes: StoryboardClip[];
  updatedAt: number;
}

export type DirectorPreset = "local" | "openrouter" | "groq" | "deepseek" | "gemini" | "custom";

export interface DirectorConfig {
  preset: DirectorPreset;
  /** local sub-server: ollama | lmstudio | llamacpp */
  server?: string;
  base_url: string;
  api_key: string;
  model: string;
  system_prompt: string;
}

export interface Toast {
  id: string;
  kind: "ok" | "error" | "info";
  message: string;
}

export interface Composer {
  mode: Mode;
  setMode: (m: Mode) => void;
  prompt: string;
  setPrompt: (v: string) => void;
  ratio: Ratio;
  setRatio: (r: Ratio) => void;
  resolution: Resolution;
  setResolution: (r: Resolution) => void;
  segments: number;
  setSegments: (n: number) => void;
  seed: number;
  setSeed: (n: number) => void;
  seedLocked: boolean;
  setSeedLocked: (v: boolean) => void;
  workflowId: string;
  setWorkflowId: (id: string) => void;
  startFrame: Asset | null;
  endFrame: Asset | null;
  setStartFrame: (a: Asset | null) => void;
  setEndFrame: (a: Asset | null) => void;
  swapFrames: () => void;
  refs: Asset[];
  addRefs: (a: Asset[]) => void;
  removeRef: (id: string) => void;
  sourceVideo: Asset | null;
  setSourceVideo: (a: Asset | null) => void;
}
