import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  Cpu,
  Eye,
  EyeOff,
  Gem,
  Globe,
  KeyRound,
  Loader2,
  Plug,
  RefreshCw,
  Save,
  Waves,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { api } from "../services/apiService";
import { DIRECTOR_PRESETS, DIRECTOR_SYSTEM_PROMPT, LOCAL_SERVERS } from "../constants";
import type { DirectorConfig, DirectorPreset } from "../types";
import { cn } from "../utils/cn";
import { IconButton } from "./ui/IconButton";
import { Tip } from "./ui/Tip";

const PRESET_ICONS: Record<DirectorPreset, LucideIcon> = {
  local: Cpu,
  openrouter: Globe,
  groq: Zap,
  deepseek: Waves,
  gemini: Gem,
  custom: Plug,
};

interface Props {
  toast: (kind: "ok" | "error" | "info", message: string) => void;
}

export function DirectorSettings({ toast }: Props) {
  const [cfg, setCfg] = useState<DirectorConfig>({
    preset: "local",
    server: "ollama",
    base_url: "http://127.0.0.1:11434/v1",
    api_key: "",
    model: "",
    system_prompt: DIRECTOR_SYSTEM_PROMPT,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState<"idle" | "busy" | "ok" | "ko">("idle");
  const [testError, setTestError] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelError, setModelError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api.getDirectorConfig().then((c) => {
      if (cancelled) return;
      setCfg({ ...c, system_prompt: c.system_prompt || DIRECTOR_SYSTEM_PROMPT });
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const patch = (p: Partial<DirectorConfig>) => {
    setCfg((c) => ({ ...c, ...p }));
    setTest("idle");
  };

  const pickPreset = (id: DirectorPreset) => {
    const def = DIRECTOR_PRESETS.find((d) => d.id === id);
    if (!def) return;
    patch({ preset: id, base_url: def.base || cfg.base_url, model: def.model || cfg.model });
  };

  const pickServer = (id: string) => {
    const def = LOCAL_SERVERS.find((d) => d.id === id);
    if (!def) return;
    patch({ server: id, base_url: def.base });
  };

  const runTest = async () => {
    setTest("busy");
    setTestError("");
    try {
      const r = await api.testDirector(cfg);
      setTest(r.ok ? "ok" : "ko");
      if (!r.ok) setTestError(r.error || "connexion impossible");
    } catch (e) {
      setTest("ko");
      setTestError((e as Error).message.slice(0, 120));
    }
  };

  const loadModels = async () => {
    setLoadingModels(true);
    setModelError("");
    try {
      const res = await api.listDirectorModels(cfg);
      setModels(res.models ?? []);
      if (!res.models?.length) setModelError("Aucun modèle renvoyé par le fournisseur.");
    } catch (e) {
      setModels([]);
      setModelError((e as Error).message.slice(0, 160));
    } finally {
      setLoadingModels(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.saveDirectorConfig(cfg);
      toast("ok", "Profil AI Director enregistré");
    } catch (e) {
      toast("error", (e as Error).message.slice(0, 120));
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    "h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 font-mono text-[12px] text-zinc-200 outline-none transition-colors focus:border-[#D2FF00]/50";

  if (loading) {
    return (
      <div className="space-y-2 p-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-11 animate-pulse rounded-2xl bg-white/[0.04]" />
        ))}
      </div>
    );
  }

  return (
    <div className="thin-scroll space-y-3 overflow-y-auto p-4">
      <div className="rounded-2xl border border-[#D2FF00]/25 bg-[#D2FF00]/[0.06] p-3 text-[11px] leading-relaxed text-zinc-300">
        Pour un scénario vraiment créatif, connectez un LLM performant : <span className="font-semibold text-[#D2FF00]">DeepSeek</span>, <span className="font-semibold text-[#D2FF00]">Groq</span>, <span className="font-semibold text-[#D2FF00]">OpenRouter</span> ou <span className="font-semibold text-[#D2FF00]">Gemini</span> avec une clé API. Sans modèle joignable, Falcon utilise un générateur local de secours (beaucoup plus simple).
      </div>
      {/* Presets */}
      <div className="flex flex-wrap gap-1.5">
        {DIRECTOR_PRESETS.map((d) => {
          const Icon = PRESET_ICONS[d.id];
          const on = cfg.preset === d.id;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => pickPreset(d.id)}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-medium transition-all duration-150",
                on
                  ? "border-[#D2FF00]/50 bg-[#D2FF00]/10 text-[#D2FF00]"
                  : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-white",
              )}
            >
              <Icon size={13} />
              {d.label}
            </button>
          );
        })}
      </div>

      {/* Local sub-server */}
      {cfg.preset === "local" && (
        <div className="flex items-center gap-1 rounded-xl bg-black/30 p-1 animate-pop">
          {LOCAL_SERVERS.map((ls) => (
            <button
              key={ls.id}
              type="button"
              onClick={() => pickServer(ls.id)}
              className={cn(
                "h-7 flex-1 rounded-lg font-mono text-[11px] transition-all",
                cfg.server === ls.id ? "bg-[#D2FF00] font-semibold text-black" : "text-zinc-400 hover:text-white",
              )}
            >
              {ls.label}
            </button>
          ))}
        </div>
      )}

      {/* Base URL */}
      <div className="relative">
        <Globe size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
        <input
          className={cn(inputCls, "pl-9")}
          placeholder="http://127.0.0.1:11434/v1"
          spellCheck={false}
          value={cfg.base_url}
          onChange={(e) => patch({ base_url: e.target.value })}
          aria-label="Base URL"
        />
      </div>

      {/* API key + model */}
      <div className="grid grid-cols-2 gap-2">
        <div className="relative">
          <KeyRound size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            className={cn(inputCls, "pl-9 pr-9")}
            type={showKey ? "text" : "password"}
            placeholder={DIRECTOR_PRESETS.find((d) => d.id === cfg.preset)?.needKey ? "sk-…" : "optionnel (local)"}
            spellCheck={false}
            value={cfg.api_key}
            onChange={(e) => patch({ api_key: e.target.value })}
            aria-label="API Key"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-zinc-500 transition-colors hover:text-white"
            aria-label={showKey ? "Masquer" : "Afficher"}
          >
            {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>
        <div className="relative">
          <Cpu size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            className={cn(inputCls, "pl-9")}
            placeholder="nom du modèle"
            spellCheck={false}
            value={cfg.model}
            onChange={(e) => patch({ model: e.target.value })}
            aria-label="Modèle"
          />
        </div>
        <div className="flex items-center gap-2">
          <select
            value={cfg.model}
            onChange={(e) => patch({ model: e.target.value })}
            aria-label="Choisir un modèle"
            className={cn(inputCls, "min-w-0 flex-1")}
          >
            <option value="">{models.length ? "Choisir un modèle…" : "Modèles suggérés / chargés…"}</option>
            {(models.length
              ? models
              : [
                  "openai/gpt-4o-mini",
                  "deepseek/deepseek-chat",
                  "meta-llama/llama-3.3-70b-instruct",
                  "google/gemini-2.0-flash-001",
                  "openrouter/auto",
                ]
            ).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <IconButton label="Charger les modèles du fournisseur" size="sm" onClick={loadModels} disabled={loadingModels}>
            {loadingModels ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          </IconButton>
        </div>
        {modelError && <p className="px-1 text-[10px] text-red-300/80">Modèles : {modelError}</p>}
        {cfg.model === "openrouter/auto" && (
          <p className="px-1 text-[10px] text-amber-300/80">
            « openrouter/auto » échoue parfois. Choisissez un modèle concret dans la liste ci-dessus.
          </p>
        )}
      </div>

      {/* Test */}
      <div className="flex items-center justify-between rounded-2xl bg-white/[0.03] px-3 py-2.5">
        <Tip label={test === "ko" ? testError : "Valider le profil LLM"} side="top">
          <button
            type="button"
            onClick={runTest}
            className="flex h-9 items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.05] px-3.5 text-[12px] font-medium text-zinc-200 transition-all hover:bg-white/10 active:scale-95"
          >
            <span
              className={cn(
                "h-2 w-2 rounded-full transition-all",
                test === "ok" && "bg-emerald-400 shadow-[0_0_10px_2px_rgba(52,211,153,0.55)]",
                test === "ko" && "bg-red-500 shadow-[0_0_10px_2px_rgba(239,68,68,0.45)]",
                test === "busy" && "bg-amber-400 animate-pulse",
                test === "idle" && "bg-white/20",
              )}
            />
            {test === "busy" ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} className="text-[#D2FF00]" />}
            Test Connection
          </button>
        </Tip>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="flex h-9 items-center gap-2 rounded-xl bg-[#D2FF00] px-4 text-[12px] font-bold text-black transition-all hover:brightness-105 active:scale-95 disabled:opacity-50"
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} strokeWidth={2.4} />}
          Enregistrer
        </button>
      </div>
      {test === "ko" && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] leading-relaxed text-red-200">
          <strong>Test échoué :</strong> {testError}
          <span className="mt-1 block text-red-300/70">
            Vérifiez la clé API, le modèle choisi et que le fournisseur est joignable depuis cette machine.
          </span>
        </div>
      )}
      {test === "ok" && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
          Connexion validée avec le modèle « {cfg.model || "par défaut"} ».
        </div>
      )}

      {/* System prompt */}
      <div className="overflow-hidden rounded-2xl bg-white/[0.03]">
        <button
          type="button"
          onClick={() => setPromptOpen((o) => !o)}
          className="flex h-11 w-full items-center justify-between px-3.5 text-left text-[12px] font-medium text-zinc-300 transition-colors hover:text-white"
        >
          <span className="flex items-center gap-2">
            <Check size={14} className="text-[#D2FF00]" />
            System Prompt
            <span className="font-mono text-[10px] text-zinc-600">{cfg.system_prompt.length} chars</span>
          </span>
          <ChevronDown size={15} className={cn("text-zinc-500 transition-transform", promptOpen && "rotate-180")} />
        </button>
        {promptOpen && (
          <div className="border-t border-white/[0.06] p-2.5 animate-fade">
            <textarea
              rows={10}
              spellCheck={false}
              value={cfg.system_prompt}
              onChange={(e) => patch({ system_prompt: e.target.value })}
              className="thin-scroll w-full resize-none rounded-xl border border-white/10 bg-black/30 p-3 font-mono text-[11px] leading-relaxed text-zinc-300 outline-none focus:border-[#D2FF00]/50"
            />
            <div className="mt-1.5 flex justify-end">
              <IconButton label="Restaurer les règles par défaut" size="xs" onClick={() => patch({ system_prompt: DIRECTOR_SYSTEM_PROMPT })}>
                <RotateIcon />
              </IconButton>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function RotateIcon() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}
