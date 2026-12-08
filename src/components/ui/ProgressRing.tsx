import type { ReactNode } from "react";
import { cn } from "../../utils/cn";

interface RingProps {
  value: number; // 0..1
  size?: number;
  stroke?: number;
  className?: string;
  trackClassName?: string;
  color?: string;
  children?: ReactNode;
  glow?: boolean;
}

export function ProgressRing({
  value,
  size = 96,
  stroke = 3,
  className,
  trackClassName = "stroke-white/10",
  color = "#D2FF00",
  children,
  glow = true,
}: RingProps) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.min(1, Math.max(0, value));
  return (
    <div className={cn("relative inline-flex items-center justify-center", className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className={trackClassName} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          style={{
            transition: "stroke-dashoffset 0.25s linear",
            filter: glow ? `drop-shadow(0 0 6px ${color}99)` : undefined,
          }}
        />
      </svg>
      {children && <div className="absolute inset-0 flex items-center justify-center">{children}</div>}
    </div>
  );
}
