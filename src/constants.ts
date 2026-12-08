import {
  Type,
  Frame,
  Images,
  WandSparkles,
  FastForward,
  type LucideIcon,
} from "lucide-react";
import type { Mode, Ratio, Resolution } from "./types";

export const ACCENT = "#D2FF00";

export interface ModeDef {
  id: Mode;
  label: string;
  tip: string;
  icon: LucideIcon;
}

export const MODES: ModeDef[] = [
  { id: "t2v", label: "T2V", tip: "Text → Video", icon: Type },
  { id: "frames", label: "Frames", tip: "Start / End frames", icon: Frame },
  { id: "refs", label: "References", tip: "Images de référence (4 max)", icon: Images },
  { id: "edit", label: "Edit", tip: "Éditer une vidéo", icon: WandSparkles },
  { id: "extend", label: "Extend", tip: "Prolonger le clip actif", icon: FastForward },
];

export const MODE_BY_ID = Object.fromEntries(MODES.map((m) => [m.id, m])) as Record<Mode, ModeDef>;

export const RATIOS: Ratio[] = ["16:9", "9:16", "1:1", "21:9"];
export const RESOLUTIONS: Resolution[] = ["480p", "720p"];
export const SEGMENT_OPTIONS = [1, 2, 3, 4, 5];
export const SEGMENT_SECONDS = 4;

export const RATIO_VALUE: Record<Ratio, number> = {
  "16:9": 16 / 9,
  "9:16": 9 / 16,
  "1:1": 1,
  "21:9": 21 / 9,
};

export interface DirectorPresetDef {
  id: import("./types").DirectorPreset;
  label: string;
  base: string;
  model: string;
  needKey: boolean;
}

export const DIRECTOR_PRESETS: DirectorPresetDef[] = [
  { id: "local", label: "Local", base: "http://127.0.0.1:11434/v1", model: "", needKey: false },
  { id: "openrouter", label: "OpenRouter", base: "https://openrouter.ai/api/v1", model: "openrouter/auto", needKey: true },
  { id: "groq", label: "Groq", base: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", needKey: true },
  { id: "deepseek", label: "DeepSeek", base: "https://api.deepseek.com", model: "deepseek-chat", needKey: true },
  { id: "gemini", label: "Gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.0-flash", needKey: true },
  { id: "custom", label: "Custom OpenAI", base: "", model: "", needKey: true },
];

export const LOCAL_SERVERS = [
  { id: "ollama", label: "Ollama", base: "http://127.0.0.1:11434/v1" },
  { id: "lmstudio", label: "LM Studio", base: "http://127.0.0.1:1234/v1" },
  { id: "llamacpp", label: "llama.cpp", base: "http://127.0.0.1:8080/v1" },
];

export const DIRECTOR_SYSTEM_PROMPT = `You are the AI Director of FALCON STUDIO, a high-end cinematic AI video tool.
Your job is to turn a raw idea into a precise video-generation prompt.

Hard rules:
- Answer with STRICT JSON only (no markdown, no comments): {"clips":[{"index":1,"prompt":"...","camera":"..."}]}
- Each "prompt" is in English, present tense, 2 to 4 sentences, written for a text-to-video diffusion model.
- Always specify: subject and action, camera movement (dolly-in, orbit, crane, handheld tracking, aerial pull-back...), lens feel, lighting, texture, atmosphere and color palette.
- For multi-clip storyboards: keep the SAME subject, palette and lighting across clips for visual continuity, and progress the narrative (establishing shot, development, climax or resolution). Vary camera language between clips.
- "camera" is a short technical shot description (e.g. "slow dolly-in, 35mm, low angle").
- Keep each "index" sequential starting at 1.`;

export const CLIP_MIME = "application/x-falcon-clip";
