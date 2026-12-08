import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Boxes,
  FileJson,
  Flag,
  Link2,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Save,
  Scaling,
  Timer,
  Type,
  Upload,
  WandSparkles,
  Workflow,
  Dices,
  FolderOpen,
  type LucideIcon,
} from "lucide-react";
import { api } from "../../services/apiService";
import type { ImportedWorkflow, Mode, SlotId, WorkflowAnalysis, WorkflowInfo } from "../../types";
import { MODES, MODE_BY_ID } from "../../constants";
import {
  EMPTY_SLOTS,
  SLOT_IDS,
  effectiveMapping,
  mappingToSlots,
  slotsToMapping,
  type SlotValues,
} from "../../utils/workflow";
import { cn } from "../../utils/cn";
import { Modal } from "../ui/Modal";
import { IconButton } from "../ui/IconButton";
import { Tip } from "../ui/Tip";
import { ModeTiles } from "./ModeTiles";
import { NodeSelect } from "./NodeSelect";

interface Props {
  workflows: WorkflowInfo[];
  initialId: string;
  onClose: () => void;
  /** called after an import / save so the studio reloads its workflow list */
  onChanged: () => Promise<void> | void;
  toast: (kind: "ok" | "error" | "info", message: string) => void;
}

/** The 6 standard studio slots */
const SLOT_DEFS: { id: SlotId; label: string; tip: string; icon: LucideIcon }[] = [
  { id: "prompt", label: "Prompt", tip: "Prompt positif", icon: Type },
  { id: "size", label: "Largeur / Hauteur", tip: "Largeur et hauteur de la vidéo", icon: Scaling },
  { id: "frames", label: "Durée · Frames", tip: "Nombre de frames", icon: Timer },
  { id: "seed", label: "Seed", tip: "Seed aléatoire", icon: Dices },
  { id: "start", label: "Image Start", tip: "Première image (Start Frame)", icon: Play },
  { id: "endref", label: "Image End / Ref", tip: "Dernière image (End) ou référence", icon: Flag },
];

const isJsonFile = (f: File) => /\.json$/i.test(f.name) || f.type === "application/json";
const message = (e: unknown) => (e instanceof Error ? e.message : "Erreur").slice(0, 140);

function Connector({ on }: { on: boolean }) {
  return (
    <div className="relative mx-1 h-px">
      <span
        className={cn(
          "absolute inset-x-0 top-0 h-px transition-all duration-300",
          on ? "bg-[#D2FF00]/70 shadow-[0_0_10px_rgba(210,255,0,0.7)]" : "bg-white/10",
        )}
      />
      <span className={cn("absolute -left-0.5 -top-[3px] h-[7px] w-[7px] rounded-full transition-colors duration-300", on ? "bg-[#D2FF00]" : "bg-white/15")} />
      <span className={cn("absolute -right-0.5 -top-[3px] h-[7px] w-[7px] rounded-full transition-colors duration-300", on ? "bg-[#D2FF00]" : "bg-white/15")} />
    </div>
  );
}

