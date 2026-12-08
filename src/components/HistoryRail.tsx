import { useRef, useState } from "react";
import { Combine, Film, LayoutGrid, Link2, ListFilter, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { Clip, JobState, Mode } from "../types";
import { CLIP_MIME, MODES, MODE_BY_ID } from "../constants";
import { cn } from "../utils/cn";
import { useClickOutside } from "../hooks/useClickOutside";
import { formatTime } from "../utils/media";
import { IconButton } from "./ui/IconButton";
import { ProgressRing } from "./ui/ProgressRing";
import { Tip } from "./ui/Tip";
import { VideoThumb } from "./ui/VideoThumb";

interface HistoryRailProps {
  clips: Clip[];
  activeId: string | null;
  job: JobState | null;
  onSelect: (id: string) => void;
  hidden: boolean;
}

type Filter = Mode | "all";

export function HistoryRail({ clips, activeId, job, onSelect, hidden }: HistoryRailProps) {
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [popOpen, setPopOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  useClickOutside(popRef, () => setPopOpen(false), popOpen);

  const list = filter === "all" ? clips : clips.filter((c) => c.mode === filter);

  const filterButtons = (
    <>
      <IconButton label="Tous" size="sm" active={filter === "all"} side={expanded ? "bottom" : "right"} onClick={() => { setFilter("all"); setPopOpen(false); }}>
        <LayoutGrid size={14} />
      </IconButton>
      {MODES.map((m) => {
        const Icon = m.icon;
        return (
          <IconButton
            key={m.id}
            label={m.label}
            size="sm"
            active={filter === m.id}
            side={expanded ? "bottom" : "right"}
            onClick={() => { setFilter(m.id); setPopOpen(false); }}
          >
            <Icon size={14} />
          </IconButton>
        );
      })}
    </>
  );

  return (
    <aside
      className={cn(
        "absolute bottom-3 left-3 top-[60px] z-[25] flex flex-col rounded-3xl glass transition-all duration-300 ease-out",
        hidden && "pointer-events-none -translate-x-[110%] opacity-0",
      )}
      style={{ width: expanded ? 292 : 72 }}
    >
      {/* Header */}
      <div className={cn("relative shrink-0 border-b border-white/[0.07] p-2", expanded ? "flex items-center gap-1" : "flex flex-col items-center gap-1")}>
        <IconButton label={expanded ? "Réduire" : "Agrandir la galerie"} side="right" onClick={() => setExpanded((e) => !e)}>
          {expanded ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
        </IconButton>

        {expanded ? (
          <div className="flex flex-1 items-center justify-end gap-0.5 animate-fade">{filterButtons}</div>
        ) : (
          <div ref={popRef} className="relative">
            <IconButton label="Filtrer par mode" side="right" active={popOpen} onClick={() => setPopOpen((o) => !o)}>
              <ListFilter size={17} />
              {filter !== "all" && !popOpen && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#D2FF00]" />}
            </IconButton>
            {popOpen && (
              <div className="absolute left-full top-0 z-40 ml-3 flex flex-col gap-1 rounded-2xl glass glass-pop p-1.5 animate-pop">{filterButtons}</div>
            )}
          </div>
        )}
      </div>

      {/* Thumbnails */}
      <div className={cn("thin-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-2", expanded ? "grid auto-rows-min grid-cols-2 gap-2" : "flex flex-col items-center gap-2")}>
        {job && (
          <Tip label="Génération en cours" side="right" disabled={expanded}>
            <div
              className={cn(
                "relative shrink-0 overflow-hidden rounded-xl border border-[#D2FF00]/40 bg-zinc-900",
                expanded ? "aspect-video w-full" : "h-12 w-12",
              )}
            >
              {job.previewUrl && <img src={job.previewUrl} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60 blur-[2px]" />}
              <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                <ProgressRing value={job.progress} size={30} stroke={2.5} glow={false}>
                  <span className="font-mono text-[8px] text-white">{Math.round(job.progress * 100)}</span>
                </ProgressRing>
              </div>
            </div>
          </Tip>
        )}

        {list.map((c) => {
          const Icon = MODE_BY_ID[c.mode].icon;
          const active = c.id === activeId;
          return (
            <Tip key={c.id} label={`${MODE_BY_ID[c.mode].label} · ${c.prompt.slice(0, 48) || "—"}`} side="right" disabled={expanded}>
              <button
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(CLIP_MIME, c.id);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => onSelect(c.id)}
                className={cn(
                  "group relative shrink-0 overflow-hidden rounded-xl outline-none ring-2 transition-all duration-200 animate-pop",
                  expanded ? "aspect-video w-full" : "h-12 w-12",
                  active ? "ring-[#D2FF00] shadow-[0_0_20px_-4px_rgba(210,255,0,0.6)]" : "ring-transparent hover:ring-white/30",
                )}
              >
                <VideoThumb src={c.url} start={c.start} duration={c.duration} fx={c.fx} className="absolute inset-0" />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-80" />
                <span className="pointer-events-none absolute bottom-1 left-1 flex h-4 w-4 items-center justify-center rounded-md bg-black/60 text-zinc-200 backdrop-blur-sm">
                  <Icon size={9} />
                </span>
                {c.stitched ? (
                  <span className="pointer-events-none absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-md bg-[#D2FF00] text-black">
                    <Combine size={9} />
                  </span>
                ) : (
                  c.parentId && (
                    <span className="pointer-events-none absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-md bg-black/60 text-[#D2FF00] backdrop-blur-sm">
                      <Link2 size={9} />
                    </span>
                  )
                )}
                {expanded && (
                  <span className="pointer-events-none absolute bottom-1 right-1.5 font-mono text-[9px] text-zinc-300">
                    {formatTime(c.duration)}
                  </span>
                )}
              </button>
            </Tip>
          );
        })}

        {list.length === 0 && !job && (
          <div className={cn("flex items-center justify-center py-6 text-zinc-700", expanded && "col-span-2")}>
            <Film size={22} />
          </div>
        )}
      </div>
    </aside>
  );
}
