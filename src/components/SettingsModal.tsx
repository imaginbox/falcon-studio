import { useState } from "react";
import { Sparkles } from "lucide-react";
import { DirectorSettings } from "./DirectorSettings";
import { UpdatePanel } from "./UpdatePanel";
import { Check, ChevronRight, FlaskConical, Loader2, Plug, Play, RefreshCw, Repeat, RotateCcw, Server, SkipForward, Settings2, Wifi, Workflow, type LucideIcon } from "lucide-react";
import { api, DEFAULT_API_URL } from "../services/apiService";
import type { ApiMode, BackendStatus, Settings } from "../types";
import { cn } from "../utils/cn";
import { Modal } from "./ui/Modal";
import { IconButton } from "./ui/IconButton";
import { Tip } from "./ui/Tip";

interface Props {
  settings: Settings;
  apiMode: ApiMode;
  status: BackendStatus;
  initialTab?: "studio" | "director" | "update";
  onApply: (s: Settings) => void;
  onClose: () => void;
  onOpenMapper: () => void;
  toast?: (kind: "ok" | "error" | "info", message: string) => void;
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", on ? "bg-[#D2FF00]" : "bg-white/10")}
    >
      <span className={cn("absolute top-0.5 h-5 w-5 rounded-full shadow transition-all", on ? "left-[22px] bg-black" : "left-0.5 bg-zinc-300")} />
    </button>
  );
}

function Row({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.03] px-4 py-3">
      <Tip label={label} side="right">
        <span className="flex items-center text-zinc-400">
          <Icon size={17} />
        </span>
      </Tip>
      {children}
    </div>
  );
}

