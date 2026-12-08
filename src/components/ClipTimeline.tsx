import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronUp, Combine, Film, Hourglass, Loader2, PencilLine, Plus, Type } from "lucide-react";
import type { StoryboardClip } from "../types";
import type { Clip, JobState } from "../types";
import { cn } from "../utils/cn";
import { IconButton } from "./ui/IconButton";
import { ProgressRing } from "./ui/ProgressRing";
import { Tip } from "./ui/Tip";
import { VideoThumb } from "./ui/VideoThumb";

interface ClipTimelineProps {
  timeline: Clip[];
  activeId: string | null;
  job: JobState | null;
  storyboard: StoryboardClip[] | null;
  open: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
  onExtend: () => void;
  onEditShot: (index: number, prompt: string) => void;
  onStitch: () => void;
  stitching: boolean;
}

const Perforation = ({ pos }: { pos: "top" | "bottom" }) => (
  <span
    className={cn(
      "pointer-events-none absolute inset-x-0 z-10 h-[3px] bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.22)_0_5px,transparent_5px_10px)]",
      pos === "top" ? "top-[2px]" : "bottom-[2px]",
    )}
  />
);

export function ClipTimeline({ timeline, activeId, job, storyboard, open, onToggle, onSelect, onExtend, onEditShot, onStitch, stitching }: ClipTimelineProps) {
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [editorPos, setEditorPos] = useState<{ left: number; top: number } | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pending = job ? Math.max(0, job.segments - job.completed) : 0;
  const count = timeline.length;

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ left: el.scrollWidth, behavior: "smooth" });
  }, [count, pending, open]);

  useEffect(() => {
    if (editing == null) return;
    const down = (e: MouseEvent) => {
      if (editorRef.current && !editorRef.current.contains(e.target as Node)) setEditing(null);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setEditing(null);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [editing]);

  if (!open) {
    return (
      <Tip label="Timeline" side="top">
        <button
          onClick={onToggle}
          className="flex h-8 items-center gap-2 rounded-full glass px-3 text-zinc-300 transition-colors hover:text-white animate-pop"
        >
          <Film size={13} className={count ? "text-[#D2FF00]" : undefined} />
          <span className="font-mono text-[11px] tabular-nums">{count + (job ? pending : 0)}</span>
          <ChevronUp size={13} className="text-zinc-500" />
        </button>
      </Tip>
    );
  }

  return (
    <div className="flex w-full items-center gap-2 rounded-2xl glass p-1.5 animate-rise">
      <IconButton label="Replier la timeline" size="sm" side="top" onClick={onToggle}>
        <ChevronDown size={16} />
      </IconButton>

      <div className="relative min-w-0 flex-1 rounded-xl bg-black/35 px-2 py-2">
        <div ref={scroller} className="no-scroll flex items-center gap-1.5 overflow-x-auto">
          {timeline.map((c, i) => {
            const active = c.id === activeId;
            return (
              <div key={c.id} className="flex shrink-0 items-center gap-1.5">
                {i > 0 && <span className="h-px w-2 bg-white/20" />}
                <Tip label={`Clip ${i + 1} · ${c.duration.toFixed(0)}s`} side="top">
                  <button
                    onClick={() => onSelect(c.id)}
                    className={cn(
                      "relative h-[50px] w-[88px] shrink-0 overflow-hidden rounded-md ring-2 transition-all duration-200 animate-pop",
                      active ? "ring-[#D2FF00] shadow-[0_0_18px_-4px_rgba(210,255,0,0.7)]" : "ring-white/10 hover:ring-white/40",
                    )}
                  >
                    <VideoThumb src={c.url} start={c.start} duration={c.duration} fx={c.fx} className="absolute inset-0" />
                    <Perforation pos="top" />
                    <Perforation pos="bottom" />
                    <span
                      className={cn(
                        "pointer-events-none absolute bottom-[7px] left-1 z-10 flex h-4 min-w-4 items-center justify-center rounded px-1 font-mono text-[9px] font-semibold",
                        active ? "bg-[#D2FF00] text-black" : "bg-black/65 text-zinc-200",
                      )}
                    >
                      {i + 1}
                    </span>
                    <span className="pointer-events-none absolute bottom-[7px] right-1 z-10 font-mono text-[9px] text-zinc-200 drop-shadow">
                      {c.duration.toFixed(0)}s
                    </span>
                    {c.prompt && (
                      <span className="pointer-events-none absolute right-1 top-[7px] z-10 flex h-4 w-4 items-center justify-center rounded bg-black/65 text-[#D2FF00] backdrop-blur-sm">
                        <Type size={9} />
                      </span>
                    )}
                  </button>
                </Tip>
              </div>
            );
          })}

          {!job &&
            storyboard?.map((shot) => (
              <div key={`sb${shot.index}`} className="flex shrink-0 items-center gap-1.5">
                {(count > 0 || shot.index > 1) && <span className="h-px w-2 bg-white/10" />}
                <div className="relative">
                  <Tip label={`Plan ${shot.index} - ${shot.prompt.slice(0, 70)}`} side="top" disabled={editing === shot.index}>
                    <button
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setEditorPos({ left: r.left + r.width / 2, top: r.top - 10 });
                        setEditing(shot.index);
                        setDraft(shot.prompt);
                      }}
                      className="group relative flex h-[50px] w-[88px] shrink-0 flex-col items-start justify-between overflow-hidden rounded-md border border-dashed border-[#D2FF00]/35 bg-[#D2FF00]/[0.04] p-1.5 transition-all duration-200 hover:border-[#D2FF00]/70 hover:bg-[#D2FF00]/10 animate-pop"
                    >
                      <Perforation pos="top" />
                      <span className="z-10 flex h-4 min-w-4 items-center justify-center rounded bg-[#D2FF00] px-1 font-mono text-[9px] font-semibold text-black">
                        {timeline.length + shot.index}
                      </span>
                      <span className="pointer-events-none z-10 line-clamp-2 w-full text-left text-[8.5px] leading-[1.25] text-zinc-400 transition-colors group-hover:text-zinc-200">
                        {shot.prompt}
                      </span>
                      <span className="absolute bottom-1 right-1 z-10 text-[#D2FF00] opacity-0 transition-opacity group-hover:opacity-100">
                        <PencilLine size={11} />
                      </span>
                    </button>
                  </Tip>
                  {editing === shot.index &&
                    editorPos &&
                    createPortal(
                      <div
                        ref={editorRef}
                        style={{ left: editorPos.left, top: editorPos.top, transform: "translate(-50%, -100%)" }}
                        className="fixed z-[210] w-64 rounded-xl glass p-2 animate-pop"
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        <textarea
                          autoFocus
                          rows={3}
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          spellCheck={false}
                          className="thin-scroll w-full resize-none rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-[11px] leading-snug text-zinc-100 outline-none focus:border-[#D2FF00]/50"
                        />
                        <div className="mt-1.5 flex items-center justify-between">
                          <span className="font-mono text-[9px] text-zinc-500">{shot.camera || `plan ${shot.index}`}</span>
                          <button
                            onClick={() => {
                              onEditShot(shot.index, draft.trim() || shot.prompt);
                              setEditing(null);
                            }}
                            className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#D2FF00] text-black transition-transform active:scale-90"
                            aria-label="Valider"
                          >
                            <Check size={13} strokeWidth={2.6} />
                          </button>
                        </div>
                      </div>,
                      document.body,
                    )}
                </div>
              </div>
            ))}

          {Array.from({ length: pending }).map((_, i) => (
            <div key={`p${i}`} className="flex shrink-0 items-center gap-1.5">
              {(count > 0 || i > 0) && <span className="h-px w-2 bg-white/10" />}
              <div className="relative flex h-[50px] w-[88px] shrink-0 items-center justify-center overflow-hidden rounded-md border border-dashed border-white/20 bg-white/[0.03]">
                {i === 0 && job ? (
                  <>
                    <div className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-[#D2FF00]/10 to-transparent animate-sweep" />
                    <ProgressRing value={job.totalSteps ? job.step / job.totalSteps : 0} size={30} stroke={2.5} glow={false}>
                      <span className="font-mono text-[8px] text-white">{count + 1}</span>
                    </ProgressRing>
                  </>
                ) : (
                  <Hourglass size={13} className="text-zinc-600" />
                )}
              </div>
            </div>
          ))}

          <div className="flex shrink-0 items-center gap-1.5 pl-1">
            <IconButton
              label="Étendre la scène"
              side="top"
              disabled={!!job || count === 0}
              onClick={onExtend}
              className="h-[50px] w-[50px] rounded-md border border-dashed border-white/20 text-zinc-400 hover:border-[#D2FF00]/60 hover:bg-[#D2FF00]/10 hover:text-[#D2FF00]"
            >
              <Plus size={18} />
            </IconButton>
          </div>
        </div>
      </div>

      <IconButton
        label={stitching ? "Assemblage FFmpeg…" : "Assembler en MP4 (FFmpeg)"}
        side="top"
        size="md"
        disabled={count < 2 || stitching || !!job}
        active={count >= 2 && !stitching && !job}
        onClick={onStitch}
      >
        {stitching ? <Loader2 size={18} className="animate-spin" /> : <Combine size={18} />}
      </IconButton>
    </div>
  );
}
