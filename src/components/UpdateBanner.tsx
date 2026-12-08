import { useEffect, useState } from "react";
import { Download, Rocket, X } from "lucide-react";
import type { UpdateState } from "../desktop";

export function UpdateBanner() {
  const desktop = typeof window !== "undefined" ? window.falconDesktop : undefined;
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);

  useEffect(() => {
    if (!desktop) return;
    const off = desktop.on("update:state", (payload: UpdateState) => setUpdate(payload));
    desktop.getUpdateState().then(setUpdate).catch(() => {});
    return off;
  }, [desktop]);

  if (!desktop || !update) return null;

  const dismissKey = update.version ?? "error";
  if (dismissedVersion === dismissKey) return null;

  if (update.state === "downloading" || update.state === "available") {
    return (
      <div className="pointer-events-auto absolute left-1/2 top-[62px] z-[40] w-[min(430px,88vw)] -translate-x-1/2 rounded-2xl glass p-3 animate-rise">
        <div className="flex items-center gap-2.5">
          <Download size={15} className="shrink-0 animate-pulse text-[#D2FF00]" />
          <span className="flex-1 text-[12px] text-zinc-200">
            Mise à jour {update.version ?? ""} en cours de téléchargement
            {update.state === "downloading" && <span className="font-mono text-zinc-400"> · {update.percent} %</span>}
          </span>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-[#D2FF00] transition-all duration-300"
            style={{ width: `${update.state === "downloading" ? update.percent : 5}%` }}
          />
        </div>
      </div>
    );
  }

  if (update.state === "ready") {
    return (
      <div className="pointer-events-auto absolute left-1/2 top-[62px] z-[40] flex w-[min(430px,88vw)] -translate-x-1/2 items-center gap-3 rounded-2xl glass p-3 animate-rise">
        <Rocket size={16} className="shrink-0 text-emerald-400" />
        <span className="flex-1 text-[12px] text-zinc-100">
          Mise à jour <span className="font-mono text-[#D2FF00]">{update.version}</span> prête
        </span>
        <button
          type="button"
          onClick={() => desktop.installUpdate()}
          className="rounded-lg bg-[#D2FF00] px-3 py-1.5 text-[11px] font-bold text-black transition hover:brightness-110"
        >
          Redémarrer
        </button>
        <button type="button" onClick={() => setDismissedVersion(dismissKey)} aria-label="Plus tard" className="text-zinc-500 hover:text-white">
          <X size={15} />
        </button>
      </div>
    );
  }

  if (update.state === "error") {
    return (
      <div className="pointer-events-auto absolute left-1/2 top-[62px] z-[40] flex w-[min(430px,88vw)] -translate-x-1/2 items-center gap-3 rounded-2xl glass p-3 animate-rise">
        <span className="flex-1 truncate text-[12px] text-red-300">Mise à jour impossible : {update.error}</span>
        <button type="button" onClick={() => setDismissedVersion(dismissKey)} aria-label="Fermer" className="text-zinc-500 hover:text-white">
          <X size={15} />
        </button>
      </div>
    );
  }

  return null;
}
