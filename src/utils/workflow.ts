import type {
  Mode,
  NodeOption,
  SlotId,
  WorkflowAnalysis,
  WorkflowMapping,
  WorkflowNode,
} from "../types";

/* ------------------------------------------------------------------ *
 * ComfyUI API-format graph helpers.
 * Mirrors the backend (server.py → analyze_graph / auto_map) so the
 * Preview/Mock mode behaves exactly like the real thing.
 * ------------------------------------------------------------------ */

export const SLOT_IDS: SlotId[] = ["prompt", "size", "frames", "seed", "start", "endref"];

const PROMPT_KEYS = ["text", "prompt", "text_g", "caption", "positive_prompt"];
const FRAME_KEYS = ["length", "num_frames", "frames", "frame_count", "video_frames"];
const SEED_KEYS = ["seed", "noise_seed"];

type Raw = Record<string, any>;

const isLink = (v: unknown) => Array.isArray(v) && v.length === 2 && typeof v[1] === "number";
const isNum = (v: unknown) => typeof v === "number" && Number.isFinite(v);

const sortKey = (id: string): [number, number, string] => (/^\d+$/.test(id) ? [0, Number(id), id] : [1, 0, id]);
const byId = (a: string, b: string) => {
  const [a0, a1, a2] = sortKey(a);
  const [b0, b1, b2] = sortKey(b);
  return a0 - b0 || a1 - b1 || a2.localeCompare(b2);
};

/** "ok" = API format · "ui" = exported from the graph editor (not usable) · "invalid" */
export function checkGraph(json: unknown): "ok" | "ui" | "invalid" {
  if (!json || typeof json !== "object" || Array.isArray(json)) return "invalid";
  const root = json as Raw;
  if (Array.isArray(root.nodes)) return "ui";
  const hasNode = Object.values(root).some((n) => n && typeof n === "object" && "class_type" in (n as Raw));
  return hasNode ? "ok" : "invalid";
}

/** Flat list of nodes with their *editable* (non-link) inputs. */
export function parseGraph(json: unknown): WorkflowNode[] {
  if (checkGraph(json) !== "ok") return [];
  const root = json as Raw;
  return Object.keys(root)
    .filter((id) => root[id] && typeof root[id] === "object" && root[id].class_type)
    .sort(byId)
    .map((id) => {
      const n = root[id];
      return {
        id,
        type: String(n.class_type),
        title: String(n._meta?.title ?? n.class_type),
        inputs: Object.entries(n.inputs ?? {})
          .filter(([, v]) => !isLink(v))
          .map(([name, value]) => ({ name, value })),
      };
    });
}

const val = (n: WorkflowNode, name: string) => n.inputs.find((i) => i.name === name)?.value;
const has = (n: WorkflowNode, name: string) => n.inputs.some((i) => i.name === name);

function short(v: unknown, limit = 24) {
  const t = String(v).replace(/\s+/g, " ").trim();
  return t.length <= limit ? t : `${t.slice(0, limit - 1)}…`;
}

/** Nodes (and inputs) that are relevant for each of the 6 studio slots. */
export function buildOptions(nodes: WorkflowNode[]): Record<SlotId, NodeOption[]> {
  const out: Record<SlotId, NodeOption[]> = { prompt: [], size: [], frames: [], seed: [], start: [], endref: [] };

  for (const n of nodes) {
    const add = (slot: SlotId, input: string, value?: string) =>
      out[slot].push({ node: n.id, input, type: n.type, title: n.title, value: value ?? short(val(n, input)) });

    for (const key of PROMPT_KEYS) if (typeof val(n, key) === "string") add("prompt", key);
    if (typeof val(n, "value") === "string" && /String|Prompt|Text/.test(n.type)) add("prompt", "value");

    if (isNum(val(n, "width")) && isNum(val(n, "height"))) add("size", "width", `${val(n, "width")}×${val(n, "height")}`);
    for (const key of FRAME_KEYS) if (isNum(val(n, key))) add("frames", key);
    for (const key of SEED_KEYS) if (isNum(val(n, key))) add("seed", key);

    if (/LoadImage/.test(n.type) && typeof val(n, "image") === "string") {
      add("start", "image");
      add("endref", "image");
    }
  }
  return out;
}

