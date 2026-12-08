import { useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import { cn } from "../../utils/cn";

interface VideoThumbProps {
  src: string;
  start?: number;
  duration?: number;
  fx?: string;
  /** which frame to show while idle */
  frame?: "first" | "last";
  hoverPlay?: boolean;
  className?: string;
}

/**
 * Lightweight video thumbnail: shows a still frame (first/last of the clip window)
 * and plays muted on hover. Works with any source (no canvas, no CORS needed).
 */
export function VideoThumb({ src, start, duration, fx, frame = "first", hoverPlay = true, className }: VideoThumbProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const windowEnd = (v: HTMLVideoElement) => (start != null && duration != null ? start + duration : v.duration);
  const still = (v: HTMLVideoElement) => {
    const s = start ?? 0;
    const t = frame === "last" ? Math.max(s, windowEnd(v) - 0.12) : s + 0.05;
    try {
      v.currentTime = Math.min(t, Number.isFinite(v.duration) ? v.duration : t);
    } catch {
      /* not seekable yet */
    }
  };

  useEffect(() => {
    setReady(false);
    setFailed(false);
  }, [src]);

  useEffect(() => {
    const v = ref.current;
    if (v && v.readyState >= 1) still(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, duration, frame]);

  return (
    <div
      className={cn("relative overflow-hidden bg-zinc-900", className)}
      onMouseEnter={() => {
        const v = ref.current;
        if (!hoverPlay || !v) return;
        if (start != null) v.currentTime = start;
        v.play().catch(() => {});
      }}
      onMouseLeave={() => {
        const v = ref.current;
        if (!hoverPlay || !v) return;
        v.pause();
        still(v);
      }}
    >
      {!ready && !failed && <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-zinc-800 to-zinc-900" />}
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-950 text-zinc-600">
          <ImageOff size={16} />
        </div>
      )}
      <video
        ref={ref}
        src={src}
        muted
        playsInline
        disableRemotePlayback
        controls={false}
        loop={start == null}
        preload="metadata"
        draggable={false}
        style={{ filter: fx || undefined }}
        className={cn("h-full w-full object-cover transition-opacity duration-300", ready ? "opacity-100" : "opacity-0")}
        onLoadedMetadata={(e) => still(e.currentTarget)}
        onSeeked={() => setReady(true)}
        onLoadedData={() => setReady(true)}
        onError={() => setFailed(true)}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (start != null && duration != null && !v.paused && v.currentTime >= start + duration) v.currentTime = start;
        }}
      />
    </div>
  );
}
