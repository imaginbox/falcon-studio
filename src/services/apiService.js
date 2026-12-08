/**
 * FALCON STUDIO — API service (REST + WebSocket) with automatic Preview/Mock fallback.
 *
 * Expected local backend contract (http://127.0.0.1:8000):
 *
 *   GET  /health                   → { comfy: bool, vram: { used, total }, queue: n }
 *   GET  /workflows                → [{ id, name, modes: ["t2v","frames","refs","edit","extend"] }]
 *   POST /workflows                → multipart(file) ComfyUI API-format JSON → { id, name, modes }
 *   GET  /workflows/:id            → raw ComfyUI API-format graph
 *   GET  /workflows/:id/mapping    → { prompt: { node, input }, seed: {...}, ... } | 404
 *   PUT  /workflows/:id/mapping    → saves the mapping
 *   GET  /history                  → [Clip]
 *   POST /generate                 → multipart: payload (JSON) + files
 *                                    (start_frame, end_frame, reference_0..3, source_video)
 *                                    → { job_id }
 *   GET  /jobs/:id                 → { status, step, total, stage, clip?, error? }   (poll fallback)
 *   POST /jobs/:id/cancel          → interrupts the job
 *   POST /stitch                   → { clip_ids: [] } → Clip (FFmpeg concat → MP4)
 *   WS   /ws?client_id=…           → JSON events:
 *        { type: "status",   data: { queue, vram: { used, total } } }
 *        { type: "progress", data: { job_id, value, max, stage } }
 *        { type: "preview",  data: { job_id, image } }          (data-URL / base64)
 *        { type: "done",     data: { job_id, clip } }
 *        { type: "error",    data: { job_id, message } }
 *      + native ComfyUI binary preview frames (event 1 → JPEG/PNG) are supported.
 *
 * If the backend can't be reached (or "force preview" is enabled), every call is served by
 * `mockBackend`, which emulates the same events — the UI never knows the difference.
 */
import { mockBackend } from "./mockBackend.js";
import { analyzeGraph } from "../utils/workflow";

export const DEFAULT_API_URL = "http://127.0.0.1:8000";
const SETTINGS_KEY = "falcon.settings.v1";

const DEFAULT_SETTINGS = {
  apiUrl: DEFAULT_API_URL,
  comfyUrl: "http://127.0.0.1:8188",
  forceMock: false,
  autoplay: true,
  loop: true,
  autoNext: true,
};

export function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
  } catch {
    stored = {};
  }
  // Mode bureau : Electron choisit le port du backend et le transmet au renderer.
  const desktopUrl = globalThis.falconDesktop?.backendUrl;
  if (desktopUrl && (!stored.apiUrl || stored.apiUrl === DEFAULT_API_URL)) {
    stored.apiUrl = desktopUrl;
  }
  return { ...DEFAULT_SETTINGS, ...stored };
}

export function saveSettings(s) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

const FALLBACK_MODELS = {
  openrouter: ["openai/gpt-4o-mini", "deepseek/deepseek-chat", "meta-llama/llama-3.3-70b-instruct", "google/gemini-2.0-flash-001"],
  groq: ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "deepseek-r1-distill-llama-70b"],
  deepseek: ["deepseek-chat", "deepseek-reasoner"],
  gemini: ["gemini-2.0-flash", "gemini-2.5-flash", "gemini-2.5-pro"],
  custom: [],
};

const uid = () => Math.random().toString(36).slice(2, 10);
const ALL_MODES = ["t2v", "frames", "refs", "edit", "extend"];
const SLOTS = ["prompt", "size", "frames", "seed", "start", "endref"];

/** The backend names the folder « references », the UI mode id is « refs ». */
const toUiMode = (m) => (m === "references" ? "refs" : m);
const toFolderMode = (m) => (m === "refs" ? "references" : m);

function normalizeWorkflow(w) {
  if (typeof w === "string") return { id: w, name: w.replace(/\.json$/i, ""), modes: ALL_MODES };
  const modes = (w.modes?.length ? w.modes : ALL_MODES).map(toUiMode);
  return {
    id: String(w.id ?? w.name),
    name: w.name ?? w.id,
    modes,
    mode: toUiMode(w.mode ?? modes[0]),
    mapping: !!w.mapping,
    nodes: w.nodes,
  };
}

function normalizeAnalysis(a) {
  const options = {};
  for (const slot of SLOTS) options[slot] = Array.isArray(a?.options?.[slot]) ? a.options[slot] : [];
  return { nodes: a?.nodes ?? 0, options, auto: a?.auto ?? {}, saved: a?.saved ?? null };
}