/** Heuristic auto-mapping of studio parameters to workflow node inputs. */
export function autoMap(nodes: WorkflowNode[]): WorkflowMapping {
  const map: WorkflowMapping = {};
  const title = (n: WorkflowNode) => n.title.toLowerCase();

  // prompts
  const texts = nodes.filter((n) => /TextEncode/.test(n.type) && has(n, "text"));
  const negatives = texts.filter((n) => title(n).includes("neg") || n.type.toLowerCase().includes("neg"));
  const positives = texts.filter((n) => !negatives.includes(n));
  if (positives.length) map.prompt = { node: positives[0].id, input: "text" };
  if (negatives.length) map.negative = { node: negatives[0].id, input: "text" };
  if (!map.prompt) {
    // prompt saisi ailleurs (nœud String/Primitive relié au CLIPTextEncode, champ « prompt »…)
    const fb = buildOptions(nodes).prompt.find((o) => !/neg/i.test(o.title + o.type));
    if (fb) map.prompt = { node: fb.node, input: fb.input };
  }

  // seed
  const seedNode =
    nodes.find((n) => /KSampler|RandomNoise/.test(n.type) && (has(n, "seed") || has(n, "noise_seed"))) ??
    nodes.find((n) => has(n, "seed") || has(n, "noise_seed"));
  if (seedNode) map.seed = { node: seedNode.id, input: has(seedNode, "seed") ? "seed" : "noise_seed" };

  // size / frames: prefer latent-like nodes
  const sized = nodes.filter((n) => has(n, "width") && has(n, "height"));
  const latent = sized.find((n) => /Latent|ImageToVideo|Video/.test(n.type)) ?? sized[0];
  if (latent) {
    map.width = { node: latent.id, input: "width" };
    map.height = { node: latent.id, input: "height" };
    const f = FRAME_KEYS.find((k) => isNum(val(latent, k)));
    if (f) map.frames = { node: latent.id, input: f };
  }
  if (!map.frames) {
    const n = nodes.find((x) => FRAME_KEYS.some((k) => isNum(val(x, k))));
    const k = n && FRAME_KEYS.find((key) => isNum(val(n, key)));
    if (n && k) map.frames = { node: n.id, input: k };
  }

  // media
  const images = nodes.filter((n) => /LoadImage/.test(n.type) && typeof val(n, "image") === "string");
  const t = (n: WorkflowNode) => title(n);
  const start = images.find((n) => /start|first/.test(t(n))) ?? images[0];
  const end = images.find((n) => n !== start && /end|last/.test(t(n))) ?? images.find((n) => n !== start && !/ref/.test(t(n)));
  const ref = images.find((n) => n !== start && n !== end && /ref/.test(t(n))) ?? images.find((n) => n !== start && n !== end);
  if (start) map.start_frame = { node: start.id, input: "image" };
  if (end) map.end_frame = { node: end.id, input: "image" };
  if (ref) map.reference = { node: ref.id, input: "image" };

  const vid = nodes.find((n) => /LoadVideo|^VHS_Load/.test(n.type) && n.inputs.length);
  if (vid) map.source_video = { node: vid.id, input: has(vid, "video") ? "video" : vid.inputs[0].name };

  return map;
}

/** Full analysis of a workflow graph: relevant options per slot + auto-detection. */
export function analyzeGraph(json: unknown): Pick<WorkflowAnalysis, "nodes" | "options" | "auto"> {
  const nodes = parseGraph(json);
  return { nodes: nodes.length, options: buildOptions(nodes), auto: autoMap(nodes) };
}

/* ------------------------------------------------------------------ *
 * mapping ⇄ slots
 * ------------------------------------------------------------------ */

export type SlotValues = Record<SlotId, string>;

export const EMPTY_SLOTS: SlotValues = { prompt: "", size: "", frames: "", seed: "", start: "", endref: "" };

export const optionKey = (node: string, input: string) => `${node}::${input}`;

/** What actually runs: auto-detection overridden by the saved .map.json (null = disabled). */
export function effectiveMapping(auto: WorkflowMapping, saved: WorkflowMapping | null): WorkflowMapping {
  const out: WorkflowMapping = { ...auto };
  for (const [k, v] of Object.entries(saved ?? {})) {
    if (v == null) delete out[k as keyof WorkflowMapping];
    else out[k as keyof WorkflowMapping] = v;
  }
  return out;
}

/** Converts a mapping into the 6 slot selections (only keeping valid options). */
export function mappingToSlots(m: WorkflowMapping, mode: Mode, options: Record<SlotId, NodeOption[]>): SlotValues {
  const pick = (slot: SlotId, t?: { node: string; input: string } | null) => {
    if (!t) return "";
    const key = optionKey(String(t.node), t.input);
    return options[slot].some((o) => optionKey(o.node, o.input) === key) ? key : "";
  };
  const endref = mode === "refs" ? (m.reference ?? m.end_frame) : (m.end_frame ?? m.reference);
  return {
    prompt: pick("prompt", m.prompt),
    size: pick("size", m.width ? { node: m.width.node, input: "width" } : null),
    frames: pick("frames", m.frames),
    seed: pick("seed", m.seed),
    start: pick("start", m.start_frame),
    endref: pick("endref", endref),
  };
}

const target = (key: string) => {
  if (!key) return null;
  const [node, input] = key.split("::");
  return { node, input };
};

/** Converts slot selections into the mapping saved to the .map.json (cleared slot → null). */
export function slotsToMapping(slots: SlotValues, mode: Mode): WorkflowMapping {
  const size = target(slots.size);
  const out: WorkflowMapping = {
    prompt: target(slots.prompt),
    width: size ? { node: size.node, input: "width" } : null,
    height: size ? { node: size.node, input: "height" } : null,
    frames: target(slots.frames),
    seed: target(slots.seed),
    start_frame: target(slots.start),
  };
  out[mode === "refs" ? "reference" : "end_frame"] = target(slots.endref);
  return out;
}
