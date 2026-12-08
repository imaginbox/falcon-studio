import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "../../utils/cn";
import { Tip, type Side } from "./Tip";

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  label: string;
  children: ReactNode;
  active?: boolean;
  side?: Side;
  size?: "xs" | "sm" | "md" | "lg";
  kbd?: string;
  noTip?: boolean;
}

const sizes = {
  xs: "h-7 w-7 rounded-lg",
  sm: "h-8 w-8 rounded-xl",
  md: "h-10 w-10 rounded-xl",
  lg: "h-12 w-12 rounded-2xl",
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, children, active, side = "top", size = "md", kbd, noTip, className, ...rest },
  ref,
) {
  return (
    <Tip label={label} side={side} kbd={kbd} disabled={noTip}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center transition-all duration-150 active:scale-95",
          "disabled:cursor-not-allowed disabled:opacity-35 disabled:active:scale-100",
          active
            ? "bg-[#D2FF00] text-black shadow-[0_0_18px_-2px_rgba(210,255,0,0.45)]"
            : "text-zinc-300 hover:bg-white/10 hover:text-white",
          sizes[size],
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    </Tip>
  );
});