export function WorkflowMapper({ workflows, initialId, onClose, onChanged, toast }: Props) {
  const initial = workflows.find((w) => w.id === initialId);

  const [mode, setMode] = useState<Mode>(initial?.mode ?? initial?.modes[0] ?? "t2v");
  const [selId, setSelId] = useState(initial?.id ?? "");
  const [analysis, setAnalysis] = useState<WorkflowAnalysis | null>(null);
  const [slots, setSlots] = useState<SlotValues>(EMPTY_SLOTS);
  const [baseline, setBaseline] = useState<SlotValues>(EMPTY_SLOTS);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState<Mode | null>(null);
  const [dragging, setDragging] = useState(false);
  const [paneOver, setPaneOver] = useState(false);
  const [flash, setFlash] = useState<SlotId[]>([]);
  const [reload, setReload] = useState(0);

  const fileRef = useRef<HTMLInputElement>(null);
  const modeRef = useRef(mode);
  const prefetched = useRef<{ id: string; analysis: WorkflowAnalysis } | null>(null);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  /* ---------------- analysis loading ---------------- */
  const applyAnalysis = useCallback((a: WorkflowAnalysis) => {
    const next = mappingToSlots(effectiveMapping(a.auto, a.saved), modeRef.current, a.options);
    setAnalysis(a);
    setSlots(next);
    setBaseline(next);
    setFailed(false);
  }, []);

  useEffect(() => {
    if (!selId) {
      setAnalysis(null);
      setSlots(EMPTY_SLOTS);
      setBaseline(EMPTY_SLOTS);
      setFailed(false);
      return;
    }
    const pre = prefetched.current;
    if (pre && pre.id === selId) {
      prefetched.current = null;
      applyAnalysis(pre.analysis);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    api
      .analyzeWorkflow(selId)
      .then((a) => !cancelled && applyAnalysis(a))
      .catch(() => {
        if (cancelled) return;
        setAnalysis(null);
        setFailed(true);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [selId, reload, applyAnalysis]);

  /* ---------------- drag awareness (+ never let the browser open a dropped file) ---------------- */
  useEffect(() => {
    let depth = 0;
    const files = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!files(e)) return;
      depth += 1;
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!files(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0 || !e.relatedTarget) {
        depth = 0;
        setDragging(false);
      }
    };
    const over = (e: DragEvent) => files(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (files(e)) e.preventDefault();
      depth = 0;
      setDragging(false);
    };
    // capture phase: a drop handled (and stopped) by a React target must still reset the state
    window.addEventListener("dragenter", enter, true);
    window.addEventListener("dragleave", leave, true);
    window.addEventListener("dragover", over, true);
    window.addEventListener("drop", drop, true);
    return () => {
      window.removeEventListener("dragenter", enter, true);
      window.removeEventListener("dragleave", leave, true);
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("drop", drop, true);
    };
  }, []);

  /* ---------------- derived ---------------- */
  const counts = useMemo(() => {
    const c = Object.fromEntries(MODES.map((m) => [m.id, 0])) as Record<Mode, number>;
    for (const w of workflows) {
      const m = w.mode ?? w.modes[0];
      if (m in c) c[m] += 1;
    }
    return c;
  }, [workflows]);

  const inMode = useMemo(() => workflows.filter((w) => (w.mode ?? w.modes[0]) === mode), [workflows, mode]);
  const recommended = useMemo(
    () => (analysis ? mappingToSlots(analysis.auto, mode, analysis.options) : EMPTY_SLOTS),
    [analysis, mode],
  );

  const mapped = SLOT_IDS.filter((id) => slots[id]).length;
  const changed = SLOT_IDS.some((id) => slots[id] !== baseline[id]);
  const hasFile = !!analysis?.saved;
  const unsaved = !!analysis && (changed || !hasFile);

  /* ---------------- actions ---------------- */
  const selectMode = (m: Mode) => {
    setMode(m);
    modeRef.current = m;
    const first = workflows.find((w) => (w.mode ?? w.modes[0]) === m);
    setSelId(first?.id ?? "");
  };

  const importFiles = async (target: Mode, files: File[]) => {
    const jsons = files.filter(isJsonFile);
    if (!jsons.length) return toast("error", "Dépose un fichier .json");
    setImporting(target);
    let last: ImportedWorkflow | null = null;
    let ok = 0;
    for (const file of jsons) {
      try {
        last = await api.importWorkflow(file, target);
        ok += 1;
      } catch (e) {
        toast("error", message(e));
      }
    }
    setImporting(null);
    if (!last) return;
    toast("ok", ok > 1 ? `${ok} workflows importés` : `${last.name} importé · ${MODE_BY_ID[target].label}`);
    await onChanged();
    setMode(target);
    modeRef.current = target;
    if (last.analysis) prefetched.current = { id: last.id, analysis: last.analysis };
    setSelId(last.id);
    setReload((n) => n + 1);
  };

  const autoDetect = () => {
    if (!analysis) return;
    const next = mappingToSlots(analysis.auto, mode, analysis.options);
    const diff = SLOT_IDS.filter((id) => next[id] !== slots[id]);
    if (!SLOT_IDS.some((id) => next[id])) return toast("info", "Aucun nœud reconnu");
    setSlots(next);
    setFlash(diff);
    window.setTimeout(() => setFlash([]), 900);
    if (!diff.length) toast("info", "Déjà à jour");
  };

  const save = async () => {
    if (!analysis || !selId) return;
    setSaving(true);
    try {
      const mapping = slotsToMapping(slots, mode);
      const res = await api.saveMapping(selId, mapping);
      setAnalysis({ ...analysis, saved: mapping });
      setBaseline(slots);
      toast("ok", `${res?.file ?? ".map.json"} enregistré`);
      await onChanged();
    } catch (e) {
      toast("error", message(e));
    } finally {
      setSaving(false);
    }
  };

  const current = workflows.find((w) => w.id === selId);
  const showEmpty = !selId && !loading;

  return (
    <Modal
      onClose={onClose}
      className="h-[min(690px,92vh)] w-[min(800px,96vw)]"
      icon={
        <>
          <Workflow size={16} className="text-[#D2FF00]" />
          <span className="font-display text-[11px] font-bold tracking-[0.32em] text-white">WORKFLOW MAPPER</span>
        </>
      }
      headerRight={
        typeof window !== "undefined" && window.falconDesktop ? (
          <IconButton
            label="Ouvrir le dossier des workflows"
            size="sm"
            side="bottom"
            onClick={() => window.falconDesktop?.openWorkflowsFolder()}
          >
            <FolderOpen size={16} />
          </IconButton>
        ) : undefined
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
        {/* 5 modes = 5 drop targets */}
        <ModeTiles mode={mode} counts={counts} importing={importing} dragging={dragging} onSelect={selectMode} onDropFiles={importFiles} />

        {/* workflows of the selected mode */}
        <div className="flex h-9 shrink-0 items-center gap-2">
          <div className="no-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
            {inMode.map((w) => {
              const sel = w.id === selId;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setSelId(w.id)}
                  className={cn(
                    "flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-[12.5px] font-medium transition-all animate-pop",
                    sel
                      ? "border-[#D2FF00]/50 bg-[#D2FF00]/10 text-[#D2FF00]"
                      : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-white",
                  )}
                >
                  <span className={cn("h-1.5 w-1.5 rounded-full", w.mapping ? "bg-[#D2FF00]" : "bg-white/20")} />
                  <span className="max-w-[190px] truncate">{w.name}</span>
                </button>
              );
            })}
          </div>
          <IconButton
            label={importing ? "Import…" : `Importer un .json · ${MODE_BY_ID[mode].label}`}
            size="sm"
            side="left"
            disabled={!!importing}
            onClick={() => fileRef.current?.click()}
            className="rounded-full border border-dashed border-white/20 hover:border-[#D2FF00]/60 hover:text-[#D2FF00]"
          >
            {importing ? <Loader2 size={15} className="animate-spin" /> : <Plus size={16} />}
          </IconButton>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            multiple
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length) importFiles(mode, files);
              e.target.value = "";
            }}
          />
        </div>

        {/* mapping editor */}
        <div
          className={cn(
            "relative min-h-0 flex-1 overflow-hidden rounded-2xl border transition-colors",
            paneOver ? "border-dashed border-[#D2FF00]/70 bg-[#D2FF00]/[0.06]" : "border-white/[0.06] bg-black/30",
          )}
          onDragOver={(e) => {
            if (!Array.from(e.dataTransfer.types).includes("Files")) return;
            e.preventDefault();
            setPaneOver(true);
          }}
          onDragLeave={() => setPaneOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setPaneOver(false);
            const files = Array.from(e.dataTransfer.files);
            if (files.length) importFiles(mode, files);
          }}
        >
          {showEmpty ? (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="group absolute inset-3 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/15 text-zinc-600 transition-colors hover:border-[#D2FF00]/50 hover:text-[#D2FF00]"
            >
              <span className={cn("relative flex h-16 w-16 items-center justify-center rounded-2xl bg-white/[0.04]", dragging && "animate-float text-[#D2FF00]")}>
                <FileJson size={28} />
                <Upload size={13} className="absolute -bottom-1 -right-1 rounded-full bg-zinc-900 p-0.5 text-[#D2FF00]" />
              </span>
              <span className="font-mono text-[11px]">.json → {MODE_BY_ID[mode].label}</span>
            </button>
          ) : loading ? (
            <div className="space-y-2 p-3">
              {SLOT_DEFS.map((s) => (
                <div key={s.id} className="h-12 animate-pulse rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          ) : failed || !analysis ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-zinc-600">
              <FileJson size={26} />
              <IconButton label="Réessayer" size="md" onClick={() => setReload((n) => n + 1)}>
                <RotateCcw size={17} />
              </IconButton>
            </div>
          ) : (
            <div className="thin-scroll h-full space-y-2 overflow-y-auto p-3">
              {SLOT_DEFS.map((slot) => {
                const Icon = slot.icon;
                const on = !!slots[slot.id];
                return (
                  <div
                    key={slot.id}
                    className={cn("grid grid-cols-[200px_48px_minmax(0,1fr)] items-center", flash.includes(slot.id) && "animate-pop")}
                  >
                    <Tip label={slot.tip} side="top" className="w-full">
                      <div className="flex h-12 w-full items-center gap-3 rounded-xl glass-soft px-3">
                        <span
                          className={cn(
                            "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors duration-300",
                            on ? "bg-[#D2FF00]/15 text-[#D2FF00]" : "bg-white/5 text-zinc-500",
                          )}
                        >
                          <Icon size={16} />
                        </span>
                        <span className={cn("truncate text-[13px] transition-colors", on ? "text-zinc-100" : "text-zinc-400")}>{slot.label}</span>
                      </div>
                    </Tip>
                    <Connector on={on} />
                    <NodeSelect
                      label={slot.tip}
                      options={analysis.options[slot.id]}
                      value={slots[slot.id]}
                      recommended={recommended[slot.id]}
                      onChange={(key) => setSlots((s) => ({ ...s, [slot.id]: key }))}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* footer */}
      <div className="flex h-16 shrink-0 items-center justify-between border-t border-white/[0.07] px-4">
        <div className="flex items-center gap-4 font-mono text-[11px] text-zinc-500">
          <Tip label="Nœuds dans le JSON" side="top">
            <span className="flex items-center gap-1.5">
              <Boxes size={13} /> {analysis?.nodes ?? current?.nodes ?? 0}
            </span>
          </Tip>
          <Tip label="Champs liés" side="top">
            <span className={cn("flex items-center gap-1.5", mapped === SLOT_IDS.length && "text-[#D2FF00]")}>
              <Link2 size={13} /> {mapped}/{SLOT_IDS.length}
            </span>
          </Tip>
          <Tip label={hasFile ? "Fichier .map.json présent" : "Pas encore de .map.json"} side="top">
            <span className="flex items-center">
              <FileJson size={13} className={hasFile ? "text-[#D2FF00]" : undefined} />
            </span>
          </Tip>
        </div>

        <div className="flex items-center gap-2">
          {changed && (
            <IconButton label="Annuler les changements" size="sm" onClick={() => setSlots(baseline)} className="animate-pop">
              <RotateCcw size={15} />
            </IconButton>
          )}
          <button
            type="button"
            onClick={autoDetect}
            disabled={!analysis}
            className="flex h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-4 text-[13px] font-medium text-zinc-200 transition-all hover:bg-white/10 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <WandSparkles size={15} className="text-[#D2FF00]" />
            Auto-Detect
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!analysis || saving}
            className="relative flex h-10 items-center gap-2 rounded-full bg-[#D2FF00] px-5 font-display text-[13px] font-bold tracking-wide text-black shadow-[0_0_26px_-6px_rgba(210,255,0,0.6)] transition-all hover:brightness-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} strokeWidth={2.4} />}
            Save
            {unsaved && !saving && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-zinc-900 bg-amber-400" />}
          </button>
        </div>
      </div>
    </Modal>
  );
}