function toMs(v) {
  if (v == null) return Date.now();
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  const t = Date.parse(v);
  return Number.isNaN(t) ? Date.now() : t;
}

export function normalizeClip(raw, base = DEFAULT_API_URL) {
  const abs = (u) => {
    if (!u) return u;
    if (/^(https?:|blob:|data:)/.test(u)) return u;
    return base.replace(/\/$/, "") + (u.startsWith("/") ? "" : "/") + u;
  };
  return {
    id: String(raw.id ?? raw.clip_id ?? uid()),
    mode: toUiMode(raw.mode ?? "t2v"),
    prompt: raw.prompt ?? "",
    url: abs(raw.url ?? raw.video_url ?? raw.path),
    ratio: raw.ratio ?? "16:9",
    resolution: raw.resolution ?? "480p",
    seed: Number(raw.seed ?? 0),
    duration: Number(raw.duration ?? 4),
    createdAt: toMs(raw.created_at ?? raw.createdAt),
    parentId: raw.parent_id ?? raw.parentId ?? null,
    workflowId: raw.workflow_id ?? raw.workflowId,
    sourceUrl: abs(raw.source_url ?? raw.sourceUrl),
    stitched: Boolean(raw.stitched),
    start: raw.start ?? undefined,
    fx: raw.fx ?? undefined,
  };
}

function toGB(v) {
  const n = Number(v) || 0;
  return n > 1024 ? n / 1024 : n; // accept MB or GB
}

class ApiService {
  constructor() {
    const s = loadSettings();
    this.baseUrl = s.apiUrl.replace(/\/$/, "");
    this.forceMock = s.forceMock;
    this.mode = "probing"; // 'probing' | 'live' | 'mock'
    this.clientId = `falcon-${uid()}`;
    this.listeners = {};
    this.ws = null;
    this.wsRetry = 0;
    this.timers = { status: null, probe: null, ws: null };
    this.failures = 0;
    this.connectToken = 0;
    this.status = { comfy: false, vramUsed: 0, vramTotal: 24, queue: 0 };
    this.currentJobId = null;
    this.lastPreviewBlob = null;
  }

  /* ---------------- events ---------------- */
  on(event, fn) {
    (this.listeners[event] ||= new Set()).add(fn);
    return () => this.listeners[event]?.delete(fn);
  }

  emit(event, payload) {
    this.listeners[event]?.forEach((fn) => {
      try {
        fn(payload);
      } catch (e) {
        console.error(e);
      }
    });
  }

  /* ---------------- configuration ---------------- */
  configure({ apiUrl, forceMock }) {
    if (apiUrl) this.baseUrl = apiUrl.replace(/\/$/, "");
    if (typeof forceMock === "boolean") this.forceMock = forceMock;
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.emit("mode", mode);
  }

  setStatus(patch) {
    this.status = { ...this.status, ...patch };
    this.emit("status", this.status);
  }

  /* ---------------- lifecycle ---------------- */
  stop() {
    this.connectToken += 1;
    clearInterval(this.timers.status);
    clearInterval(this.timers.probe);
    clearTimeout(this.timers.ws);
    this.timers = { status: null, probe: null, ws: null };
    this.closeSocket();
  }

  async connect() {
    this.stop();
    const token = ++this.connectToken;
    this.failures = 0;
    this.setMode("probing");
    if (this.forceMock) return this.enterMock();
    const ok = await this.refreshHealth(this.baseUrl);
    if (token !== this.connectToken) return; // superseded (or stopped) while probing
    if (ok) this.enterLive();
    else this.enterMock();
  }

  enterMock() {
    this.closeSocket();
    this.setMode("mock");
    const push = () => this.setStatus(mockBackend.getStatus());
    push();
    clearInterval(this.timers.status);
    this.timers.status = setInterval(push, 1200);
    clearInterval(this.timers.probe);
    if (!this.forceMock) {
      // keep looking for the real backend
      this.timers.probe = setInterval(async () => {
        if (await this.refreshHealth(this.baseUrl)) this.connect();
      }, 12000);
    }
  }

  enterLive() {
    clearInterval(this.timers.probe);
    this.setMode("live");
    this.openSocket();
    clearInterval(this.timers.status);
    this.timers.status = setInterval(async () => {
      const ok = await this.refreshHealth(this.baseUrl);
      this.failures = ok ? 0 : this.failures + 1;
      if (this.failures >= 3) this.enterMock();
    }, 3000);
  }

