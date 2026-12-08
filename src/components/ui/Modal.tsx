import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { IconButton } from "./IconButton";
import { cn } from "../../utils/cn";

interface ModalProps {
  onClose: () => void;
  children: ReactNode;
  className?: string;
  icon?: ReactNode;
  closeLabel?: string;
  headerRight?: ReactNode;
}

export function Modal({ onClose, children, className, icon, headerRight, closeLabel = "Fermer" }: ModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 animate-fade" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={cn("glass relative flex max-h-[90vh] flex-col overflow-hidden rounded-3xl animate-pop", className)}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.07] pl-4 pr-2">
          <div className="flex items-center gap-2 text-zinc-300">{icon}</div>
          <div className="flex items-center gap-1">
            {headerRight}
            <IconButton label={closeLabel} size="sm" side="bottom" onClick={onClose}>
              <X size={16} />
            </IconButton>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