export function SettingsModal({ settings, apiMode, status, initialTab = "studio", onApply, onClose, onOpenMapper, toast }: Props) {
  const [tab, setTab] = useState<"studio" | "director" | "update">(initialTab);
  const noop = () => {};
  const [draft, setDraft] = useState<Settings>(settings);
  const [test, setTest] = useState<"idle" | "busy" | "ok" | "ko">("idle");
  const [comfyTest, setComfyTest] = useState<"idle" | "busy" | "ok" | "ko">("idle");
  const patch = (p: Partial<Settings>) => setDraft((d) => ({ ...d, ...p }));

  const runTest = async () => {
    setTest("busy");
    setTest((await api.ping(draft.apiUrl)) ? "ok" : "ko");
  };

  const runComfyTest = async () => {
    setComfyTest("busy");
    try {
      const res = await api.getComfyStatus();
      setComfyTest(res.connected ? "ok" : "ko");
    } catch {
      setComfyTest("ko");
    }
  };

  const comfyOnline = apiMode === "live" && status.comfy;

  return (
    <Modal
      onClose={onClose}
      className="w-[min(460px,94vw)]"
      icon={<Settings2 size={16} className="text-[#D2FF00]" />}
      headerRight={
        <div className="mr-2 flex items-center gap-0.5 rounded-full bg-black/30 p-0.5">
          <button
            type="button"
            onClick={() => setTab("studio")}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold transition-all",
              tab === "studio" ? "bg-[#D2FF00] text-black" : "text-zinc-400 hover:text-white",
            )}
          >
            <Settings2 size={12} /> Studio
          </button>
          <button
            type="button"
            onClick={() => setTab("director")}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold transition-all",
              tab === "director" ? "bg-[#D2FF00] text-black" : "text-zinc-400 hover:text-white",
            )}
          >
            <Sparkles size={12} /> AI Director
          </button>
          <button
            type="button"
            onClick={() => setTab("update")}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold transition-all",
              tab === "update" ? "bg-[#D2FF00] text-black" : "text-zinc-400 hover:text-white",
            )}
          >
            <RefreshCw size={12} /> Mises à jour
          </button>
        </div>
      }
    >
      {tab === "director" ? (
        <DirectorSettings toast={toast ?? noop} />
      ) : tab === "update" ? (
        <UpdatePanel />
      ) : (
      <div className="space-y-2 p-4">
        <button
          type="button"
          onClick={onOpenMapper}
          className="group flex h-14 w-full items-center gap-3 rounded-2xl border border-[#D2FF00]/25 bg-[#D2FF00]/[0.06] px-4 text-left transition-all hover:border-[#D2FF00]/60 hover:bg-[#D2FF00]/10 active:scale-[0.99]"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D2FF00]/15 text-[#D2FF00]">
            <Workflow size={18} />
          </span>
          <span className="flex-1 font-display text-[13px] font-bold tracking-[0.2em] text-white">WORKFLOW MAPPER</span>
          <ChevronRight size={18} className="text-zinc-500 transition-transform group-hover:translate-x-0.5 group-hover:text-[#D2FF00]" />
        </button>

        <Row icon={Server} label="API locale">
          <div className="flex flex-1 items-center gap-2">
            <input
              value={draft.apiUrl}
              onChange={(e) => {
                patch({ apiUrl: e.target.value });
                setTest("idle");
              }}
              spellCheck={false}
              className="h-9 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 font-mono text-xs text-zinc-200 outline-none focus:border-[#D2FF00]/50"
            />
            <IconButton label="Tester la connexion" size="sm" onClick={runTest}>
              {test === "busy" ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Plug size={15} className={test === "ok" ? "text-emerald-400" : test === "ko" ? "text-red-400" : undefined} />
              )}
            </IconButton>
          </div>
        </Row>

        {draft.apiUrl.includes("8188") && (
          <p className="px-1 text-[10px] leading-relaxed text-amber-400/90">
            L'API locale doit être le backend Falcon (127.0.0.1:8000). L'adresse 8188 est celle de ComfyUI : indiquez-la dans le champ dédié ci-dessous.
          </p>
        )}

        <Row icon={Wifi} label="ComfyUI · état de connexion">
          <div className="flex flex-1 items-center justify-end gap-2">
            <span
              className={cn(
                "h-2 w-2 shrink-0 rounded-full",
                comfyOnline ? "bg-emerald-400 shadow-[0_0_10px_2px_rgba(52,211,153,0.5)]" : "bg-red-500 shadow-[0_0_10px_2px_rgba(239,68,68,0.4)]",
              )}
            />
            <span className={cn("flex-1 truncate text-right text-[11px] font-semibold", comfyOnline ? "text-emerald-400" : "text-red-400")}>
              {comfyOnline ? "Connecté" : apiMode === "live" ? "Hors ligne" : "Backend hors ligne"}
            </span>
            <IconButton label="Tester ComfyUI" size="sm" onClick={runComfyTest}>
              {comfyTest === "busy" ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Plug size={15} className={comfyTest === "ok" ? "text-emerald-400" : comfyTest === "ko" ? "text-red-400" : undefined} />
              )}
            </IconButton>
          </div>
        </Row>

        <Row icon={Plug} label="URL ComfyUI (utilisée par le backend)">
          <input
            value={draft.comfyUrl}
            onChange={(e) => {
              patch({ comfyUrl: e.target.value });
              setComfyTest("idle");
            }}
            spellCheck={false}
            className="h-9 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 font-mono text-xs text-zinc-200 outline-none focus:border-[#D2FF00]/50"
          />
        </Row>

        <Row icon={FlaskConical} label="Forcer le mode Preview (mock)">
          <Toggle on={draft.forceMock} onChange={(v) => patch({ forceMock: v })} />
        </Row>
        <Row icon={Play} label="Lecture automatique">
          <Toggle on={draft.autoplay} onChange={(v) => patch({ autoplay: v })} />
        </Row>
        <Row icon={Repeat} label="Lecture en boucle">
          <Toggle on={draft.loop} onChange={(v) => patch({ loop: v })} />
        </Row>
        <Row icon={SkipForward} label="Enchaîner les clips de la timeline">
          <Toggle on={draft.autoNext} onChange={(v) => patch({ autoNext: v })} />
        </Row>
      </div>
      )}

      {tab === "studio" && (
      <div className="flex h-14 items-center justify-between border-t border-white/[0.07] px-4">
        <span className="flex items-center gap-2 font-mono text-[11px] text-zinc-500">
          <span className={cn("h-1.5 w-1.5 rounded-full", apiMode === "live" ? "bg-emerald-400" : apiMode === "mock" ? "bg-red-500" : "bg-amber-400")} />
          {apiMode.toUpperCase()}
        </span>
        <div className="flex items-center gap-1.5">
          <IconButton label="Valeurs par défaut" size="sm" onClick={() => setDraft({ ...draft, apiUrl: DEFAULT_API_URL, comfyUrl: "http://127.0.0.1:8188", forceMock: false })}>
            <RotateCcw size={15} />
          </IconButton>
          <Tip label="Appliquer" side="top">
            <button
              onClick={() => {
                onApply(draft);
                onClose();
              }}
              className="flex h-9 items-center rounded-full bg-[#D2FF00] px-4 text-black transition-all hover:brightness-105 active:scale-95"
            >
              <Check size={16} strokeWidth={2.5} />
            </button>
          </Tip>
        </div>
      </div>
      )}
    </Modal>
  );
}
