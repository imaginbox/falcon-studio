import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clapperboard,
  Copy,
  Loader2,
  Music2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api } from "../services/apiService";
import type { Scenario, StoryboardClip } from "../types";
import { cn } from "../utils/cn";
import { IconButton } from "./ui/IconButton";
import { Modal } from "./ui/Modal";

interface Props {
  onClose: () => void;
  onApply: (scenes: StoryboardClip[], idea: string) => void;
  onOpenDirector: () => void;
  toast: (kind: "ok" | "error" | "info", message: string) => void;
}

const STORAGE_KEY = "falcon.scenarios.v1";
const uid = () => Math.random().toString(36).slice(2, 10);

const emptyScene = (index: number): StoryboardClip => ({
  index,
  prompt: "",
  camera: "",
  narration: "",
  dialogue: "",
  voice: "",
  music: "",
  sfx: "",
  duration: 5,
});

function Field({ label, value, onChange, placeholder, mono }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        className={cn(
          "h-9 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-[12px] text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-[#D2FF00]/50",
          mono && "font-mono text-[11px]",
        )}
      />
    </label>
  );
}

export function ScenarioStudio({ onClose, onApply, onOpenDirector, toast }: Props) {
  const [idea, setIdea] = useState("");
  const [styleHint, setStyleHint] = useState("");
  const [count, setCount] = useState(3);
  const [title, setTitle] = useState("");
  const [logline, setLogline] = useState("");
  const [scenes, setScenes] = useState<StoryboardClip[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Scenario[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [source, setSource] = useState<"llm" | "fallback" | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSaved(parsed);
      }
    } catch {
      /* ignore */
    }
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  const persist = (items: Scenario[]) => {
    setSaved(items);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      /* ignore */
    }
  };

  const generate = async () => {
    if (!idea.trim()) return toast("info", "Décris d'abord ton idée de départ");
    setBusy(true);
    try {
      const res = await api.directorExpand({
        idea: idea.trim(),
        numSegments: count,
        mode: "t2v",
        styleHint: styleHint.trim(),
      });
      const clean = res.clips.map((c, i) => ({ ...c, index: i + 1, duration: 5 }));
      setScenes(clean);
      setSource(res.source);
      setTitle(res.title || idea.trim().slice(0, 48));
      setLogline(res.logline || "");
      setCurrentId(null);
      toast("ok", res.source === "fallback" ? "Scénario de secours généré" : "Scénario généré par l'agent");
    } catch (e) {
      toast("error", ((e as Error).message || "Génération impossible").slice(0, 120));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!scenes.length) return toast("info", "Aucune scène à enregistrer");
    const scenario: Scenario = {
      id: currentId ?? uid(),
      title: title.trim() || "Scénario sans titre",
      logline: logline.trim(),
      idea: idea.trim(),
      scenes,
      updatedAt: Date.now(),
    };
    persist([scenario, ...saved.filter((s) => s.id !== scenario.id)].slice(0, 20));
    setCurrentId(scenario.id);
    toast("ok", "Scénario enregistré");
  };

  const load = (id: string) => {
    const s = saved.find((x) => x.id === id);
    if (!s) return;
    setCurrentId(s.id);
    setTitle(s.title);
    setLogline(s.logline);
    setIdea(s.idea);
    setScenes(s.scenes.map((c, i) => ({ ...c, index: i + 1, duration: 5 })));
    setSource(null);
    toast("info", `Scénario « ${s.title} » chargé`);
  };

  const removeSaved = (id: string) => {
    persist(saved.filter((s) => s.id !== id));
    if (currentId === id) setCurrentId(null);
  };

  const patchScene = (index: number, patch: Partial<StoryboardClip>) =>
    setScenes((prev) => prev.map((s) => (s.index === index ? { ...s, ...patch } : s)));

  const move = (index: number, direction: -1 | 1) =>
    setScenes((prev) => {
      const next = [...prev];
      const j = index + direction;
      if (j < 0 || j >= next.length) return prev;
      [next[index], next[j]] = [next[j], next[index]];
      return next.map((s, i) => ({ ...s, index: i + 1 }));
    });

  const duplicate = (index: number) =>
    setScenes((prev) => {
      if (prev.length >= 5) return prev;
      const copy = { ...prev[index], index: prev.length + 1 };
      return [...prev, copy].map((s, i) => ({ ...s, index: i + 1 }));
    });

  const removeScene = (index: number) =>
    setScenes((prev) => prev.filter((s) => s.index !== index).map((s, i) => ({ ...s, index: i + 1 })));

  const addScene = () => setScenes((prev) => (prev.length >= 5 ? prev : [...prev, emptyScene(prev.length + 1)]));

  const speak = (scene: StoryboardClip) => {
    const text = [scene.narration, scene.dialogue].filter(Boolean).join(" — ");
    if (!text) return toast("info", "Ajoute une narration ou un dialogue à cette scène");
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return toast("error", "Synthèse vocale indisponible dans ce navigateur");
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "fr-FR";
    const feminine = /fémin|femme|jeune/i.test(scene.voice ?? "");
    const voices = window.speechSynthesis.getVoices();
    const voice =
      voices.find((v) => v.lang.toLowerCase().startsWith("fr") && (feminine ? /female|zira|virginie|helene/i.test(v.name) : /male|david|thomas|george/i.test(v.name))) ??
      voices.find((v) => v.lang.toLowerCase().startsWith("fr"));
    if (voice) utterance.voice = voice;
    utterance.pitch = feminine ? 1.1 : 0.95;
    utterance.onend = () => setPreview(null);
    utterance.onerror = () => setPreview(null);
    setPreview(scene.index);
    window.speechSynthesis.speak(utterance);
  };

  const stop = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    setPreview(null);
  };

  const apply = () => {
    if (!scenes.length) return toast("info", "Génère d'abord un scénario");
    onApply(scenes, idea);
    onClose();
  };

  return (
    <Modal
      onClose={onClose}
      className="h-[min(880px,94vh)] w-[min(1080px,96vw)]"
      icon={
        <>
          <Clapperboard size={17} className="text-[#D2FF00]" />
          <span className="font-display text-[12px] font-bold tracking-[0.24em] text-white">SCÉNARIO & SCÈNES</span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-400">{scenes.length} scènes · 5 s</span>
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Barre scénarios enregistrés */}
        <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] px-4 py-2.5">
          <select
            value={currentId ?? ""}
            onChange={(e) => e.target.value && load(e.target.value)}
            className="h-9 min-w-[200px] max-w-[340px] flex-1 rounded-xl bg-black/35 px-3 text-[12px] text-zinc-200 outline-none ring-1 ring-white/10"
          >
            <option value="">{saved.length ? "Choisir un scénario enregistré…" : "Aucun scénario enregistré"}</option>
            {saved.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} · {new Date(s.updatedAt).toLocaleDateString()}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setScenes([]);
              setTitle("");
              setLogline("");
              setCurrentId(null);
            }}
            className="h-9 rounded-xl px-3 text-[11px] text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            Nouveau
          </button>
          <IconButton label="Enregistrer le scénario" size="sm" onClick={save} className="rounded-xl">
            <Save size={15} />
          </IconButton>
          <IconButton
            label="Supprimer ce scénario"
            size="sm"
            disabled={!currentId}
            onClick={() => currentId && removeSaved(currentId)}
            className="rounded-xl text-red-400 hover:text-red-300"
          >
            <Trash2 size={15} />
          </IconButton>
        </div>

        {source === "fallback" && (
          <div className="flex flex-wrap items-center gap-3 border-b border-amber-400/20 bg-amber-400/[0.07] px-4 py-2.5">
            <span className="text-[11px] leading-relaxed text-amber-200/90">
              <strong>Mode secours local</strong> : aucun LLM joignable. Les scènes sont inventées par le générateur intégré, moins créatif qu'un vrai modèle.
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDirector();
              }}
              className="ml-auto shrink-0 rounded-lg bg-amber-400/20 px-3 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-400/30"
            >
              Configurer un modèle performant
            </button>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden p-4 lg:flex-row">
          {/* Colonne idée */}
          <div className="flex w-full shrink-0 flex-col gap-3 lg:w-[290px]">
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-semibold text-zinc-300">Ton idée de départ</span>
              <textarea
                value={idea}
                onChange={(e) => setIdea(e.target.value)}
                rows={5}
                placeholder="Ex. Un chef de brigade retrouve une cassette vidéo dans une station de métro abandonnée…"
                className="w-full resize-none rounded-2xl border border-white/10 bg-black/30 p-3 text-[12px] leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#D2FF00]/50"
              />
            </label>
            <Field label="Style / ambiance" value={styleHint} onChange={setStyleHint} placeholder="cinéma noir, néons, 35mm…" />
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-semibold text-zinc-300">Nombre de scènes · {count} × 5 s</span>
              <input
                type="range"
                min={1}
                max={5}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="w-full accent-[#D2FF00]"
              />
            </label>
            <button
              type="button"
              onClick={generate}
              disabled={busy}
              className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-[#D2FF00] text-[12px] font-bold text-black transition hover:brightness-110 disabled:opacity-50"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              {busy ? "L'agent écrit le scénario…" : "Générer le scénario"}
            </button>
            <div className="mt-1 space-y-2 rounded-2xl bg-white/[0.03] p-3">
              <Field label="Titre" value={title} onChange={setTitle} placeholder="Titre du film" />
              <Field label="Logline" value={logline} onChange={setLogline} placeholder="Une phrase pour résumer l'histoire" />
            </div>
            <p className="text-[10px] leading-relaxed text-zinc-600">
              L'agent utilise le fournisseur LLM configuré dans l'onglet AI Director. S'il est injoignable, un scénario de secours cohérent est généré.
            </p>
          </div>

          {/* Colonne scènes */}
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
            {scenes.length === 0 ? (
              <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 text-zinc-600">
                <Clapperboard size={36} />
                <p className="text-[13px] text-zinc-400">Décris une idée, l'agent la découpe en scènes de 5 secondes.</p>
                <button
                  type="button"
                  onClick={() => setScenes([emptyScene(1)])}
                  className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-2 text-[11px] text-zinc-200 hover:bg-white/15"
                >
                  <Plus size={14} /> Ajouter une scène manuellement
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {scenes.map((scene) => (
                  <div key={scene.index} className="rounded-2xl border border-white/[0.07] bg-black/25 p-3">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="flex h-7 items-center rounded-full bg-[#D2FF00]/15 px-2.5 font-mono text-[11px] font-bold text-[#D2FF00]">
                        SCÈNE {scene.index}
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">5 s</span>
                      <div className="flex-1" />
                      <IconButton label="Monter" size="xs" disabled={scene.index === 1} onClick={() => move(scene.index, -1)}>
                        <ArrowUp size={13} />
                      </IconButton>
                      <IconButton label="Descendre" size="xs" disabled={scene.index === scenes.length} onClick={() => move(scene.index, 1)}>
                        <ArrowDown size={13} />
                      </IconButton>
                      <IconButton label="Dupliquer" size="xs" disabled={scenes.length >= 5} onClick={() => duplicate(scene.index)}>
                        <Copy size={13} />
                      </IconButton>
                      <IconButton label="Supprimer la scène" size="xs" className="text-red-400" onClick={() => removeScene(scene.index)}>
                        <Trash2 size={13} />
                      </IconButton>
                    </div>

                    <label className="block">
                      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Prompt vidéo (anglais)</span>
                      <textarea
                        value={scene.prompt}
                        onChange={(e) => patchScene(scene.index, { prompt: e.target.value })}
                        rows={3}
                        spellCheck={false}
                        className="w-full resize-none rounded-xl border border-white/10 bg-black/30 p-2.5 text-[12px] leading-relaxed text-zinc-100 outline-none focus:border-[#D2FF00]/50"
                      />
                    </label>

                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Field label="Caméra" value={scene.camera ?? ""} onChange={(v) => patchScene(scene.index, { camera: v })} placeholder="slow dolly-in, 35mm…" />
                      <Field label="Voix" value={scene.voice ?? ""} onChange={(v) => patchScene(scene.index, { voice: v })} placeholder="voix off masculine, calme" />
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Field label="Narration / voix off" value={scene.narration ?? ""} onChange={(v) => patchScene(scene.index, { narration: v })} placeholder="Texte de la voix off" />
                      <Field label="Dialogue personnage" value={scene.dialogue ?? ""} onChange={(v) => patchScene(scene.index, { dialogue: v })} placeholder="Réplique du personnage" />
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Field label="Musique de fond" value={scene.music ?? ""} onChange={(v) => patchScene(scene.index, { music: v })} placeholder="nappe électronique minimaliste" />
                      <Field label="Bruitages" value={scene.sfx ?? ""} onChange={(v) => patchScene(scene.index, { sfx: v })} placeholder="pas sur le béton, grincement" />
                    </div>

                    <div className="mt-3 flex items-center gap-1.5">
                      <IconButton
                        label="Écouter la narration"
                        size="xs"
                        onClick={() => (preview === scene.index ? stop() : speak(scene))}
                        className={cn(preview === scene.index && "bg-[#D2FF00] text-black")}
                      >
                        {preview === scene.index ? <VolumeX size={13} /> : <Volume2 size={13} />}
                      </IconButton>
                      <span className="flex items-center gap-1 text-[10px] text-zinc-600">
                        <Music2 size={11} /> narration + dialogue · aperçu vocal
                      </span>
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={addScene}
                  disabled={scenes.length >= 5}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 text-[11px] text-zinc-400 transition hover:border-[#D2FF00]/60 hover:text-[#D2FF00] disabled:opacity-40"
                >
                  <Plus size={14} /> Ajouter une scène (5 s)
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Pied */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-t border-white/[0.07] px-4">
          <span className="text-[10px] text-zinc-600">
            {scenes.length}/5 scènes · {(scenes.length * 5)} s au total · le MP4 final dépend des frames du workflow ComfyUI
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-xl px-3 text-[12px] text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={apply}
              disabled={!scenes.length}
              className="flex h-9 items-center gap-2 rounded-xl bg-[#D2FF00] px-4 text-[12px] font-bold text-black transition hover:brightness-110 disabled:opacity-40"
            >
              <Check size={15} /> Envoyer au Studio
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
