import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronsLeftRight,
  Columns2,
  Download,
  Film,
  Hash,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  VideoOff,
  Volume2,
  VolumeX,
  WandSparkles,
} from "lucide-react";
import type { Clip, JobState, Settings } from "../types";
import { MODE_BY_ID, RATIO_VALUE } from "../constants";
import { formatTime } from "../utils/media";
import { cn } from "../utils/cn";
import { IconButton } from "./ui/IconButton";
import { Tip } from "./ui/Tip";
import { FalconMark } from "./ui/FalconMark";
import { GenerationStage } from "./GenerationStage";

export interface CompareSource {
  url: string;
  start?: number;
  fx?: string;
}

interface StagePlayerProps {
  clip: Clip | null;
  compare: CompareSource | null;
  job: JobState | null;
  settings: Settings;
  nextId: string | null;
  onSelect: (id: string) => void;
  onCancel: () => void;
  onReuse: (c: Clip) => void;
  immersive: boolean;
  onToggleImmersive: () => void;
  insetBottom: number;
  insetLeft: number;
}

export function StagePlayer({
  clip,
  compare,
  job,
  settings,
  nextId,
  onSelect,
  onCancel,
  onReuse,
  immersive,
  onToggleImmersive,
  insetBottom,
  insetLeft,
}: StagePlayerProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [forcePlayId, setForcePlayId] = useState<string | null>(null);

  const jobId = job?.id;
  useEffect(() => {
    setCollapsed(false);
  }, [jobId]);

  const overlayVisible = !!job && !collapsed;

  const advance = useCallback(() => {
    if (!nextId) return;
    setForcePlayId(nextId);
    onSelect(nextId);
  }, [nextId, onSelect]);

  return (
    <div className="stage-bg absolute inset-0 overflow-hidden">
      <div
        className="grain absolute transition-[left,bottom] duration-300 ease-out"
        style={{ left: immersive ? 0 : insetLeft, right: 0, top: 0, bottom: immersive ? 0 : insetBottom }}
      >
        <div className="absolute inset-0 flex items-center justify-center" style={{ containerType: "size" }}>
          {clip ? (
            <ClipPlayer
              key={clip.id}
              clip={clip}
              compare={compare}
              settings={settings}
              autoplay={settings.autoplay || forcePlayId === clip.id}
              suspended={overlayVisible}
              hasNext={!!nextId}
              onEnded={advance}
              onReuse={onReuse}
              immersive={immersive}
              onToggleImmersive={onToggleImmersive}
            />
          ) : (
            !job && <EmptyStage />
          )}

          {job && <GenerationStage job={job} collapsed={collapsed} onCollapse={setCollapsed} onCancel={onCancel} />}
        </div>
      </div>
    </div>
  );
}