  /** Pings /health. Updates status when reachable. */
  async refreshHealth(url) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1500);
      const res = await fetch(`${url.replace(/\/$/, "")}/health`, { signal: ctrl.signal });
      clearTimeout(t);
      if (!res.ok) return false;
      const d = await res.json().catch(() => ({}));
      this.setStatus({
        comfy: d.comfy ?? d.comfyui ?? true,
        vramUsed: toGB(d.vram?.used ?? d.vram_used),
        vramTotal: toGB(d.vram?.total ?? d.vram_total) || 24,
        queue: Number(d.queue ?? d.queue_remaining ?? 0),
      });
      return true;
    } catch {
      return false;
    }
  }

  /** Connection test that doesn't alter the service state. */
  async ping(url) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1800);
      const res = await fetch(`${url.replace(/\/$/, "")}/health`, { signal: ctrl.signal });
      clearTimeout(t);
      return res.ok;
    } catch {
      return false;
    }
  }

  /** État ComfyUI côté backend (URL utilisée + connexion réelle). */
  async getComfyStatus() {
    if (!this.isLive) return { url: loadSettings().comfyUrl, connected: false, mock: true };
    return this.request("/comfy/status", { timeout: 8000 });
  }

  async setComfyUrl(url) {
    if (!this.isLive) return { url, connected: false, mock: true };
    return this.request("/comfy/url", { method: "POST", json: { url }, timeout: 10000 });
  }

  /* ---------------- WebSocket ---------------- */
  openSocket() {
    this.closeSocket();
    try {
      const url = `${this.baseUrl.replace(/^http/, "ws")}/ws?client_id=${this.clientId}`;
      const ws = new WebSocket(url);
      ws.binaryType = "arraybuffer";
      ws.onopen = () => {
        this.wsRetry = 0;
        this.emit("socket", true);
      };
      ws.onmessage = (e) => this.onSocketMessage(e.data);
      ws.onerror = () => ws.close();
      ws.onclose = () => {
        this.emit("socket", false);
        if (this.ws !== ws || this.mode !== "live") return;
        const wait = Math.min(1000 * 2 ** this.wsRetry++, 8000);
        this.timers.ws = setTimeout(() => this.openSocket(), wait);
      };
      this.ws = ws;
    } catch {
      /* REST polling fallback handles progress */
    }
  }

  closeSocket() {
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
  }

  get socketOpen() {
    return !!this.ws && this.ws.readyState === 1;
  }

  onSocketMessage(data) {
    if (typeof data !== "string") {
      // ComfyUI binary preview: [type u32][format u32][image bytes]
      const view = new DataView(data);
      if (view.getUint32(0) === 1) {
        const fmt = view.getUint32(4) === 2 ? "image/png" : "image/jpeg";
        const url = URL.createObjectURL(new Blob([data.slice(8)], { type: fmt }));
        if (this.lastPreviewBlob) URL.revokeObjectURL(this.lastPreviewBlob);
        this.lastPreviewBlob = url;
        this.emit("preview", { jobId: this.currentJobId, url });
      }
      return;
    }
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    const d = msg.data ?? msg;
    const jobId = d.job_id ?? d.prompt_id ?? msg.job_id ?? null;
    switch (msg.type) {
      case "status": {
        const q = d.status?.exec_info?.queue_remaining ?? d.queue;
        const patch = {};
        if (q != null) patch.queue = Number(q);
        if (d.vram) {
          patch.vramUsed = toGB(d.vram.used);
          patch.vramTotal = toGB(d.vram.total) || this.status.vramTotal;
        }
        this.setStatus({ comfy: true, ...patch });
        break;
      }
      case "progress":
        this.emit("progress", {
          jobId,
          step: d.value ?? d.step ?? 0,
          total: d.max ?? d.total ?? 1,
          stage: d.stage ?? "sample",
          segment: d.segment,
          segments: d.segments,
          completed: d.completed,
        });
        break;
      case "clip":
        this.emit("clip", { jobId, clip: normalizeClip(d.clip ?? d, this.baseUrl) });
        break;
      case "stage":
        this.emit("progress", { jobId, step: d.step ?? 0, total: d.total ?? 1, stage: d.stage });
        break;
      case "preview":
        if (d.image) {
          const url = d.image.startsWith("data:") ? d.image : `data:image/jpeg;base64,${d.image}`;
          this.emit("preview", { jobId, url });
        }
        break;
      case "done":
        this.emit("done", { jobId, clip: normalizeClip(d.clip ?? d, this.baseUrl) });
        break;
      case "error":
      case "execution_error":
        this.emit("error", { jobId, message: d.message ?? d.exception_message ?? "Erreur" });
        break;
      default:
    }
  }

  /* ---------------- REST helper ---------------- */
  async request(path, { method = "GET", body, json, timeout = 15000 } = {}) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(this.baseUrl + path, {
        method,
        body: json !== undefined ? JSON.stringify(json) : body,
        headers: json !== undefined ? { "Content-Type": "application/json" } : undefined,
        signal: ctrl.signal,
      });
      if (!res.ok) {
        let detail = "";
        try {
          const j = await res.clone().json();
          detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail ?? j).slice(0, 160);
        } catch {
          /* not JSON */
        }
        throw new Error(detail || `${res.status} ${res.statusText}`);
      }
      const ct = res.headers.get("content-type") || "";
      return ct.includes("json") ? await res.json() : null;
    } finally {
      clearTimeout(t);
    }
  }

  get isLive() {
    return this.mode === "live";
  }

  /* ---------------- API ---------------- */
  async listWorkflows() {
    if (!this.isLive) return mockBackend.listWorkflows();
    const list = await this.request("/workflows");
    return (Array.isArray(list) ? list : list?.workflows ?? []).map(normalizeWorkflow);
  }

  async listHistory() {
    if (!this.isLive) return mockBackend.listHistory();
    const list = await this.request("/history");
    return (Array.isArray(list) ? list : list?.items ?? [])
      .map((c) => normalizeClip(c, this.baseUrl))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async deleteClip(id) {
    if (!this.isLive) return mockBackend.deleteClip(id);
    return this.request(`/history/${encodeURIComponent(id)}`, { method: "DELETE", timeout: 15000 });
  }

  async clearHistory() {
    if (!this.isLive) return mockBackend.clearHistory();
    return this.request("/history", { method: "DELETE", timeout: 30000 });
  }

  async getWorkflowGraph(id) {
    if (!this.isLive) return mockBackend.getWorkflowGraph(id);
    return this.request(`/workflows/${encodeURIComponent(id)}`);
  }

  /**
   * Relevant nodes per studio slot + auto-detection + saved .map.json of a workflow.
   * Live: GET /workflows/:id/analysis (falls back to a local analysis for older backends).
   */
  async analyzeWorkflow(id) {
    if (!this.isLive) {
      const graph = await mockBackend.getWorkflowGraph(id);
      return normalizeAnalysis({ ...analyzeGraph(graph), saved: await mockBackend.getMapping(id) });
    }
    const enc = encodeURIComponent(id);
    try {
      return normalizeAnalysis(await this.request(`/workflows/${enc}/analysis`));
    } catch {
      const graph = await this.request(`/workflows/${enc}`);
      let saved = null;
      try {
        saved = await this.request(`/workflows/${enc}/mapping`);
      } catch {
        /* no .map.json yet */
      }
      return normalizeAnalysis({ ...analyzeGraph(graph), saved });
    }
  }

  /** POST /workflows/map → writes <workflow>.map.json next to the workflow. */
  async saveMapping(id, mapping) {
    if (!this.isLive) return mockBackend.saveMapping(id, mapping);
    return this.request("/workflows/map", { method: "POST", json: { workflow_id: id, mapping } });
  }

  /** Imports a ComfyUI API-format JSON into the folder of `mode` and returns its analysis. */
  async importWorkflow(file, mode) {
    if (!this.isLive) return mockBackend.importWorkflow(file, mode);
    const form = new FormData();
    form.append("file", file);
    if (mode) form.append("mode", toFolderMode(mode));
    const w = await this.request("/workflows", { method: "POST", body: form, timeout: 30000 });
    return { ...normalizeWorkflow(w), analysis: w.analysis ? normalizeAnalysis(w.analysis) : undefined };
  }

  /* ---------------- AI Director ---------------- */
  async getDirectorConfig() {
    if (!this.isLive) return mockBackend.getDirectorConfig();
    return this.request("/director/config");
  }

  async saveDirectorConfig(cfg) {
    if (!this.isLive) return mockBackend.saveDirectorConfig(cfg);
    return this.request("/director/config", { method: "POST", json: cfg });
  }

  async testDirector(cfg) {
    if (!this.isLive) return mockBackend.testDirector(cfg);
    return this.request("/director/test", { method: "POST", json: cfg, timeout: 20000 });
  }

  async listDirectorModels(cfg) {
    if (!this.isLive) return { models: FALLBACK_MODELS[cfg?.preset] ?? [], count: 0 };
    return this.request("/director/models", { method: "POST", json: cfg, timeout: 20000 });
  }

  async directorExpand(params) {
    if (!this.isLive) return mockBackend.directorExpand(params);
    return this.request("/director/expand", {
      method: "POST",
      json: { idea: params.idea, num_segments: params.numSegments, mode: params.mode, style_hint: params.styleHint ?? "" },
      timeout: 120000,
    });
  }

  async stitch(clips) {
    if (!this.isLive) return mockBackend.stitch(clips);
    const raw = await this.request("/stitch", { method: "POST", json: { clip_ids: clips.map((c) => c.id) }, timeout: 180000 });
    return { ...normalizeClip({ ...raw, stitched: true }, this.baseUrl), stitched: true };
  }

  /**
   * Starts a render and streams progress / previews.
   * @returns {{ promise: Promise<Clip>, cancel: () => void }}
   */
  runJob(params, handlers = {}) {
    if (!this.isLive) return mockBackend.runJob(params, handlers);

    let jobId = null;
    let cancelled = false;
    let lastClip = null;
    let finish = () => {};
    let fail = () => {};

    const promise = new Promise((resolve, reject) => {
      const offs = [];
      let poll = null;
      const cleanup = () => {
        offs.forEach((f) => f());
        clearInterval(poll);
        if (this.currentJobId === jobId) this.currentJobId = null;
      };
      finish = (clip) => {
        cleanup();
        resolve(clip);
      };
      fail = (err) => {
        cleanup();
        reject(err);
      };

      (async () => {
        try {
          const res = await this.request("/generate", { method: "POST", body: buildForm(params), timeout: 60000 });
          jobId = String(res.job_id ?? res.prompt_id ?? res.id);
          if (cancelled) return this.cancelJob(jobId);
          this.currentJobId = jobId;
          const mine = (e) => !e.jobId || e.jobId === jobId;

          offs.push(this.on("progress", (e) => mine(e) && handlers.onProgress?.(e)));
          offs.push(this.on("preview", (e) => mine(e) && handlers.onPreview?.(e.url)));
          offs.push(
            this.on("clip", (e) => {
              if (!mine(e) || !e.clip) return;
              lastClip = e.clip;
              handlers.onClip?.(e.clip);
            }),
          );
          offs.push(this.on("done", (e) => mine(e) && finish(e.clip ?? lastClip)));
          offs.push(this.on("error", (e) => mine(e) && fail(new Error(e.message))));

          // REST fallback when the socket is down
          poll = setInterval(async () => {
            if (this.socketOpen) return;
            try {
              const j = await this.request(`/jobs/${encodeURIComponent(jobId)}`, { timeout: 4000 });
              handlers.onProgress?.({
                jobId,
                step: j.step ?? 0,
                total: j.total ?? 1,
                stage: j.stage ?? "sample",
                segment: j.segment,
                segments: j.segments,
                completed: j.completed,
              });
              if (j.clip && j.clip.id !== lastClip?.id) {
                lastClip = normalizeClip(j.clip, this.baseUrl);
                handlers.onClip?.(lastClip);
              }
              if (j.status === "done") finish(lastClip);
              if (j.status === "error") fail(new Error(j.error ?? "Erreur"));
              if (j.status === "cancelled") fail(new Error("cancelled"));
            } catch {
              /* transient */
            }
          }, 1500);
        } catch (e) {
          fail(e);
        }
      })();
    });

    return {
      get jobId() {
        return jobId;
      },
      promise,
      cancel: () => {
        if (cancelled) return;
        cancelled = true;
        if (jobId) this.cancelJob(jobId);
        fail(new Error("cancelled"));
      },
    };
  }

  cancelJob(id) {
    return this.request(`/jobs/${encodeURIComponent(id)}/cancel`, { method: "POST", timeout: 5000 }).catch(() => {});
  }
}

function buildForm(p) {
  const form = new FormData();
  const payload = {
    workflow_id: p.workflowId,
    mode: p.parentClip ? "extend" : p.mode,
    origin_mode: p.mode,
    prompt: p.prompt,
    ratio: p.ratio,
    resolution: p.resolution,
    width: p.width,
    height: p.height,
    seed: p.seed,
    seed_locked: !!p.seedLocked,
    duration: p.duration ?? 5,
    fps: 24,
    segment_index: p.segmentIndex,
    segment_total: p.segmentTotal,
    storyboard: Array.isArray(p.storyboard) ? p.storyboard : null,
    extend_from: p.parentClip?.id ?? null,
    source_clip_id: p.sourceVideo?.clipId ?? null,
    start_frame_clip_id: p.startFrame?.clipId ?? null,
  };
  form.append("payload", JSON.stringify(payload));
  const attach = (name, asset) => asset?.file && form.append(name, asset.file, asset.name);
  attach("start_frame", p.startFrame);
  attach("end_frame", p.endFrame);
  attach("source_video", p.sourceVideo);
  (p.refs || []).forEach((r, i) => attach(`reference_${i}`, r));
  return form;
}

export const api = new ApiService();
