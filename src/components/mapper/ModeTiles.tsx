import { useState } from "react";
import { Loader2, Upload } from "lucide-react";
import type { Mode } from "../../types";
import { MODES } from "../../constants";
import { cn } from "../../utils/cn";
import { Tip } from "../ui/Tip";

interface ModeTilesProps {
  mode: Mode;
  counts: Record<Mode, number>;
  importing: Mode | null;
  /** a file is being dragged somewhere over the window */
  dragging: boolean;
  onSelect: (m: Mode) => void;
  onDropFiles: (m: Mode, files: File[]) => void;
}

const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

/** The 5 modes, each one is a drop target for a ComfyUI API .json. */
export function ModeTiles({ mode, counts, importing, dragging, onSelect, onDropFiles }: ModeTilesProps) {
  const [over, setOver] = useState<Mode | null>(null);

  return (
    <div className="grid grid-cols-5 gap-2">
      {MODES.map((m) => {
        const Icon = m.icon;
        const active = mode === m.id;
        const isOver = over === m.id;
        const busy = importing === m.id;
        return (
          <Tip key={m.id} label={`${m.tip} · .json`} side="top" className="w-full">
            <button
              type="button"
              onClick={() => onSelect(m.id)}
              onDragEnter={(e) => {
                if (hasFiles(e)) {
                  e.preventDefault();
                  setOver(m.id);
                }
              }}
              onDragOver={(e) => {
                if (!hasFiles(e)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
                if (over !== m.id) setOver(m.id);
              }}
              onDragLeave={() => setOver((o) => (o === m.id ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const files = Array.from(e.dataTransfer.files);
                if (files.length) onDropFiles(m.id, files);
              }}
              className={cn(
                "relative flex h-[68px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border transition-all duration-150",
                isOver && "scale-[1.04] border-dashed border-[#D2FF00] bg-[#D2FF00]/15 text-[#D2FF00] shadow-[0_0_28px_-6px_rgba(210,255,0,0.55)]",
                !isOver && dragging && "border-dashed border-[#D2FF00]/40 bg-[#D2FF00]/[0.04] text-zinc-200",
                !isOver && !dragging && active && "border-[#D2FF00]/50 bg-[#D2FF00]/10 text-[#D2FF00]",
                !isOver && !dragging && !active && "border-white/[0.07] bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-white",
              )}
            >
              <span className="pointer-events-none flex flex-col items-center gap-1.5">
                {busy ? <Loader2 size={19} className="animate-spin" /> : isOver ? <Upload size={19} className="animate-pop" /> : <Icon size={19} />}
                <span className="text-[11px] font-semibold leading-none tracking-wide">{m.label}</span>
              </span>
              <span
                className={cn(
                  "pointer-events-none absolute right-2 top-1.5 font-mono text-[10px] tabular-nums",
                  counts[m.id] > 0 ? "text-[#D2FF00]" : "text-zinc-700",
                )}
              >
                {counts[m.id]}
              </span>
            </button>
          </Tip>
        );
      })}
    </div>
  );
}
