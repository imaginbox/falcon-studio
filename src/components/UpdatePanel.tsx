import { useEffect, useState } from "react";
import { AlertCircle, Check, Download, RefreshCw, Rocket } from "lucide-react";
import type { UpdateState } from "../desktop";
import { cn } from "../utils/cn";

const INITIAL: UpdateState = { state: "idle", version: null, percent: 0, error: null, lastCheck: null };

export function UpdatePanel() {
  const desktop = typeof window !== "undefined" ? window.falconDesktop : undefined;
  const [update, setUpdate] = useState<UpdateState>(INITIAL);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!desktop) return;
    const off = desktop.on("update:state", (payload: UpdateState) => setUpdate(payload));
    desktop.getUpdateState().then(setUpdate).catch(() => {});
    return off;
  }, [desktop]);

  const check = async () => {
    if (!desktop) return;
    setBusy(true);
    try {
      await desktop.checkForUpdates();
    } finally {
      setBusy(false);
    }
  };

  if (!desktop) {
    return (
      <div className="p-4 text-[12px] leading-relaxed text-zinc-400">
        La vérification des mises à jour est disponible dans l'application installée.
      </div>
    );
  }

  const status = {
    idle: { text: "Aucune vérification effectuée", className: "text-zinc-400" },
    checking: { text: "Vérification en cours…", className: "text-amber-300" },
    available: { text: `Version ${update.version ?? ""} disponible`, className: "text-[#D2FF00]" },
    downloading: { text: `Téléchargement ${update.percent} %`, className: "text-[#D2FF00]" },
    ready: { text: `Version ${update.version ?? ""} prête à installer`, className: "text-emerald-400" },
    current: { text: "Vous utilisez la dernière version", className: "text-emerald-400" },
    error: { text: "Vérification impossible", className: "text-red-400" },
  }[update.state];

  return (
    <div className="space-y-3 p-4">
      <div className="rounded-2xl bg-white/[0.03] p-4">
        <div className="flex items-center justify-between">
          <span className="text-[12px] text-zinc-400">Version installée</span>
          <span className="font-mono text-[12px] text-white">{desktop.getVersion()}</span>
        </div>
        <div className="mt-2 flex items-center justify-between">
          <span className="text-[12px] text-zinc-400">État</span>
          <span className={cn("flex items-center gap-1.5 text-[12px] font-semibold", status.className)}>
            {update.state === "checking" && <RefreshCw size={13} className="animate-spin" />}
            {update.state === "downloading" && <Download size={13} />}
            {update.state === "ready" && <Rocket size={13} />}
            {update.state === "current" && <Check size={13} />}
            {update.state === "error" && <AlertCircle size={13} />}
            {status.text}
          </span>
        </div>

        {(update.state === "available" || update.state === "downloading") && (
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#D2FF00] transition-all duration-300"
              style={{ width: `${update.state === "downloading" ? update.percent : 4}%` }}
            />
          </div>
        )}

        {update.state === "error" && update.error && (
          <p className="mt-2 break-words text-[11px] text-red-300/80">{update.error}</p>
        )}

        {update.lastCheck && (
          <p className="mt-3 text-[10px] text-zinc-600">
            Dernière vérification : {new Date(update.lastCheck).toLocaleString()}
          </p>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={check}
          disabled={busy || update.state === "checking" || update.state === "downloading"}
          className="flex h-9 flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 text-[12px] font-semibold text-zinc-200 transition hover:bg-white/15 disabled:opacity-40"
        >
          <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
          Vérifier maintenant
        </button>
        {update.state === "ready" && (
          <button
            type="button"
            onClick={() => desktop.installUpdate()}
            className="flex h-9 flex-1 items-center justify-center gap-2 rounded-xl bg-[#D2FF00] text-[12px] font-bold text-black transition hover:brightness-110"
          >
            <Rocket size={14} />
            Redémarrer
          </button>
        )}
      </div>

      <p className="text-[10px] leading-relaxed text-zinc-600">
        Le téléchargement est incrémental : seules les parties modifiées sont récupérées. L'installation se fait
        silencieusement au redémarrage, sans réinstallation manuelle ni perte de vos vidéos.
      </p>
    </div>
  );
}
