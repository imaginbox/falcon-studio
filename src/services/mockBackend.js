/**
 * FALCON STUDIO — Preview / Mock backend.
 *
 * Emulates the local API (workflows, history, generation with live progress +
 * step-by-step previews, stitching, workflow mapping) so the whole UI is
 * interactive even when http://127.0.0.1:8000 is not running.
 *
 * "Renders" are slices (start + 4s window) of royalty-free stock footage, optionally
 * tinted with a CSS filter, so extending a clip really continues the footage.
 */

import { analyzeGraph, checkGraph } from "../utils/workflow";
import { expandIdea } from "../utils/director";

const DIRECTOR_KEY = "falcon.mock.director";

const uid = () => Math.random().toString(36).slice(2, 10);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const V = (id, file) => `https://videos.pexels.com/video-files/${id}/${file}`;

export const MOCK_VIDEOS = [
  { url: V(855433, "855433-sd_640_360_25fps.mp4"), len: 35 }, // night street
  { url: V(7046539, "7046539-sd_960_540_25fps.mp4"), len: 16 }, // aerial waves
  { url: V(4296589, "4296589-sd_960_540_24fps.mp4"), len: 25 }, // foggy forest
  { url: V(7046535, "7046535-sd_960_540_25fps.mp4"), len: 22 }, // drone over sea
  { url: V(18333375, "18333375-sd_960_540_30fps.mp4"), len: 34 }, // ink in water
  { url: V(4112430, "4112430-sd_960_540_25fps.mp4"), len: 29 }, // coloured smoke
  { url: V(14456600, "14456600-sd_960_540_30fps.mp4"), len: 17 }, // misty trees
  { url: V(10978948, "10978948-sd_960_540_30fps.mp4"), len: 31 }, // sunlit fog
];

const KEYWORDS = [
  [/city|neon|night|street|cyber|taxi|urban|rain/i, [0]],
  [/ocean|sea|wave|beach|water|drone|coast|aerial/i, [1, 3]],
  [/forest|fog|mist|tree|wood|pine|nature|dawn/i, [2, 6, 7]],
  [/ink|smoke|liquid|paint|abstract|color|fluid|bloom/i, [4, 5]],
];

const SEED_FX = ["", "", "hue-rotate(25deg) saturate(1.25)", "saturate(1.35) contrast(1.08)"];

const EDIT_FX = [
  [/noir|black|white|mono|grey|gray/i, "grayscale(1) contrast(1.25)"],
  [/warm|sunset|golden|gold|sepia|vintage/i, "sepia(0.7) saturate(1.8) hue-rotate(-25deg)"],
  [/blue|cold|ice|cool|teal/i, "hue-rotate(160deg) saturate(1.6) contrast(1.1)"],
  [/pink|purple|violet|synth|vapor/i, "hue-rotate(260deg) saturate(1.5) brightness(1.05)"],
  [/invert|negative|alien/i, "invert(0.9) hue-rotate(180deg)"],
];
const EDIT_FX_DEFAULT = [
  "hue-rotate(150deg) saturate(1.6) contrast(1.1)",
  "sepia(0.7) saturate(1.8) hue-rotate(-25deg)",
  "hue-rotate(260deg) saturate(1.5) brightness(1.05)",
];

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickVideo(prompt, seed) {
  const rnd = mulberry32(seed || 1);
  for (const [re, list] of KEYWORDS) {
    if (re.test(prompt)) return list[Math.floor(rnd() * list.length)];
  }
  return Math.floor(rnd() * MOCK_VIDEOS.length);
}

function editFx(prompt) {
  for (const [re, fx] of EDIT_FX) if (re.test(prompt)) return fx;
  return EDIT_FX_DEFAULT[hash(prompt) % EDIT_FX_DEFAULT.length];
}

/* ------------------------------------------------------------------ *
 * Workflows (ComfyUI API-format demo graphs)
 * ------------------------------------------------------------------ */