function EmptyStage() {
  return (
    <div className="flex flex-col items-center gap-8 animate-fade">
      <div className="relative animate-float">
        <div className="absolute inset-0 -m-16 rounded-full bg-[#D2FF00]/[0.06] blur-3xl" />
        <div className="relative flex h-28 w-28 items-center justify-center rounded-full border border-white/[0.07] bg-white/[0.02]">
          <div className="absolute inset-2 rounded-full border border-dashed border-white/[0.07] animate-orbit" />
          <FalconMark size={44} color="rgba(210,255,0,0.85)" />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

interface ClipPlayerProps {
  clip: Clip;
  compare: CompareSource | null;
  settings: Settings;
  autoplay: boolean;
  suspended: boolean;
  hasNext: boolean;
  onEnded: () => void;
  onReuse: (c: Clip) => void;
  immersive: boolean;
  onToggleImmersive: () => void;
}

function ClipPlayer({
  clip,
  compare,
  settings,
  autoplay,
  suspended,
  hasNext,
  onEnded,
  onReuse,
  immersive,
  onToggleImmersive,
}: ClipPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cmpRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  const hasWindow = clip.start != null;
  const start = clip.start ?? 0;
  const cmpStart = compare?.start ?? start;

  const [dur, setDur] = useState(hasWindow ? clip.duration : 0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [loopOn, setLoopOn] = useState(settings.loop);
  const [failed, setFailed] = useState(false);
  const [showCompare, setShowCompare] = useState(true);
  const [split, setSplit] = useState(50);
  const [uiVisible, setUiVisible] = useState(true);
  const [copied, setCopied] = useState(false);
  const hideTimer = useRef<number | undefined>(undefined);

  const ratio = RATIO_VALUE[clip.ratio];
  const comparing = !!compare && showCompare;
  const mode = MODE_BY_ID[clip.mode];
  const ModeIcon = mode.icon;

  /* ---- helpers ---- */
  const tryPlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.play().catch(() => {
      v.muted = true;
      setMuted(true);
      v.play().catch(() => {});
    });
  }, []);

  const seek = useCallback(
    (t: number) => {
      const v = videoRef.current;
      if (!v) return;
      v.currentTime = start + t;
      if (cmpRef.current) cmpRef.current.currentTime = cmpStart + t;
      setTime(t);
    },
    [start, cmpStart],
  );

  const toggle = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (dur && v.currentTime - start >= dur - 0.05) seek(0);
      tryPlay();
    } else v.pause();
  }, [dur, seek, start, tryPlay]);

  const handleEnd = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (settings.autoNext && hasNext) {
      v.pause();
      onEnded();
      return;
    }
    if (loopOn) {
      seek(0);
      tryPlay();
    } else {
      v.pause();
      setTime(dur);
    }
  }, [dur, hasNext, loopOn, onEnded, seek, settings.autoNext, tryPlay]);

  /* ---- keep compare video in sync ---- */
  useEffect(() => {
    const c = cmpRef.current;
    if (!c) return;
    if (playing && !suspended) c.play().catch(() => {});
    else c.pause();
  }, [playing, comparing, suspended]);

  /* ---- rAF clock while playing ---- */
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      const v = videoRef.current;
      if (!v) return;
      const t = v.currentTime - start;
      setTime(Math.max(0, dur ? Math.min(t, dur) : t));
      const c = cmpRef.current;
      if (c && Math.abs(c.currentTime - (cmpStart + t)) > 0.25) c.currentTime = cmpStart + t;
      if (hasWindow && t >= dur - 0.03) {
        handleEnd();
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, start, cmpStart, dur, hasWindow, handleEnd]);

  /* ---- pause while the generation overlay is on top ---- */
  useEffect(() => {
    if (suspended) videoRef.current?.pause();
  }, [suspended]);

  /* ---- Space = play / pause ---- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || suspended) return;
      const a = document.activeElement;
      if (a && a !== document.body && a.tagName !== "VIDEO") return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, suspended]);

  /* ---- idle controls ---- */
  const poke = useCallback(() => {
    setUiVisible(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setUiVisible(false), 2400);
  }, []);
  useEffect(() => {
    poke();
    return () => window.clearTimeout(hideTimer.current);
  }, [poke]);

  const showUi = uiVisible || !playing;

  /* ---- compare divider drag ---- */
  const dragSplit = (e: React.PointerEvent) => {
    const el = frameRef.current;
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      setSplit(Math.min(98, Math.max(2, ((ev.clientX - r.left) / r.width) * 100)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const download = () => {
    const a = document.createElement("a");
    a.href = clip.url;
    a.download = `falcon-${clip.id}.mp4`;
    a.target = "_blank";
    a.rel = "noopener";
    a.click();
  };

  const copySeed = () => {
    navigator.clipboard?.writeText(String(clip.seed)).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const pct = dur ? (time / dur) * 100 : 0;

  return (
    <div
      ref={frameRef}
      onMouseMove={poke}
      onMouseLeave={() => playing && setUiVisible(false)}
      className="relative overflow-hidden bg-black shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)] animate-fade"
      style={{
        width: `min(100cqw, calc(100cqh * ${ratio}))`,
        height: `min(100cqh, calc(100cqw / ${ratio}))`,
        cursor: playing && !showUi ? "none" : undefined,
      }}
    >
      {/* AFTER / main */}
      <video
        ref={videoRef}
        src={clip.url}
        playsInline
        muted={muted}
        preload="auto"
        className="absolute inset-0 h-full w-full object-cover"
        style={{ filter: clip.fx || undefined }}
        onClick={toggle}
        onDoubleClick={() => {
          if (document.fullscreenElement) document.exitFullscreen();
          else document.documentElement.requestFullscreen?.().catch(() => {});
        }}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setDur(hasWindow ? clip.duration : v.duration);
          v.currentTime = start;
          if (cmpRef.current) cmpRef.current.currentTime = cmpStart;
          if (autoplay && !suspended) tryPlay();
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => !hasWindow && handleEnd()}
        onError={() => setFailed(true)}
      />

      {/* BEFORE / source */}
      {compare && showCompare && (
        <>
          <video
            ref={cmpRef}
            src={compare.url}
            muted
            playsInline
            preload="auto"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            style={{ filter: compare.fx || undefined, clipPath: `inset(0 ${100 - split}% 0 0)` }}
            onLoadedMetadata={(e) => {
              e.currentTarget.currentTime = cmpStart;
            }}
          />
          <div className="pointer-events-none absolute left-3 top-14 flex h-6 items-center gap-1 rounded-full bg-black/55 px-2 text-[10px] text-zinc-200 backdrop-blur-md">
            <Film size={11} />
          </div>
          <div className="pointer-events-none absolute right-3 top-14 flex h-6 items-center gap-1 rounded-full bg-[#D2FF00] px-2 text-[10px] text-black">
            <WandSparkles size={11} />
          </div>
          <div className="absolute inset-y-0 z-10 w-8 -translate-x-1/2 cursor-ew-resize touch-none" style={{ left: `${split}%` }} onPointerDown={dragSplit}>
            <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/80 shadow-[0_0_12px_rgba(255,255,255,0.6)]" />
            <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/60 text-white backdrop-blur-md">
              <ChevronsLeftRight size={16} />
            </div>
          </div>
        </>
      )}

      {failed && (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-zinc-900 to-black text-zinc-600">
          <VideoOff size={34} />
        </div>
      )}

      {/* Top-left meta chip */}
      <div className={cn("absolute left-3 top-3 z-10 flex items-center gap-1.5 transition-opacity duration-300", showUi ? "opacity-100" : "opacity-0")}>
        <Tip label={clip.prompt ? clip.prompt.slice(0, 90) : mode.tip} side="bottom">
          <span className="flex h-7 items-center gap-1.5 rounded-full bg-black/55 px-2.5 text-zinc-200 backdrop-blur-md">
            <ModeIcon size={13} className="text-[#D2FF00]" />
            <span className="font-mono text-[10px] text-zinc-400">
              {clip.ratio} · {clip.resolution}
            </span>
          </span>
        </Tip>
        <Tip label={copied ? "Copié" : "Copier le seed"} side="bottom">
          <button
            onClick={copySeed}
            className="flex h-7 items-center gap-1 rounded-full bg-black/55 px-2.5 font-mono text-[10px] text-zinc-400 backdrop-blur-md transition-colors hover:text-white"
          >
            <Hash size={11} />
            {clip.seed}
          </button>
        </Tip>
      </div>

      {/* Controls */}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/85 via-black/35 to-transparent px-4 pb-3 pt-12 transition-opacity duration-300",
          showUi && !suspended ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <input
          type="range"
          className="scrub"
          min={0}
          max={dur || 1}
          step={0.01}
          value={Math.min(time, dur || 1)}
          style={{ ["--p" as string]: `${pct}%` }}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Position"
        />
        <div className="mt-1 flex items-center gap-1">
          <IconButton label={playing ? "Pause" : "Lecture"} kbd="Space" size="sm" onClick={toggle}>
            {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          </IconButton>
          <span className="ml-1 font-mono text-[11px] tabular-nums text-zinc-300">
            {formatTime(time)} <span className="text-zinc-600">/</span> {formatTime(dur)}
          </span>
          <div className="flex-1" />
          {compare && (
            <IconButton label="Avant / Après" size="sm" active={showCompare} onClick={() => setShowCompare((v) => !v)}>
              <Columns2 size={15} />
            </IconButton>
          )}
          <IconButton label="Boucle" size="sm" active={loopOn} onClick={() => setLoopOn((v) => !v)}>
            <Repeat size={15} />
          </IconButton>
          <IconButton label={muted ? "Activer le son" : "Muet"} size="sm" onClick={() => setMuted((m) => !m)}>
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </IconButton>
          <IconButton label="Réutiliser prompt + seed" size="sm" onClick={() => onReuse(clip)}>
            <RotateCcw size={15} />
          </IconButton>
          <IconButton label="Télécharger" size="sm" onClick={download}>
            <Download size={15} />
          </IconButton>
          <IconButton label={immersive ? "Quitter le mode immersif" : "Mode immersif"} size="sm" onClick={onToggleImmersive}>
            {immersive ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </IconButton>
        </div>
      </div>
    </div>
  );
}
