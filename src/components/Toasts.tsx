import { CircleAlert, CircleCheck, Info } from "lucide-react";
import type { Toast } from "../types";
import { cn } from "../utils/cn";

export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="pointer-events-none fixed left-1/2 top-16 z-[120] flex -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => {
        const Icon = t.kind === "ok" ? CircleCheck : t.kind === "error" ? CircleAlert : Info;
        return (
          <div key={t.id} className="flex items-center gap-2 rounded-full glass py-2 pl-3 pr-4 text-xs font-medium text-zinc-100 animate-pop">
            <Icon size={15} className={cn(t.kind === "ok" && "text-[#D2FF00]", t.kind === "error" && "text-red-400", t.kind === "info" && "text-sky-300")} />
            {t.message}
          </div>
        );
      })}
    </div>
  );
}
