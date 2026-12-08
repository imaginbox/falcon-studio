import { Film, Hourglass, Minimize2, Sparkles, Type, X, type LucideIcon } from "lucide-react";
import type { JobStage, JobState } from "../types";
import { RATIO_VALUE } from "../constants";
import { IconButton } from "./ui/IconButton";
import { ProgressRing } from "./ui/ProgressRing";
import { Tip } from "./ui/Tip";
import { cn } from "../utils/cn";

const STAGES: { id: JobStage; icon: LucideIcon; label: string }[] = [
  { id: "queue", icon: Hourglass, label: "File d'attente" },
  { id: "encode", icon: Type, label: "Encodage du prompt" },
  { id: "sample", icon: Sparkles, label: "Échantillonnage" },
  { id: "decode", icon: Film, label: "Décodage vidéo" },
];

export function StageSteps({ stage, compact }: { stage: JobStage; compact?: boolean }) {
  const idx = STAGES.findIndex((s) => s.id === stage);
  return (
    <div className="flex items-center gap-1">
      {STAGES.map((s, i) => {
        const Icon = s.icon;
        const on = i === idx;
        const done = i < idx;
        return (
          <Tip key={s.id} label={s.label} side="top">
            <span
              className={cn(
                "flex items-center justify-center rounded-full transition-all duration-300",
                compact ? "h-6 w-6" : "h-8 w-8",
                on && "bg-[#D2FF00] text-black shadow-[0_0_14px_rgba(210,255,0,0.45)]",
                done && "bg-white/10 text-[#D2FF00]",
                !on && !done && "text-zinc-600",
              )}
            >
              <Icon size={compact ? 12 : 14} className={on && s.id === "sample" ? "animate-pulse" : undefined} />
            </span>
          </Tip>
        );
      })}
    </div>
  );
}

export function SegmentDots({ job }: { job: JobState }) {
  if (job.segments <= 1) return null;
  return (
    <div className="flex items-center gap-1.5">
      {Array.from({ length: job.segments }).map((_, i) => (
        <span
          key={i}
          className={cn(
            "h-1.5 rounded-full transition-all duration-300",
            i < job.completed ? "w-4 bg-[#D2FF00]" : i === job.completed ? "w-6 bg-[#D2FF00]/60 animate-pulse" : "w-3 bg-white/15",
          )}
        />
      ))}
    </div>
  );
}

interface Props {
  job: JobState;
  collapsed: boolean;
  onCollapse: (v: boolean) => void;
  onCancel: () => void;
}

export function GenerationStage({ job, collapsed, onCollapse, onCancel }: Props) {
  const pct = Math.round(job.progress * 100);
  const segProgress = job.totalSteps ? job.step / job.totalSteps : 0;
  const r = RATIO_VALUE[job.ratio];

  if (collapsed) {
    return (
      <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full glass py-1.5 pl-1.5 pr-2 animate-pop">
        <Tip label="Agrandir" side="bottom">
          <button onClick={() => onCollapse(false)} className="rounded-full transition-transform hover:scale-105">
            <ProgressRing value={job.progress} size={34} stroke={2.5}>
              <span className="font-mono text-[9px] font-medium text-white">{pct}</span>
            </ProgressRing>
          </button>
        </Tip>
        <StageSteps stage={job.stage} compact />
        <SegmentDots job={job} />
        <IconButton label="Annuler" size="xs" side="bottom" onClick={onCancel} className="hover:bg-red-500/20 hover:text-red-300">
          <X size={14} />
        </IconButton>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 z-20 overflow-hidden animate-fade">
      <div className="absolute inset-0 overflow-hidden bg-[#070709]/80 backdrop-blur-md [mask-image:linear-gradient(to_bottom,#000_80%,transparent)]">
        {job.previewUrl && (
          <img
            src={job.previewUrl}
            alt=""
            className="absolute inset-0 h-full w-full scale-125 object-cover opacity-35 blur-3xl"
            draggable={false}
          />
        )}
      </div>

      <div className="absolute right-3 top-3 z-10">
        <IconButton label="Réduire" size="sm" side="left" onClick={() => onCollapse(true)}>
          <Minimize2 size={15} />
        </IconButton>
      </div>

      <div className="relative flex h-full w-full flex-col items-center justify-center gap-5 px-6">
        {/* Preview frame */}
        <div
          className="relative overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]"
          style={{ width: `min(70cqw, calc(46cqh * ${r}))`, aspectRatio: String(r) }}
        >
          {job.previewUrl ? (
            <img
              src={job.previewUrl}
              alt=""
              draggable={false}
              className="absolute inset-0 h-full w-full object-cover"
              style={{
                filter: `blur(${Math.max(0, (1 - segProgress) * 10).toFixed(1)}px) saturate(${(0.7 + segProgress * 0.5).toFixed(2)})`,
                transform: "scale(1.06)",
                transition: "filter 0.3s linear",
              }}
            />
          ) : (
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(210,255,0,0.08),transparent_55%),linear-gradient(135deg,#18181b,#09090b)]" />
          )}
          <div className="absolute inset-0 overflow-hidden">
            <div className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/[0.06] to-transparent animate-sweep" />
          </div>
          <div className="absolute inset-0 flex items-center justify-center bg-black/25">
            <div className="rounded-full bg-black/50 p-1 backdrop-blur-md">
              <ProgressRing value={job.progress} size={92} stroke={3}>
                <div className="flex items-baseline font-mono text-white">
                  <span className="text-2xl font-medium tabular-nums">{pct}</span>
                  <span className="ml-0.5 text-[10px] text-zinc-400">%</span>
                </div>
              </ProgressRing>
            </div>
          </div>
        </div>

        {/* HUD */}
        <div className="flex items-center gap-4 rounded-full glass px-3 py-1.5">
          <StageSteps stage={job.stage} />
          <span className="h-4 w-px bg-white/10" />
          {job.segments > 1 && (
            <span className="flex h-6 items-center rounded-full bg-[#D2FF00]/15 px-2 font-mono text-[11px] font-semibold text-[#D2FF00] animate-fade">
              {job.segment}/{job.segments}
            </span>
          )}
          <SegmentDots job={job} />
          {job.segments > 1 && <span className="h-4 w-px bg-white/10" />}
          <span className="min-w-[44px] text-center font-mono text-[11px] tabular-nums text-zinc-400">
            {job.stage === "queue" ? "···" : `${job.step}/${job.totalSteps}`}
          </span>
          <IconButton label="Annuler" size="sm" onClick={onCancel} className="hover:bg-red-500/20 hover:text-red-300">
            <X size={16} />
          </IconButton>
        </div>

        {/* Step-by-step previews */}
        <div className="flex h-10 items-center gap-1.5">
          {job.previews.slice(-9).map((p, i, arr) => (
            <img
              key={p.slice(-24) + i}
              src={p}
              alt=""
              draggable={false}
              className={cn(
                "h-9 rounded-md border object-cover transition-all duration-300 animate-pop",
                i === arr.length - 1 ? "border-[#D2FF00]/70 opacity-100" : "border-white/10 opacity-50",
              )}
              style={{ aspectRatio: String(r) }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