function demoGraph({ images = 0, video = false }) {
  const g = {
    "3": {
      class_type: "KSampler",
      _meta: { title: "KSampler" },
      inputs: { seed: 0, steps: 20, cfg: 6, sampler_name: "euler", scheduler: "simple", denoise: 1, model: ["37", 0], positive: ["6", 0], negative: ["7", 0], latent_image: ["40", 0] },
    },
    "6": { class_type: "CLIPTextEncode", _meta: { title: "Positive Prompt" }, inputs: { text: "", clip: ["38", 0] } },
    "7": { class_type: "CLIPTextEncode", _meta: { title: "Negative Prompt" }, inputs: { text: "blurry, low quality, watermark", clip: ["38", 0] } },
    "8": { class_type: "VAEDecode", _meta: { title: "VAE Decode" }, inputs: { samples: ["3", 0], vae: ["39", 0] } },
    "37": { class_type: "UNETLoader", _meta: { title: "Load Diffusion Model" }, inputs: { unet_name: "video_model.safetensors", weight_dtype: "default" } },
    "38": { class_type: "CLIPLoader", _meta: { title: "Load CLIP" }, inputs: { clip_name: "umt5_xxl_fp8.safetensors", type: "wan" } },
    "39": { class_type: "VAELoader", _meta: { title: "Load VAE" }, inputs: { vae_name: "wan_vae.safetensors" } },
    "40": { class_type: "EmptyHunyuanLatentVideo", _meta: { title: "Empty Latent Video" }, inputs: { width: 848, height: 480, length: 97, batch_size: 1 } },
    "49": { class_type: "SaveVideo", _meta: { title: "Save Video" }, inputs: { filename_prefix: "falcon/clip", format: "mp4", codec: "h264", images: ["8", 0] } },
  };
  if (images >= 1) g["52"] = { class_type: "LoadImage", _meta: { title: "Start Frame" }, inputs: { image: "start.png" } };
  if (images >= 2) g["53"] = { class_type: "LoadImage", _meta: { title: "End Frame" }, inputs: { image: "end.png" } };
  if (images >= 3) g["54"] = { class_type: "LoadImage", _meta: { title: "Reference" }, inputs: { image: "ref.png" } };
  if (video) g["60"] = { class_type: "VHS_LoadVideo", _meta: { title: "Source Video" }, inputs: { video: "source.mp4", force_rate: 24 } };
  return g;
}

const ALL_MODES = ["t2v", "frames", "refs", "edit", "extend"];

const workflows = [
  { id: "ltx-video-2b", name: "LTX Video 2B", mode: "t2v", modes: ["t2v", "frames", "extend"], graph: demoGraph({ images: 2 }) },
  { id: "wan-22-5b", name: "Wan 2.2 · 5B", mode: "frames", modes: ["t2v", "frames", "refs", "extend"], graph: demoGraph({ images: 3 }) },
  { id: "wan-vace-edit", name: "Wan VACE · Edit", mode: "edit", modes: ["edit", "refs"], graph: demoGraph({ images: 3, video: true }) },
  { id: "hunyuan-i2v", name: "HunyuanVideo I2V", mode: "extend", modes: ["frames", "extend"], graph: demoGraph({ images: 2 }) },
];

const mappings = (() => {
  try {
    return JSON.parse(localStorage.getItem("falcon.mock.mappings") || "{}");
  } catch {
    return {};
  }
})();

/* ------------------------------------------------------------------ *
 * History (seed content so the rail is never empty)
 * ------------------------------------------------------------------ */

const now = Date.now();
const mk = (o) => ({ duration: 5, resolution: "480p", ratio: "16:9", parentId: null, workflowId: "wan-22-5b", ...o });

let history = [
  mk({ id: "seed_a1", mode: "t2v", prompt: "Rain-soaked neon street at night, slow dolly-in, anamorphic flares", url: MOCK_VIDEOS[0].url, start: 6, seed: 412908, createdAt: now - 1000 * 60 * 6 }),
  mk({ id: "seed_a2", mode: "extend", prompt: "The camera keeps drifting forward through the street", url: MOCK_VIDEOS[0].url, start: 10, seed: 412909, parentId: "seed_a1", createdAt: now - 1000 * 60 * 5 }),
  mk({ id: "seed_a3", mode: "extend", prompt: "Reflections ripple across the wet asphalt", url: MOCK_VIDEOS[0].url, start: 14, seed: 412910, parentId: "seed_a2", createdAt: now - 1000 * 60 * 4 }),
  mk({ id: "seed_b", mode: "frames", prompt: "Drone glide above turquoise waves, golden hour", url: MOCK_VIDEOS[3].url, start: 3, seed: 88231, ratio: "16:9", createdAt: now - 1000 * 60 * 38 }),
  mk({ id: "seed_c", mode: "t2v", prompt: "Ancient pines emerging from dawn fog", url: MOCK_VIDEOS[2].url, start: 5, seed: 55120, ratio: "9:16", createdAt: now - 1000 * 60 * 60 * 2 }),
  mk({ id: "seed_d", mode: "refs", prompt: "Liquid ink bloom, macro, iridescent pigments", url: MOCK_VIDEOS[4].url, start: 9, seed: 7731, ratio: "1:1", resolution: "720p", createdAt: now - 1000 * 60 * 60 * 5 }),
  mk({
    id: "seed_e",
    mode: "edit",
    prompt: "Cold teal grade, cinematic",
    url: MOCK_VIDEOS[1].url,
    start: 2,
    fx: "hue-rotate(160deg) saturate(1.6) contrast(1.1)",
    sourceUrl: MOCK_VIDEOS[1].url,
    seed: 90210,
    workflowId: "wan-vace-edit",
    createdAt: now - 1000 * 60 * 60 * 8,
  }),
  mk({ id: "seed_f", mode: "t2v", prompt: "Coloured smoke folding in slow motion", url: MOCK_VIDEOS[5].url, start: 7, seed: 31337, ratio: "21:9", createdAt: now - 1000 * 60 * 60 * 26 }),
];

