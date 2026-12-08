import { useRef, useState } from "react";
import { Check, ChevronUp, Dices, Layers, Lock, Square, Workflow, Zap } from "lucide-react";
import type { Composer, JobState, Ratio, WorkflowInfo } from "../../types";
import { MODE_BY_ID, RATIOS, RATIO_VALUE, RESOLUTIONS, SEGMENT_OPTIONS, SEGMENT_SECONDS } from "../../constants";
import { cn } from "../../utils/cn";
import { useClickOutside } from "../../hooks/useClickOutside";
import { IconButton } from "../ui/IconButton";
import { ProgressRing } from "../ui/ProgressRing";
import { Tip } from "../ui/Tip";

const pill =
  "flex h-9 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/10 hover:text-white";

function RatioGlyph({ ratio, size = 14 }: { ratio: Ratio; size?: number }) {
  const r = RATIO_VALUE[ratio];
  const w = r >= 1 ? size : size * r;
  const h = r >= 1 ? size / r : size;
  return <span className="inline-block rounded-[3px] border-[1.5px] border-current" style={{ width: w, height: h }} />;
}

/* ---------------- Workflow ---------------- */
function WorkflowPicker({ composer, workflows, onOpenMapper }: { composer: Composer; workflows: WorkflowInfo[]; onOpenMapper: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  const current = workflows.find((w) => w.id === composer.workflowId);

  return (
    <div ref={ref} className="relative">
      <Tip label="Workflow" side="top" disabled={open}>
        <button className={cn(pill, open && "bg-white/10 text-white")} onClick={() => setOpen((o) => !o)}>
          <Workflow size={14} className="text-[#D2FF00]" />
          <span className={cn("max-w-[112px] truncate", !workflows.length && "text-amber-400/80")}>
            {current?.name ?? (workflows.length ? "—" : "Aucun workflow")}
          </span>
          <ChevronUp size={12} className={cn("text-zinc-500 transition-transform", !open && "rotate-180")} />
        </button>
      </Tip>
      {open && (
        <div className="absolute bottom-full left-0 z-50 mb-2 w-64 rounded-2xl glass glass-pop p-1.5 animate-pop">
          {workflows.length === 0 ? (
            <div className="p-2 text-center">
              <p className="text-[11px] font-semibold text-zinc-200">Aucun workflow importé</p>
              <p className="mt-1 text-[10px] leading-relaxed text-zinc-500">
                Falcon Studio n'importe pas automatiquement les workflows de ComfyUI. Exportez un graph depuis ComfyUI avec « Save (API Format) », puis importez le .json ici.
              </p>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenMapper();
                }}
                className="mt-2.5 w-full rounded-xl bg-[#D2FF00] px-3 py-2 text-[11px] font-bold text-black transition hover:brightness-110"
              >
                Ouvrir le Workflow Mapper
              </button>
            </div>
          ) : (
            workflows.map((w) => {
            const ok = w.modes.includes(composer.mode);
            const sel = w.id === composer.workflowId;
            return (
              <button
                key={w.id}
                disabled={!ok}
                onClick={() => {
                  composer.setWorkflowId(w.id);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                  ok ? "hover:bg-white/10" : "cursor-not-allowed opacity-35",
                  sel && "bg-white/[0.07]",
                )}
              >
                <span className={cn("flex-1 truncate", sel ? "text-white" : "text-zinc-300")}>{w.name}</span>
                <span className="flex items-center gap-1">
                  {w.modes.map((m) => {
                    const Icon = MODE_BY_ID[m].icon;
                    return <Icon key={m} size={11} className={m === composer.mode ? "text-[#D2FF00]" : "text-zinc-600"} />;
                  })}
                </span>
                <Check size={13} className={cn("text-[#D2FF00]", sel ? "opacity-100" : "opacity-0")} />
              </button>
            );
            })
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Ratio ---------------- */
function RatioPicker({ composer }: { composer: Composer }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  return (
    <div ref={ref} className="relative">
      <Tip label="Ratio" side="top" disabled={open}>
        <button className={cn(pill, open && "bg-white/10 text-white")} onClick={() => setOpen((o) => !o)}>
          <span className="flex h-4 w-4 items-center justify-center text-[#D2FF00]">
            <RatioGlyph ratio={composer.ratio} />
          </span>
          <span className="font-mono text-[11px]">{composer.ratio}</span>
        </button>
      </Tip>
      {open && (
        <div className="absolute bottom-full left-0 z-50 mb-2 flex gap-1 rounded-2xl glass glass-pop p-1.5 animate-pop">
          {RATIOS.map((r) => (
            <button
              key={r}
              onClick={() => {
                composer.setRatio(r);
                setOpen(false);
              }}
              className={cn(
                "flex h-14 w-14 flex-col items-center justify-center gap-1.5 rounded-xl text-[10px] transition-colors",
                composer.ratio === r ? "bg-[#D2FF00] text-black" : "text-zinc-300 hover:bg-white/10",
              )}
            >
              <RatioGlyph ratio={r} size={18} />
              <span className="font-mono">{r}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Segmented mini control ---------------- */
function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  render,
  disabled,
}: {
  options: T[];
  value: T;
  onChange: (v: T) => void;
  render: (v: T) => string;
  disabled?: boolean;
}) {
  return (
    <div className={cn("flex items-center gap-0.5", disabled && "pointer-events-none opacity-40")}>
      {options.map((o) => (
        <button
          key={String(o)}
          onClick={() => onChange(o)}
          className={cn(
            "h-6 rounded-full px-2 font-mono text-[11px] transition-all",
            value === o ? "bg-[#D2FF00] font-semibold text-black" : "text-zinc-400 hover:text-white",
          )}
        >
          {render(o)}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Params bar ---------------- */
interface ParamsBarProps {
  composer: Composer;
  workflows: WorkflowInfo[];
  job: JobState | null;
  onGenerate: () => void;
  onCancel: () => void;
  onOpenMapper: () => void;
}

export function ParamsBar({ composer: c, workflows, job, onGenerate, onCancel, onOpenMapper }: ParamsBarProps) {
  const busy = !!job;
  const pct = job ? Math.round(job.progress * 100) : 0;
  const segDisabled = c.mode === "edit";

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <WorkflowPicker composer={c} workflows={workflows} onOpenMapper={onOpenMapper} />
      <RatioPicker composer={c} />

      <Tip label="Résolution" side="top">
        <div className="flex h-9 items-center rounded-full border border-white/10 bg-white/[0.05] px-1.5">
          <Segmented options={RESOLUTIONS} value={c.resolution} onChange={c.setResolution} render={(v) => v} />
        </div>
      </Tip>

      <Tip label={`Segments · ${SEGMENT_SECONDS}s chacun`} side="top">
        <div className="flex h-9 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] pl-3 pr-1.5">
          <Layers size={14} className="text-[#D2FF00]" />
          <Segmented
            options={SEGMENT_OPTIONS}
            value={segDisabled ? 1 : c.segments}
            onChange={c.setSegments}
            render={(v) => `${v}×`}
            disabled={segDisabled}
          />
        </div>
      </Tip>

      <div className="flex h-9 items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.05] pl-1 pr-3">
        <IconButton
          label={c.seedLocked ? "Seed verrouillée" : "Seed aléatoire"}
          size="xs"
          className="rounded-full"
          active={c.seedLocked}
          onClick={() => c.setSeedLocked(!c.seedLocked)}
        >
          {c.seedLocked ? <Lock size={13} /> : <Dices size={14} />}
        </IconButton>
        <input
          className={cn(
            "seed-input w-[84px] bg-transparent px-1.5 font-mono text-[11px] tabular-nums outline-none transition-colors",
            c.seedLocked ? "text-white" : "text-zinc-500",
          )}
          inputMode="numeric"
          value={c.seed}
          aria-label="Seed"
          onChange={(e) => {
            const n = Number(e.target.value.replace(/\D/g, "").slice(0, 10));
            c.setSeed(Math.min(n, 2_147_483_647));
            c.setSeedLocked(true);
          }}
        />
      </div>

      <div className="flex-1" />

      <Tip label={busy ? "Annuler" : "Generate"} kbd={busy ? undefined : "↵"} side="top">
        <button
          onClick={busy ? onCancel : onGenerate}
          className={cn(
            "flex h-11 items-center gap-2 rounded-full pl-4 pr-5 font-display text-sm font-bold tracking-wide transition-all duration-200 active:scale-95",
            busy
              ? "border border-[#D2FF00]/40 bg-zinc-900 text-white hover:border-red-400/60"
              : "bg-[#D2FF00] text-black shadow-[0_0_30px_-4px_rgba(210,255,0,0.55)] hover:shadow-[0_0_44px_-2px_rgba(210,255,0,0.8)] hover:brightness-105",
          )}
        >
          {busy ? (
            <>
              <ProgressRing value={job!.progress} size={22} stroke={2.5} glow={false}>
                <Square size={7} fill="currentColor" />
              </ProgressRing>
              <span className="font-mono text-[12px] tabular-nums">{pct}%</span>
            </>
          ) : (
            <>
              <Zap size={18} fill="currentColor" strokeWidth={1.5} />
              <span>Generate</span>
            </>
          )}
        </button>
      </Tip>
    </div>
  );
}
