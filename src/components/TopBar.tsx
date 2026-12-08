import { Clapperboard, Cpu, Film, FlaskConical, ListVideo, Plus, Settings2, Workflow } from "lucide-react";
import type { ApiMode, BackendStatus } from "../types";
import { cn } from "../utils/cn";
import { IconButton } from "./ui/IconButton";
import { Tip } from "./ui/Tip";
import { FalconMark } from "./ui/FalconMark";

interface TopBarProps {
  apiMode: ApiMode;
  status: BackendStatus;
  onOpenMapper: () => void;
  onOpenSettings: () => void;
  onOpenMedia: () => void;
  onOpenScenario: () => void;
  onNewVideo: () => void;
  hidden: boolean;
}

export function TopBar({ apiMode, status, onOpenMapper, onOpenSettings, onOpenMedia, onOpenScenario, onNewVideo, hidden }: TopBarProps) {
  const live = apiMode === "live";
  const mock = apiMode === "mock";
  const ok = live && status.comfy;
  const ratio = status.vramTotal ? Math.min(1, status.vramUsed / status.vramTotal) : 0;

  const dot = apiMode === "probing" ? "bg-amber-400 animate-pulse" : ok ? "bg-emerald-400 shadow-[0_0_10px_2px_rgba(52,211,153,0.55)]" : "bg-red-500 shadow-[0_0_10px_2px_rgba(239,68,68,0.45)]";

  const tip =
    apiMode === "probing"
      ? "Connexion au backend…"
      : ok
        ? "ComfyUI connecté"
        : live
          ? "Backend connecté · ComfyUI hors ligne"
          : "Backend hors ligne · mode Preview actif";

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-3 top-3 z-30 flex items-start justify-between transition-all duration-300",
        hidden && "-translate-y-16 opacity-0",
      )}
    >
      {/* Logo */}
      <Tip label="FALCON STUDIO" side="bottom">
        <div className="pointer-events-auto flex h-10 select-none items-center gap-2.5 rounded-full glass pl-3 pr-4">
          <FalconMark size={18} />
          <span className="font-display text-[13px] font-bold tracking-[0.34em] text-white">FALCON</span>
        </div>
      </Tip>

      {/* Right cluster */}
      <div className="pointer-events-auto flex items-center gap-2">
        <Tip label={tip} side="bottom">
          <div className="flex h-10 items-center gap-2 rounded-full glass px-3.5">
            <span className={cn("font-mono text-[10px] font-bold tracking-wider", ok ? "text-emerald-400" : "text-red-400")}>
              {ok ? "COMFY" : apiMode === "probing" ? "..." : "OFF"}
            </span>
            <span className={cn("h-2 w-2 rounded-full", dot)} />
            {mock && (
              <span className="flex items-center gap-1 rounded-full bg-[#D2FF00]/10 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-[#D2FF00]">
                <FlaskConical size={10} />
                MOCK
              </span>
            )}
            <span className="flex items-center gap-1.5 text-zinc-400">
              <Cpu size={13} />
              <span className="font-mono text-[11px] tabular-nums text-zinc-300">
                {status.vramUsed.toFixed(1)}
                <span className="text-zinc-600">/{Math.round(status.vramTotal)}</span>
              </span>
              <span className="relative h-1 w-8 overflow-hidden rounded-full bg-white/10">
                <span
                  className={cn("absolute inset-y-0 left-0 rounded-full transition-all duration-700", ratio > 0.85 ? "bg-red-400" : ratio > 0.6 ? "bg-amber-400" : "bg-[#D2FF00]")}
                  style={{ width: `${ratio * 100}%` }}
                />
              </span>
            </span>
            <span className={cn("flex items-center gap-1.5", status.queue > 0 ? "text-[#D2FF00]" : "text-zinc-500")}>
              <ListVideo size={14} />
              <span className="font-mono text-[11px] tabular-nums">{status.queue}</span>
            </span>
          </div>
        </Tip>

        <div className="flex items-center gap-0.5 rounded-full glass p-1">
          <IconButton label="Nouvelle vidéo" side="bottom" size="sm" className="rounded-full" onClick={onNewVideo}>
            <Plus size={16} />
          </IconButton>
          <IconButton label="Gestionnaire de vidéos" side="bottom" size="sm" className="rounded-full" onClick={onOpenMedia}>
            <Film size={16} />
          </IconButton>
          <IconButton label="Scénario & scènes" side="bottom" size="sm" className="rounded-full" onClick={onOpenScenario}>
            <Clapperboard size={16} />
          </IconButton>
          <IconButton label="Mappeur de workflows" side="bottom" size="sm" className="rounded-full" onClick={onOpenMapper}>
            <Workflow size={16} />
          </IconButton>
          <IconButton label="Paramètres" side="bottom" size="sm" className="rounded-full" onClick={onOpenSettings}>
            <Settings2 size={16} />
          </IconButton>
        </div>
      </div>
    </div>
  );
}
