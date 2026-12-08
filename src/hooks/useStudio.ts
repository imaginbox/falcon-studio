import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, loadSettings, saveSettings } from "../services/apiService";
import type {
  ApiMode,
  Asset,
  BackendStatus,
  Clip,
  Composer,
  JobState,
  Mode,
  Ratio,
  Resolution,
  Settings,
  StoryboardClip,
  Toast,
  WorkflowInfo,
} from "../types";
import { buildTimeline } from "../utils/timeline";
import { dimensionsFor, randomSeed, revokeAsset, uid } from "../utils/media";

const clipAsset = (clip: Clip): Asset => ({
  id: `clip-${clip.id}`,
  name: clip.id,
  kind: "video",
  url: clip.url,
  clipId: clip.id,
  start: clip.start,
  duration: clip.duration,
  fx: clip.fx,
});

export function useStudio() {
  /* ---------------- infrastructure ---------------- */
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [apiMode, setApiMode] = useState<ApiMode>(api.mode);
  const [status, setStatus] = useState<BackendStatus>(api.status);
  const [workflows, setWorkflows] = useState<WorkflowInfo[]>([]);
  const [clips, setClips] = useState<Clip[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [job, setJob] = useState<JobState | null>(null);
  const [stitching, setStitching] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [invalid, setInvalid] = useState({ prompt: false, zone: false });
  const [focusNonce, setFocusNonce] = useState(0);
  const cancelRef = useRef<(() => void) | null>(null);

  /* ---------------- composer ---------------- */
  const [mode, setModeState] = useState<Mode>("t2v");
  const [prompt, setPrompt] = useState("");
  const [ratio, setRatio] = useState<Ratio>("16:9");
  const [resolution, setResolution] = useState<Resolution>("480p");
  const [segments, setSegments] = useState(1);
  const [seed, setSeed] = useState(() => randomSeed());
  const [seedLocked, setSeedLocked] = useState(false);
  const [workflowId, setWorkflowId] = useState("");
  const [startFrame, setStartFrameState] = useState<Asset | null>(null);
  const [endFrame, setEndFrameState] = useState<Asset | null>(null);
  const [refs, setRefs] = useState<Asset[]>([]);
  const [sourceVideo, setSourceVideoState] = useState<Asset | null>(null);

  /* ---------------- AI Director ---------------- */
  const [storyboard, setStoryboard] = useState<StoryboardClip[] | null>(null);
  const [directorBusy, setDirectorBusy] = useState(false);
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const toast = useCallback((kind: Toast["kind"], message: string) => {
    const id = uid();
    setToasts((t) => [...t.slice(-2), { id, kind, message }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3400);
  }, []);

  /* ---------------- backend connection ---------------- */
  useEffect(() => {
    const offMode = api.on("mode", (m) => setApiMode(m));
    const offStatus = api.on("status", (s) => setStatus({ ...s }));
    const s = loadSettings();
    api.configure({ apiUrl: s.apiUrl, forceMock: s.forceMock });
    api.connect();
    return () => {
      offMode();
      offStatus();
      api.stop();
    };
  }, []);

  // (re)load workflows + history whenever we switch between live / mock
  useEffect(() => {
    if (apiMode === "probing") return;
    let cancelled = false;
    (async () => {
      try {
        const [wf, hist] = await Promise.all([api.listWorkflows(), api.listHistory()]);
        if (cancelled) return;
        setWorkflows(wf);
        setClips(hist);
        setActiveId((prev) => (hist.some((c) => c.id === prev) ? prev : (hist[0]?.id ?? null)));
      } catch {
        if (!cancelled) toast("error", "Chargement impossible");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apiMode, toast]);

  // keep a workflow selected that supports the current mode
  useEffect(() => {
    if (!workflows.length) return;
    const cur = workflows.find((w) => w.id === workflowId);
    if (cur && cur.modes.includes(mode)) return;
    const next = workflows.find((w) => w.modes.includes(mode)) ?? workflows[0];
    setWorkflowId(next.id);
  }, [workflows, mode, workflowId]);

  const refreshWorkflows = useCallback(async () => {
    try {
      setWorkflows(await api.listWorkflows());
    } catch {
      /* ignore */
    }
  }, []);

  const applySettings = useCallback((s: Settings) => {
    setSettings(s);
    saveSettings(s);
    api.configure({ apiUrl: s.apiUrl, forceMock: s.forceMock });
    api.connect().then(() => {
      if (api.isLive) api.setComfyUrl(s.comfyUrl).catch(() => {});
    });
  }, []);

  /* ---------------- derived ---------------- */
  const activeClip = useMemo(() => clips.find((c) => c.id === activeId) ?? null, [clips, activeId]);

  const timeline = useMemo(
    () => (job && job.completed === 0 ? job.timelineBase : buildTimeline(clips, activeId)),
    [job, clips, activeId],
  );

  const nextId = useMemo(() => {
    const i = timeline.findIndex((c) => c.id === activeId);
    return i >= 0 && i < timeline.length - 1 ? timeline[i + 1].id : null;
  }, [timeline, activeId]);

  const compareSrc = useMemo(
    () => (activeClip?.sourceUrl ? { url: activeClip.sourceUrl, start: activeClip.start, fx: activeClip.sourceFx } : null),
    [activeClip],
  );

  const clipLookup = useCallback((id: string) => clips.find((c) => c.id === id), [clips]);

  /* ---------------- composer setters ---------------- */
  const setMode = useCallback(
    (m: Mode) => {
      setModeState(m);
      setStoryboard(null);
      if (m === "edit" && activeClip) setSourceVideoState((prev) => prev ?? clipAsset(activeClip));
    },
    [activeClip],
  );

  const setPromptWrapped = useCallback((v: string) => {
    setPrompt(v);
    setStoryboard(null);
  }, []);

  const setSegmentsWrapped = useCallback((n: number) => {
    setSegments(n);
    setStoryboard((sb) => (sb && sb.length !== n ? null : sb));
  }, []);

  const setStartFrame = useCallback((a: Asset | null) => {
    setStartFrameState((prev) => {
      if (prev && prev !== a) revokeAsset(prev);
      return a;
    });
  }, []);
  const setEndFrame = useCallback((a: Asset | null) => {
    setEndFrameState((prev) => {
      if (prev && prev !== a) revokeAsset(prev);
      return a;
    });
  }, []);
  const setSourceVideo = useCallback((a: Asset | null) => {
    setSourceVideoState((prev) => {
      if (prev && prev !== a) revokeAsset(prev);
      return a;
    });
  }, []);
  const swapFrames = useCallback(() => {
    setStartFrameState(endFrame);
    setEndFrameState(startFrame);
  }, [startFrame, endFrame]);
  const addRefs = useCallback((a: Asset[]) => setRefs((r) => [...r, ...a].slice(0, 4)), []);
  const removeRef = useCallback((id: string) => {
    setRefs((r) => {
      revokeAsset(r.find((x) => x.id === id));
      return r.filter((x) => x.id !== id);
    });
  }, []);

  const composer: Composer = {
    mode,
    setMode,
    prompt,
    setPrompt: setPromptWrapped,
    ratio,
    setRatio,
    resolution,
    setResolution,
    segments,
    setSegments: setSegmentsWrapped,
    seed,
    setSeed,
    seedLocked,
    setSeedLocked,
    workflowId,
    setWorkflowId,
    startFrame,
    endFrame,
    setStartFrame,
    setEndFrame,
    swapFrames,
    refs,
    addRefs,
    removeRef,
    sourceVideo,
    setSourceVideo,
  };

  /* ---------------- actions ---------------- */
  const selectClip = useCallback((id: string) => setActiveId(id), []);

  const flagInvalid = useCallback((p: boolean, z: boolean) => {
    setInvalid({ prompt: p, zone: z });
    window.setTimeout(() => setInvalid({ prompt: false, zone: false }), 700);
  }, []);

  const runDirector = useCallback(async () => {
    if (directorBusy || job) return;
    const idea = prompt.trim();
    if (!idea) {
      flagInvalid(true, false);
      return toast("info", "Decris ton idee d'abord");
    }
    const n = modeRef.current === "edit" ? 1 : segmentsRef.current;
    setDirectorBusy(true);
    try {
      const res = await api.directorExpand({ idea, numSegments: n, mode: modeRef.current, styleHint: "" });
      if (n === 1) {
        setPrompt(res.clips[0]?.prompt || idea);
        setStoryboard(null);
        toast("ok", "Prompt developpe par l'AI Director");
      } else {
        setStoryboard(res.clips);
        toast("ok", `Storyboard ${res.clips.length} plans pret`);
      }
      if (res.source === "fallback") toast("info", "Aucun LLM joignable - storyboard de secours");
    } catch (e) {
      toast("error", ((e as Error).message || "AI Director indisponible").slice(0, 120));
    } finally {
      setDirectorBusy(false);
    }
  }, [directorBusy, job, prompt, flagInvalid, toast]);

  const editShot = useCallback((index: number, newPrompt: string) => {
    setStoryboard((sb) => (sb ? sb.map((c) => (c.index === index ? { ...c, prompt: newPrompt } : c)) : sb));
  }, []);

  const generate = useCallback(async () => {
    if (job) return;

    const needPrompt = mode !== "extend" && !prompt.trim();
    const needZone =
      (mode === "frames" && !startFrame && !endFrame) ||
      (mode === "refs" && refs.length === 0) ||
      (mode === "edit" && !sourceVideo) ||
      (mode === "extend" && !activeClip);
    if (needPrompt || needZone) return flagInvalid(needPrompt, needZone);
    if (!workflowId) return toast("error", "Aucun workflow disponible");

    const totalSeg = mode === "edit" ? 1 : segments;
    const baseSeed = seedLocked ? seed : randomSeed();
    setSeed(baseSeed);
    const { width, height } = dimensionsFor(ratio, resolution);

    const startParent = mode === "extend" ? activeClip : null;
    let timelineBase: Clip[] = [];
    if (startParent) {
      const chain = buildTimeline(clips, startParent.id);
      timelineBase = chain.slice(0, chain.findIndex((c) => c.id === startParent.id) + 1);
    }
    const jobId = uid();
    setJob({
      id: jobId,
      progress: 0,
      step: 0,
      totalSteps: resolution === "720p" ? 30 : 20,
      stage: "queue",
      segment: 1,
      segments: totalSeg,
      completed: 0,
      previewUrl: null,
      previews: [],
      mode,
      ratio,
      timelineBase,
    });

    try {
      // Un seul appel : c'est le backend qui enchaîne les 1..5 segments
      // (extraction de la dernière frame → Image-to-Video pour le suivant).
      const run = api.runJob(
        {
          mode,
          workflowId,
          prompt: prompt.trim(),
          storyboard: totalSeg > 1 && storyboard?.length === totalSeg ? storyboard : null,
          ratio,
          resolution,
          width,
          height,
          seed: baseSeed,
          seedLocked,
          segmentIndex: 0,
          segmentTotal: totalSeg,
          parentClip: startParent,
          startFrame: mode === "frames" ? startFrame : null,
          endFrame: mode === "frames" ? endFrame : null,
          refs: mode === "refs" ? refs : [],
          sourceVideo: mode === "edit" ? sourceVideo : null,
        },
        {
          onProgress: (p) =>
            setJob((j) => {
              if (!j || j.id !== jobId) return j;
              const segs = Math.max(1, p.segments ?? j.segments);
              const done = p.completed ?? j.completed;
              const frac = p.stage === "queue" ? 0 : p.step / Math.max(1, p.total);
              return {
                ...j,
                step: p.step,
                totalSteps: p.total || j.totalSteps,
                stage: p.stage,
                segment: p.segment ?? j.segment,
                segments: segs,
                completed: done,
                progress: Math.min(1, (done + frac) / segs),
              };
            }),
          onPreview: (url) =>
            setJob((j) => (j && j.id === jobId ? { ...j, previewUrl: url, previews: [...j.previews, url].slice(-12) } : j)),
          onClip: (clip) => {
            setClips((prev) => [clip, ...prev.filter((c) => c.id !== clip.id)]);
            setActiveId(clip.id);
            setJob((j) => (j && j.id === jobId ? { ...j, previewUrl: null, previews: [] } : j));
          },
        },
      );
      cancelRef.current = run.cancel;
      await run.promise;
      setStoryboard(null);
    } catch (e) {
      const msg = (e as Error).message;
      if (msg !== "cancelled") toast("error", (msg || "Génération échouée").slice(0, 120));
    } finally {
      cancelRef.current = null;
      setJob(null);
    }
  }, [job, mode, prompt, storyboard, startFrame, endFrame, refs, sourceVideo, activeClip, workflowId, segments, seedLocked, seed, ratio, resolution, clips, flagInvalid, toast]);

  const cancel = useCallback(() => cancelRef.current?.(), []);

  const stitch = useCallback(async () => {
    if (timeline.length < 2 || stitching) return;
    setStitching(true);
    try {
      const clip = await api.stitch(timeline);
      setClips((prev) => [clip, ...prev]);
      setActiveId(clip.id);
      toast("ok", "MP4 assemblé");
    } catch {
      toast("error", "Assemblage échoué");
    } finally {
      setStitching(false);
    }
  }, [timeline, stitching, toast]);

  const extendScene = useCallback(() => {
    const last = timeline[timeline.length - 1];
    if (last) setActiveId(last.id);
    setModeState("extend");
    setFocusNonce((n) => n + 1);
  }, [timeline]);

  const reuse = useCallback((c: Clip) => {
    setPrompt(c.prompt);
    setRatio(c.ratio);
    setResolution(c.resolution);
    setSeed(c.seed);
    setSeedLocked(true);
    setFocusNonce((n) => n + 1);
    toast("info", "Prompt + seed chargés");
  }, [toast]);

  /** Repart d'une fiche vierge : c'est le point d'entrée « Nouvelle vidéo ». */
  const applyScenario = useCallback(
    (scenes: StoryboardClip[], idea: string) => {
      if (job || !scenes.length) return;
      const clean = scenes.map((s, i) => ({ ...s, index: i + 1, duration: 5 })).slice(0, 5);
      setModeState("t2v");
      setPrompt(clean[0]?.prompt ?? idea);
      setStoryboard(clean);
      setSegments(clean.length);
      setFocusNonce((n) => n + 1);
      toast("ok", `${clean.length} scène${clean.length > 1 ? "s" : ""} chargée${clean.length > 1 ? "s" : ""} · 5 s chacune`);
    },
    [job, toast],
  );

  const newVideo = useCallback(() => {
    if (job) return;
    [startFrame, endFrame, sourceVideo, ...refs].forEach((a) => a && revokeAsset(a));
    setModeState("t2v");
    setPrompt("");
    setStoryboard(null);
    setSeed(randomSeed());
    setSeedLocked(false);
    setStartFrameState(null);
    setEndFrameState(null);
    setRefs([]);
    setSourceVideoState(null);
    setActiveId(null);
    setFocusNonce((n) => n + 1);
    toast("info", "Nouvelle vidéo prête — décris ta scène");
  }, [job, startFrame, endFrame, sourceVideo, refs, toast]);

  const deleteClips = useCallback(
    async (ids: string[]) => {
      if (!ids.length) return;
      const gone: string[] = [];
      for (const id of ids) {
        try {
          await api.deleteClip(id);
          gone.push(id);
        } catch (e) {
          toast("error", `Suppression impossible : ${(e as Error).message.slice(0, 80)}`);
        }
      }
      if (!gone.length) return;
      const set = new Set(gone);
      setClips((prev) => prev.filter((c) => !set.has(c.id)));
      setActiveId((prev) => (prev && set.has(prev) ? null : prev));
      toast("ok", `${gone.length} vidéo${gone.length > 1 ? "s" : ""} supprimée${gone.length > 1 ? "s" : ""}`);
    },
    [toast],
  );

  const clearLibrary = useCallback(async () => {
    try {
      await api.clearHistory();
      setClips([]);
      setActiveId(null);
      toast("ok", "Bibliothèque vidéo vidée");
    } catch (e) {
      toast("error", (e as Error).message.slice(0, 100));
    }
  }, [toast]);

  return {
    settings,
    applySettings,
    apiMode,
    status,
    workflows,
    refreshWorkflows,
    clips,
    activeId,
    activeClip,
    selectClip,
    timeline,
    nextId,
    compareSrc,
    clipLookup,
    job,
    generate,
    cancel,
    stitching,
    stitch,
    extendScene,
    reuse,
    newVideo,
    applyScenario,
    deleteClips,
    clearLibrary,
    toasts,
    toast,
    invalid,
    focusNonce,
    composer,
    storyboard,
    editShot,
    directorBusy,
    runDirector,
  };
}
