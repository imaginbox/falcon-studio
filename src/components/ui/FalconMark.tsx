export function FalconMark({ size = 22, className, color = "#D2FF00" }: { size?: number; className?: string; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden>
      <path d="M16 2.5 L29.5 12 L23.5 13 L28.5 21 L20 17.5 L16 29.5 L12 17.5 L3.5 21 L8.5 13 L2.5 12 Z" fill={color} />
      <path d="M16 8.5 L18 15 L16 13.8 L14 15 Z" fill="#070709" />
    </svg>
  );
}
