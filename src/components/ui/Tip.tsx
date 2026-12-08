import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "../../utils/cn";

export type Side = "top" | "bottom" | "left" | "right";

interface TipProps {
  label: ReactNode;
  side?: Side;
  children: ReactNode;
  disabled?: boolean;
  className?: string;
  kbd?: string;
}

/** Instant, portal-based tooltip (never clipped by overflow containers). */
export function Tip({ label, side = "top", children, disabled, className, kbd }: TipProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const gap = 9;
    if (side === "top") setPos({ x: r.left + r.width / 2, y: r.top - gap });
    if (side === "bottom") setPos({ x: r.left + r.width / 2, y: r.bottom + gap });
    if (side === "left") setPos({ x: r.left - gap, y: r.top + r.height / 2 });
    if (side === "right") setPos({ x: r.right + gap, y: r.top + r.height / 2 });
  };
  const hide = () => setPos(null);

  // never keep a stale tooltip when it gets disabled (e.g. an active pill)
  useEffect(() => {
    if (disabled || !label) setPos(null);
  }, [disabled, label]);

  // safety net: hide as soon as the pointer is anywhere else
  const open = pos !== null;
  useEffect(() => {
    if (!open) return;
    const onMove = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setPos(null);
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [open]);

  if (disabled || !label) return <>{children}</>;

  const transform =
    side === "top"
      ? "translate(-50%, -100%)"
      : side === "bottom"
        ? "translate(-50%, 0)"
        : side === "left"
          ? "translate(-100%, -50%)"
          : "translate(0, -50%)";

  return (
    <span
      ref={ref}
      className={cn("inline-flex", className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={(e) => {
        // keyboard focus only — mouse clicks must not re-open the tooltip
        if ((e.target as HTMLElement).matches?.(":focus-visible")) show();
      }}
      onBlur={hide}
      onPointerDown={hide}
    >
      {children}
      {pos &&
        createPortal(
          <div
            style={{ left: pos.x, top: pos.y, transform }}
            className="pointer-events-none fixed z-[200] flex items-center gap-1.5 whitespace-nowrap rounded-md border border-white/10 bg-black/90 px-2 py-1 text-[11px] font-medium leading-none text-zinc-100 shadow-xl shadow-black/60"
          >
            {label}
            {kbd && <span className="rounded bg-white/10 px-1 py-0.5 font-mono text-[9px] text-zinc-400">{kbd}</span>}
          </div>,
          document.body,
        )}
    </span>
  );
}
