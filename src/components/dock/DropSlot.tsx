import { useRef, useState, type ReactNode } from "react";
import { X, type LucideIcon } from "lucide-react";
import type { Asset } from "../../types";
import { CLIP_MIME } from "../../constants";
import { cn } from "../../utils/cn";
import { Tip } from "../ui/Tip";
import { VideoThumb } from "../ui/VideoThumb";

interface DropSlotProps {
  label: string;
  icon: LucideIcon;
  accept: "image" | "video";
  asset: Asset | null;
  onFiles: (files: File[]) => void;
  onClipDrop?: (clipId: string) => void;
  onClear?: () => void;
  invalid?: boolean;
  multiple?: boolean;
  className?: string;
  badge?: ReactNode;
}

export function DropSlot({
  label,
  icon: Icon,
  accept,
  asset,
  onFiles,
  onClipDrop,
  onClear,
  invalid,
  multiple,
  className,
  badge,
}: DropSlotProps) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) return onFiles(files);
    const clipId = e.dataTransfer.getData(CLIP_MIME);
    if (clipId && onClipDrop) onClipDrop(clipId);
  };

  return (
    <Tip label={label} side="top">
      <div
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn(
          "group relative h-14 w-14 shrink-0 cursor-pointer overflow-hidden rounded-xl border transition-all duration-200",
          asset ? "border-white/15" : "border-dashed border-white/20 bg-white/[0.03] hover:border-[#D2FF00]/50 hover:bg-[#D2FF00]/[0.06]",
          over && "scale-105 border-[#D2FF00] bg-[#D2FF00]/10",
          invalid && "animate-shake border-red-500/70 bg-red-500/10",
          className,
        )}
      >
        {asset ? (
          <>
            {asset.kind === "image" ? (
              <img src={asset.url} alt="" draggable={false} className="h-full w-full object-cover" />
            ) : (
              <VideoThumb src={asset.url} start={asset.start} duration={asset.duration} fx={asset.fx} className="h-full w-full" />
            )}
            <span className="pointer-events-none absolute bottom-1 left-1 flex h-4 min-w-4 items-center justify-center rounded-md bg-black/65 px-1 text-zinc-200 backdrop-blur-sm">
              {badge ?? <Icon size={9} />}
            </span>
            {onClear && (
              <button
                aria-label="Retirer"
                onClick={(e) => {
                  e.stopPropagation();
                  onClear();
                }}
                className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/75 text-white opacity-0 transition-opacity hover:bg-red-500 group-hover:opacity-100"
              >
                <X size={9} />
              </button>
            )}
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center text-zinc-500 transition-colors group-hover:text-[#D2FF00]">
            <Icon size={18} />
          </div>
        )}
        <input
          ref={input}
          type="file"
          hidden
          multiple={multiple}
          accept={accept === "image" ? "image/*" : "video/*"}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) onFiles(files);
            e.target.value = "";
          }}
        />
      </div>
    </Tip>
  );
}