/* ------------------------------------------------------------------ *
 * Procedural step-by-step previews (noise → image)
 * ------------------------------------------------------------------ */

const PALETTES = [
  ["#0f172a", "#6d28d9", "#f472b6", "#22d3ee"],
  ["#022c22", "#10b981", "#d2ff00", "#0ea5e9"],
  ["#1c1917", "#f97316", "#facc15", "#be123c"],
  ["#0c0a09", "#38bdf8", "#818cf8", "#e879f9"],
];

function renderPreview(seed, p, ratio) {
  const [rw, rh] = ratio.split(":").map(Number);
  const max = 240;
  const w = rw >= rh ? max : Math.round((max * rw) / rh);
  const h = rw >= rh ? Math.round((max * rh) / rw) : max;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  const rnd = mulberry32(seed || 1);
  const pal = PALETTES[Math.floor(rnd() * PALETTES.length)];

  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, pal[0]);
  g.addColorStop(1, pal[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 5; i++) {
    const x = rnd() * w;
    const y = rnd() * h * 0.8;
    const r = (0.25 + rnd() * 0.4) * Math.max(w, h);
    const col = pal[1 + (i % 3)];
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, col + "cc");
    rg.addColorStop(1, col + "00");
    ctx.globalAlpha = 0.25 + 0.55 * p;
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);
  }

  // silhouette emerges as denoising progresses
  ctx.globalAlpha = Math.min(1, Math.max(0, (p - 0.25) * 1.6));
  ctx.fillStyle = "#05060a";
  ctx.beginPath();
  ctx.moveTo(0, h);
  const phase = rnd() * 6;
  const amp = 0.08 + rnd() * 0.1;
  for (let x = 0; x <= w; x += 6) {
    const y = h * (0.7 + amp * Math.sin(x * 0.03 + phase) + amp * 0.5 * Math.sin(x * 0.09 + phase * 2));
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  const noise = Math.pow(1 - p, 1.3);
  if (noise > 0.01) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const amt = noise * 190;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * amt;
      d[i] += n;
      d[i + 1] += n;
      d[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
  }
  return c.toDataURL("image/jpeg", 0.72);
}

/* ------------------------------------------------------------------ *
 * Public mock API
 * ------------------------------------------------------------------ */

const state = { active: 0 };

function buildClip(params) {
  const { mode, prompt, ratio, resolution, seed, parentClip, sourceVideo, workflowId } = params;
  const base = {
    id: `clip_${uid()}`,
    mode,
    prompt,
    ratio,
    resolution,
    seed,
    duration: 5,
    createdAt: Date.now(),
    parentId: parentClip ? parentClip.id : null,
    workflowId,
  };

  if (mode === "edit" && sourceVideo) {
    return {
      ...base,
      parentId: null,
      url: sourceVideo.url,
      start: sourceVideo.start,
      duration: Math.min(12, Math.max(2, Math.round((sourceVideo.duration || 4) * 10) / 10)),
      sourceUrl: sourceVideo.url,
      sourceFx: sourceVideo.fx,
      fx: `${sourceVideo.fx || ""} ${editFx(prompt)}`.trim(),
    };
  }

  if (parentClip) {
    const entry = MOCK_VIDEOS.find((v) => v.url === parentClip.url);
    const len = entry ? entry.len : 30;
    let start = (parentClip.start ?? 0) + parentClip.duration;
    if (start + base.duration > len) start = 0;
    return { ...base, url: parentClip.url, fx: parentClip.fx, start };
  }

  const idx = pickVideo(prompt, seed);
  const entry = MOCK_VIDEOS[idx];
  const room = Math.max(1, entry.len - 14);
  const start = Math.floor(mulberry32(seed + 7)() * room);
  return { ...base, url: entry.url, start, fx: SEED_FX[seed % SEED_FX.length] };
}

