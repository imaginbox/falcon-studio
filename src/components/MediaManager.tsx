import { useMemo, useState } from "react";
import { Check, Download, Film, Play, Plus, Search, Trash2 } from "lucide-react";
import type { Clip, Mode } from "../types";
import { MODES, MODE_BY_ID } from "../constants";
import { cn } from "../utils/cn";
import { formatTime } from "../utils/media";
import { IconButton } from "./ui/IconButton";
import { Modal } from "./ui/Modal";
import { VideoThumb } from "./ui/VideoThumb";

interface MediaManagerProps {
  clips: Clip[];
  activeId: string | null;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (ids: string[]) => void;
  onClearAll: () => void;
}

type Filter = Mode | "all";
type Sort = "recent" | "oldest";

export function MediaManager({ clips, activeId, onClose, onSelect, onNew, onDelete, onClearAll }: MediaManagerProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<"selected" | "all" | null>(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return clips
      .filter((c) => {
        if (filter !== "all" && c.mode !== filter) return false;
        if (!q) return true;
        return (
          c.prompt.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q) ||
          (c.workflowId ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (sort === "recent" ? b.createdAt - a.createdAt : a.createdAt - b.createdAt));
  }, [clips, query, filter, sort]);

  const allVisibleSelected = list.length > 0 && list.every((c) => selected.has(c.id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      list.forEach((c) => (allVisibleSelected ? next.delete(c.id) : next.add(c.id)));
      return next;
    });

  const open = (id: string) => {
    onSelect(id);
    onClose();
  };

  const download = (clip: Clip) => {
    const a = document.createElement("a");
    a.href = clip.url;
    a.download = `falcon-${clip.id}.mp4`;
    a.target = "_blank";
    a.rel = "noopener";
    a.click();
  };

  const confirmDelete = () => {
    if (confirm === "all") onClearAll();
    else if (confirm === "selected") onDelete([...selected]);
    setSelected(new Set());
    setConfirm(null);
  };

  return (
    <Modal
      onClose={onClose}
      className="w-[min(1120px,95vw)]"
      icon={
        <>
          <Film size={17} className="text-[#D2FF00]" />
          <span className="text-sm font-semibold text-white">Gestionnaire de vidéos</span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-400">{clips.length}</span>
        </>
      }
      headerRight={
        <button
          type="button"
          onClick={() => {
            onNew();
            onClose();
          }}
          className="mr-1 flex h-8 items-center gap-1.5 rounded-full bg-[#D2FF00] px-3 text-[11px] font-bold text-black transition hover:brightness-110 active:scale-95"
        >
          <Plus size={14} />
          Nouvelle vidéo
        </button>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Barre d'outils */}
        <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] p-3">
          <div className="relative min-w-[190px] flex-1">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un prompt ou un identifiant…"
              className="h-9 w-full rounded-xl bg-black/35 pl-9 pr-3 text-[12px] text-zinc-200 outline-none ring-1 ring-white/10 placeholder:text-zinc-600 focus:ring-[#D2FF00]/50"
            />
          </div>

          <div className="flex items-center gap-0.5 rounded-full bg-black/35 p-1">
            {(["all", ...MODES.map((m) => m.id)] as Filter[]).map((id) => {
              const label = id === "all" ? "Toutes" : MODE_BY_ID[id].label;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[10px] font-semibold transition",
                    filter === id ? "bg-[#D2FF00] text-black" : "text-zinc-400 hover:bg-white/10 hover:text-white",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            aria-label="Trier"
            className="h-9 rounded-xl bg-black/35 px-2 text-[11px] text-zinc-300 outline-none ring-1 ring-white/10"
          >
            <option value="recent">Plus récentes</option>
            <option value="oldest">Plus anciennes</option>
          </select>

          <button
            type="button"
            onClick={toggleAll}
            disabled={!list.length}
            className="h-9 rounded-xl px-2.5 text-[11px] text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            {allVisibleSelected ? "Tout désélectionner" : "Tout sélectionner"}
          </button>

          <button
            type="button"
            onClick={() => setConfirm("selected")}
            disabled={!selected.size}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-red-500/15 px-3 text-[11px] font-semibold text-red-300 transition hover:bg-red-500/25 disabled:opacity-40"
          >
            <Trash2 size={13} />
            Supprimer ({selected.size})
          </button>
        </div>

        {/* Grille */}
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-3">
          {list.length === 0 ? (
            <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 text-zinc-600">
              <Film size={34} />
              <p className="text-[13px] text-zinc-400">
                {clips.length ? "Aucune vidéo ne correspond à ce filtre." : "Aucune vidéo pour le moment."}
              </p>
              <button
                type="button"
                onClick={() => {
                  onNew();
                  onClose();
                }}
                className="flex items-center gap-1.5 rounded-full bg-[#D2FF00] px-3.5 py-2 text-[11px] font-bold text-black"
              >
                <Plus size={14} />
                Créer une vidéo
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((c) => {
                const Icon = MODE_BY_ID[c.mode].icon;
                return (
                  <div
                    key={c.id}
                    className={cn(
                      "group overflow-hidden rounded-2xl border bg-black/25 transition-all",
                      selected.has(c.id) ? "border-[#D2FF00]/70 shadow-[0_0_20px_-6px_rgba(210,255,0,0.45)]" : "border-white/[0.07] hover:border-white/20",
                      activeId === c.id && !selected.has(c.id) && "border-[#D2FF00]/30",
                    )}
                  >
                    <div className="relative">
                      <button type="button" onClick={() => open(c.id)} className="block w-full text-left" aria-label={`Lire ${c.id}`}>
                        <VideoThumb src={c.url} start={c.start} duration={c.duration} fx={c.fx} className="aspect-video w-full" hoverPlay={false} />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggle(c.id)}
                        aria-label={selected.has(c.id) ? "Désélectionner" : "Sélectionner"}
                        className={cn(
                          "absolute left-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-md border backdrop-blur-sm transition",
                          selected.has(c.id) ? "border-[#D2FF00] bg-[#D2FF00] text-black" : "border-white/30 bg-black/50 text-transparent hover:border-white/60",
                        )}
                      >
                        <Check size={13} />
                      </button>
                      <span className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200 backdrop-blur-sm">
                        <Icon size={10} className="text-[#D2FF00]" />
                        {MODE_BY_ID[c.mode].label}
                      </span>
                      <span className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 backdrop-blur-sm">
                        {formatTime(c.duration)}
                      </span>
                    </div>

                    <div className="p-3">
                      <p className="line-clamp-2 min-h-[34px] text-[12px] leading-snug text-zinc-300">{c.prompt || "Sans description"}</p>
                      <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-zinc-500">
                        <span className="truncate">{new Date(c.createdAt).toLocaleString()}</span>
                        <span className="shrink-0 font-mono text-zinc-400">
                          {c.resolution} · {c.ratio}
                        </span>
                      </div>
                      <div className="mt-3 flex items-center gap-1">
                        <IconButton label="Lire la vidéo" size="xs" onClick={() => open(c.id)}>
                          <Play size={13} />
                        </IconButton>
                        <IconButton label="Télécharger" size="xs" onClick={() => download(c)}>
                          <Download size={13} />
                        </IconButton>
                        <div className="flex-1" />
                        <IconButton
                          label="Supprimer"
                          size="xs"
                          className="text-red-400 hover:text-red-300"
                          onClick={() => {
                            setSelected(new Set([c.id]));
                            setConfirm("selected");
                          }}
                        >
                          <Trash2 size={13} />
                        </IconButton>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.07] px-4 py-2.5 text-[10px] text-zinc-500">
          <span>{list.length} vidéo(s) affichée(s) · {selected.size} sélectionnée(s)</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirm("all")}
              disabled={!clips.length}
              className="text-red-400/80 transition hover:text-red-300 disabled:opacity-40"
            >
              Vider la bibliothèque
            </button>
          </div>
        </div>
      </div>

      {confirm && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/75 p-4" onMouseDown={() => setConfirm(null)}>
          <div className="w-[400px] rounded-2xl glass p-5 animate-pop" onMouseDown={(e) => e.stopPropagation()}>
            <h3 className="text-[15px] font-semibold text-white">Supprimer des vidéos ?</h3>
            <p className="mt-2 text-[12px] leading-relaxed text-zinc-400">
              {confirm === "all"
                ? `Les ${clips.length} vidéos de la bibliothèque et leurs fichiers seront supprimés.`
                : `${selected.size} vidéo${selected.size > 1 ? "s" : ""} et ${selected.size > 1 ? "leurs fichiers" : "son fichier"} seront supprimés.`}{" "}
              Cette action est irréversible.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirm(null)}
                className="rounded-xl px-3.5 py-2 text-[12px] text-zinc-300 transition hover:bg-white/10"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="flex items-center gap-1.5 rounded-xl bg-red-500 px-3.5 py-2 text-[12px] font-semibold text-white transition hover:bg-red-400"
              >
                <Trash2 size={13} />
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
