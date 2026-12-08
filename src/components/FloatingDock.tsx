import { useEffect, useLayoutEffect, useRef } from "react";
import { Clapperboard, Clock, Loader2, Sparkles } from "lucide-react";
import type { Clip, Composer, JobState, WorkflowInfo } from "../types";
import { MODES, SEGMENT_SECONDS } from "../constants";
import { cn } from "../utils/cn";
import { Tip } from "./ui/Tip";
import { ModeZone } from "./dock/ModeZone";
import { ParamsBar } from "./dock/ParamsBar";

interface FloatingDockProps {
  composer: Composer;
  workflows: WorkflowInfo[];
  activeClip: Clip | null;
  clipLookup: (id: string) => Clip | undefined;
  job: JobState | null;
  invalid: { prompt: boolean; zone: boolean };
  focusNonce: number;
  directorBusy: boolean;
  hasStoryboard: boolean;
  onDirector: () => void;
  onGenerate: () => void;
  onCancel: () => void;
  onOpenMapper: () => void;
  onOpenScenario: () => void;
}

const PLACEHOLDERS: Record<string, string> = {
  t2v: "Décris ta scène…",
  frames: "Décris le mouvement entre les frames…",
  refs: "Décris la scène avec tes références…",
  edit: "Que veux-tu changer ?",
  extend: "Que se passe-t-il ensuite ?",
};

export function FloatingDock({ composer: c, workflows, activeClip, clipLookup, job, invalid, focusNonce, directorBusy, hasStoryboard, onDirector, onGenerate, onCancel, onOpenMapper, onOpenScenario }: FloatingDockProps) {
  const area = useRef<HTMLTextAreaElement>(null);

  // auto-extensible prompt
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [c.prompt, c.mode]);

  useEffect(() => {
    if (focusNonce > 0) area.current?.focus();
  }, [focusNonce]);

  const hasZone = c.mode !== "t2v";
  const totalSeconds = (c.mode === "edit" ? 1 : c.segments) * SEGMENT_SECONDS;

  return (
    <div className="w-full rounded-[28px] glass p-2.5 animate-rise">
      {/* Mode pills */}
      <div className="flex items-center justify-between pb-2">
        <div className="flex items-center gap-1 rounded-full bg-black/35 p-1">
          {MODES.map((m) => {
            const Icon = m.icon;
            const active = c.mode === m.id;
            return (
              <Tip key={m.id} label={m.tip} side="top" disabled={active}>
                <button
                  onClick={() => c.setMode(m.id)}
                  aria-label={m.label}
                  aria-pressed={active}
                  className={cn(
                    "flex h-8 items-center gap-1.5 rounded-full text-xs font-semibold transition-all duration-200",
                    active ? "bg-[#D2FF00] px-3.5 text-black shadow-[0_0_18px_-3px_rgba(210,255,0,0.55)]" : "w-9 justify-center text-zinc-400 hover:bg-white/10 hover:text-white",
                  )}
                >
                  <Icon size={15} />
                  {active && <span className="animate-fade">{m.label}</span>}
                </button>
              </Tip>
            );
          })}
        </div>

        <Tip label={`Durée totale · ${totalSeconds}s`} side="top">
          <span className="mr-1 flex items-center gap-1.5 rounded-full px-2 py-1 font-mono text-[11px] text-zinc-500">
            <Clock size={12} />
            {totalSeconds}s
          </span>
        </Tip>
      </div>

      {/* Dynamic zone + prompt */}
      <div className="flex items-center gap-3 rounded-2xl bg-black/30 p-2">
        {hasZone && (
          <>
            <div key={c.mode} className="animate-fade">
              <ModeZone composer={c} activeClip={activeClip} clipLookup={clipLookup} invalid={invalid.zone} />
            </div>
            <span className="h-10 w-px shrink-0 bg-white/10" />
          </>
        )}
        <div className="relative flex-1">
          <textarea
            ref={area}
            rows={1}
          value={c.prompt}
          onChange={(e) => c.setPrompt(e.target.value)}
          placeholder={PLACEHOLDERS[c.mode]}
          spellCheck={false}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!job) onGenerate();
            }
          }}
            className={cn(
              "max-h-[150px] min-h-[44px] w-full resize-none bg-transparent py-3 pl-2 pr-10 text-[14px] leading-snug text-zinc-100 outline-none placeholder:text-zinc-600",
              invalid.prompt && "animate-shake placeholder:text-red-400/70",
            )}
          />
          <Tip label="Scénario & scènes · agent scénariste" side="top">
            <button
              type="button"
              onClick={onOpenScenario}
              disabled={!!job}
              aria-label="Ouvrir le scénario"
              className="absolute right-9 top-3 flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 transition-all duration-200 active:scale-90 hover:bg-white/10 hover:text-[#D2FF00] disabled:opacity-50"
            >
              <Clapperboard size={14} />
            </button>
          </Tip>
          <Tip
            label={hasStoryboard ? "Storyboard actif - regenerer" : "AI Director - Developper l'idee"}
            side="top"
          >
            <button
              type="button"
              onClick={onDirector}
              disabled={directorBusy || !!job}
              aria-label="AI Director"
              className={cn(
                "absolute right-1.5 top-3 flex h-7 w-7 items-center justify-center rounded-lg transition-all duration-200 active:scale-90 disabled:opacity-50",
                hasStoryboard
                  ? "bg-[#D2FF00]/15 text-[#D2FF00] shadow-[0_0_14px_-2px_rgba(210,255,0,0.5)]"
                  : "text-zinc-500 hover:bg-white/10 hover:text-[#D2FF00]",
              )}
            >
              {directorBusy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
              {hasStoryboard && !directorBusy && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#D2FF00] animate-pulse" />}
            </button>
          </Tip>
        </div>
      </div>

      <ParamsBar composer={c} workflows={workflows} job={job} onGenerate={onGenerate} onCancel={onCancel} onOpenMapper={onOpenMapper} />
    </div>
  );
}