export const mockBackend = {
  getStatus() {
    const t = Date.now();
    const busy = state.active > 0;
    return {
      comfy: false,
      vramUsed: busy ? 13.4 + Math.sin(t / 700) * 1.1 : 2.9 + Math.sin(t / 4000) * 0.15,
      vramTotal: 24,
      queue: state.active,
    };
  },

  async listWorkflows() {
    await delay(120);
    return workflows.map(({ id, name, modes, mode, graph }) => ({
      id,
      name,
      modes: [...modes],
      mode,
      mapping: !!mappings[id],
      nodes: Object.keys(graph).length,
    }));
  },

  async getDirectorConfig() {
    await delay(60);
    try {
      return { preset: "local", server: "ollama", base_url: "http://127.0.0.1:11434/v1", api_key: "", model: "", system_prompt: "", ...(JSON.parse(localStorage.getItem(DIRECTOR_KEY) || "{}")) };
    } catch {
      return { preset: "local", server: "ollama", base_url: "http://127.0.0.1:11434/v1", api_key: "", model: "", system_prompt: "" };
    }
  },

  async saveDirectorConfig(cfg) {
    try {
      localStorage.setItem(DIRECTOR_KEY, JSON.stringify(cfg));
    } catch {
      /* ignore */
    }
    await delay(150);
    return cfg;
  },

  async testDirector(cfg) {
    await delay(700);
    // simulate a local server answer when the URL looks like localhost
    if (/^(https?:\/\/)?(127\.0\.0\.1|localhost)/.test(cfg?.base_url || "")) {
      return { ok: true, model: cfg.model || "mock-llm", reply: "FALCON" };
    }
    return { ok: false, error: "401 : clé API requise (mode Preview)" };
  },

  async directorExpand({ idea, numSegments }) {
    await delay(900 + Math.random() * 500);
    return { clips: expandIdea(idea, numSegments), source: "fallback", model: "mock" };
  },

  async listHistory() {
    await delay(150);
    return history.map((c) => ({ ...c })).sort((a, b) => b.createdAt - a.createdAt);
  },

  async deleteClip(id) {
    await delay(120);
    history = history.filter((c) => c.id !== id);
    return { ok: true, deleted: 1 };
  },

  async clearHistory() {
    await delay(150);
    const count = history.length;
    history = [];
    return { ok: true, deleted: count };
  },

  async getWorkflowGraph(id) {
    await delay(80);
    const w = workflows.find((x) => x.id === id);
    return w ? JSON.parse(JSON.stringify(w.graph)) : {};
  },

  async getMapping(id) {
    return mappings[id] || null;
  },

  async saveMapping(id, mapping) {
    const w = workflows.find((x) => x.id === id);
    if (!w) throw new Error(`workflow introuvable : ${id}`);
    // same validation as the real backend (unknown node / input are rejected)
    const cleaned = {};
    for (const [key, target] of Object.entries(mapping || {})) {
      if (target == null) {
        cleaned[key] = null;
        continue;
      }
      const node = w.graph[String(target.node)];
      if (!node) throw new Error(`${key} : nœud #${target.node} introuvable`);
      if (!(target.input in (node.inputs || {}))) throw new Error(`${key} : #${target.node} n'a pas d'entrée « ${target.input} »`);
      cleaned[key] = { node: String(target.node), input: target.input };
    }
    mappings[id] = cleaned;
    try {
      localStorage.setItem("falcon.mock.mappings", JSON.stringify(mappings));
    } catch {
      /* ignore */
    }
    await delay(220);
    return { saved: true, file: `${w.name.replace(/[^\w-]+/g, "_")}.map.json`, mapping: cleaned };
  },

  async importWorkflow(file, mode) {
    await delay(260);
    let graph;
    try {
      graph = JSON.parse(await file.text());
    } catch {
      throw new Error("JSON invalide");
    }
    const kind = checkGraph(graph);
    if (kind === "ui") throw new Error("Export éditeur détecté — utilise « Save (API Format) » dans ComfyUI");
    if (kind !== "ok") throw new Error("Ce fichier n'est pas un workflow ComfyUI au format API");

    const vals = Object.values(graph);
    const hasImg = vals.some((n) => /LoadImage/.test(n?.class_type || ""));
    const hasVid = vals.some((n) => /LoadVideo|^VHS_Load/.test(n?.class_type || ""));
    const folder = mode || (hasVid ? "edit" : hasImg ? "frames" : "t2v");
    const modes = [folder];
    if (hasImg && !modes.includes("extend")) modes.push("extend");
    if (hasVid && !modes.includes("edit")) modes.push("edit");

    const name = file.name.replace(/\.json$/i, "");
    const entry = { id: `import-${uid()}`, name, mode: folder, modes: ALL_MODES.filter((m) => modes.includes(m)), graph };
    workflows.push(entry);
    return {
      id: entry.id,
      name,
      mode: folder,
      modes: entry.modes,
      mapping: false,
      nodes: Object.keys(graph).length,
      analysis: { ...analyzeGraph(graph), saved: null },
    };
  },

  /**
   * Simulates a render. Like the real backend, ONE job chains 1..5 segments:
   * each segment is built from the previous one (auto-extend) and reported
   * through onClip before the final resolve.
   */
  runJob(params, { onProgress, onPreview, onClip } = {}) {
    const jobId = `job_${uid()}`;
    const steps = params.resolution === "720p" ? 30 : 20;
    const totalSeg = Math.max(1, Math.min(5, Number(params.segmentTotal) || 1));
    let timer = null;
    let cancelled = false;
    let rejectFn = () => {};
    let seg = 0;
    let step = 0;
    const clips = [];
    state.active += 1;

    const seedFor = (i) => (params.seedLocked ? params.seed : params.seed + i);

    const promise = new Promise((resolve, reject) => {
      rejectFn = reject;

      const report = (stage) =>
        onProgress?.({
          jobId,
          step,
          total: steps,
          stage,
          segment: seg + 1,
          segments: totalSeg,
          completed: seg,
        });

      const finishSegment = () => {
        const parentClip = seg > 0 ? clips[seg - 1] : (params.parentClip ?? null);
        const clip = buildClip({ ...params, parentClip, seed: seedFor(seg), segmentIndex: seg });
        clips.push(clip);
        history = [clip, ...history];
        onClip?.(clip);
        seg += 1;
        step = 0;
        if (seg >= totalSeg) {
          report("decode");
          setTimeout(() => {
            if (cancelled) return;
            state.active = Math.max(0, state.active - 1);
            resolve(clips[clips.length - 1]);
          }, 350);
        } else {
          report("queue");
          timer = setInterval(tick, 175);
        }
      };

      const tick = () => {
        if (cancelled) return;
        step += 1;
        const stage = step <= 2 ? "encode" : step > steps - 2 ? "decode" : "sample";
        report(stage);
        if (step >= 3 && (step % 2 === 0 || step === steps)) {
          onPreview?.(renderPreview(seedFor(seg), step / steps, params.ratio));
        }
        if (step >= steps) {
          clearInterval(timer);
          timer = null;
          setTimeout(() => !cancelled && finishSegment(), 320);
        }
      };

      setTimeout(() => {
        if (cancelled) return;
        report("queue");
        timer = setInterval(tick, 175);
      }, 650 + Math.random() * 400);
    });

    return {
      jobId,
      promise,
      cancel() {
        if (cancelled) return;
        cancelled = true;
        clearInterval(timer);
        state.active = Math.max(0, state.active - 1);
        rejectFn(new Error("cancelled"));
      },
    };
  },

  async stitch(clips) {
    state.active += 1;
    await delay(2400);
    state.active = Math.max(0, state.active - 1);
    const first = clips[0];
    const contiguous = clips.every((c, i) => c.url === first.url && (i === 0 || (c.start ?? 0) > (clips[i - 1].start ?? 0)));
    const clip = {
      id: `stitch_${uid()}`,
      mode: first.mode,
      prompt: first.prompt,
      url: first.url,
      start: first.start,
      fx: first.fx,
      ratio: first.ratio,
      resolution: first.resolution,
      seed: first.seed,
      duration: contiguous ? clips.reduce((s, c) => s + c.duration, 0) : first.duration,
      createdAt: Date.now(),
      parentId: null,
      stitched: true,
      workflowId: "ffmpeg",
    };
    history = [clip, ...history];
    return clip;
  },
};
