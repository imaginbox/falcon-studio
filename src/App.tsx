import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStudio } from "./hooks/useStudio";
import { StagePlayer } from "./components/StagePlayer";
import { TopBar } from "./components/TopBar";
import { HistoryRail } from "./components/HistoryRail";
import { ClipTimeline } from "./components/ClipTimeline";
import { FloatingDock } from "./components/FloatingDock";
import { WorkflowMapper } from "./components/mapper/WorkflowMapper";
import { MediaManager } from "./components/MediaManager";
import { ScenarioStudio } from "./components/ScenarioStudio";
import { SettingsModal } from "./components/SettingsModal";
import { Toasts } from "./components/Toasts";
import { UpdateBanner } from "./components/UpdateBanner";
import { cn } from "./utils/cn";

const RAIL_INSET = 96; // 12px gap + 72px rail + 12px gap

export default function App() {
  const s = useStudio();
  const [immersive, setImmersive] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(true);
  const [modal, setModal] = useState<"mapper" | "settings" | "media" | "scenario" | null>(null);
  const [settingsTab, setSettingsTab] = useState<"studio" | "director" | "update">("studio");

  // measure the floating bottom stack (timeline + dock) so the stage can fit above it
  const bottomRef = useRef<HTMLDivElement>(null);
  const [bottomH, setBottomH] = useState(280);
  useLayoutEffect(() => {
    const el = bottomRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBottomH(el.offsetHeight));
    ro.observe(el);
    setBottomH(el.offsetHeight);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && immersive && !modal) setImmersive(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [immersive, modal]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#070709] text-zinc-200">
      <StagePlayer
        clip={s.activeClip}
        compare={s.compareSrc}
        job={s.job}
        settings={s.settings}
        nextId={s.nextId}
        onSelect={s.selectClip}
        onCancel={s.cancel}
        onReuse={s.reuse}
        immersive={immersive}
        onToggleImmersive={() => setImmersive((v) => !v)}
        insetBottom={bottomH + 16 + 12}
        insetLeft={RAIL_INSET}
      />

      <TopBar
        apiMode={s.apiMode}
        status={s.status}
        hidden={immersive}
        onOpenMapper={() => setModal("mapper")}
        onOpenSettings={() => setModal("settings")}
        onOpenMedia={() => setModal("media")}
        onOpenScenario={() => setModal("scenario")}
        onNewVideo={() => {
          s.newVideo();
          setModal(null);
        }}
      />

      <HistoryRail clips={s.clips} activeId={s.activeId} job={s.job} onSelect={s.selectClip} hidden={immersive} />
      <UpdateBanner />

      <div
        ref={bottomRef}
        className={cn(
          "absolute bottom-4 right-4 z-20 flex justify-center transition-all duration-300 ease-out",
          immersive && "pointer-events-none translate-y-[130%] opacity-0",
        )}
        style={{ left: RAIL_INSET }}
      >
        <div className="flex w-full max-w-[940px] flex-col items-center gap-2">
          <ClipTimeline
            timeline={s.timeline}
            activeId={s.activeId}
            job={s.job}
            storyboard={s.storyboard}
            open={timelineOpen}
            onToggle={() => setTimelineOpen((o) => !o)}
            onSelect={s.selectClip}
            onExtend={s.extendScene}
            onEditShot={s.editShot}
            onStitch={s.stitch}
            stitching={s.stitching}
          />
          <FloatingDock
            composer={s.composer}
            workflows={s.workflows}
            activeClip={s.activeClip}
            clipLookup={s.clipLookup}
            job={s.job}
            invalid={s.invalid}
            focusNonce={s.focusNonce}
            directorBusy={s.directorBusy}
            hasStoryboard={!!s.storyboard}
            onDirector={s.runDirector}
            onGenerate={s.generate}
            onCancel={s.cancel}
            onOpenMapper={() => setModal("mapper")}
            onOpenScenario={() => setModal("scenario")}
          />
        </div>
      </div>

      <Toasts toasts={s.toasts} />

      {modal === "mapper" && (
        <WorkflowMapper
          workflows={s.workflows}
          initialId={s.composer.workflowId}
          onClose={() => setModal(null)}
          onChanged={s.refreshWorkflows}
          toast={s.toast}
        />
      )}
      {modal === "settings" && (
        <SettingsModal
          settings={s.settings}
          apiMode={s.apiMode}
          status={s.status}
          initialTab={settingsTab}
          onApply={s.applySettings}
          onClose={() => setModal(null)}
          onOpenMapper={() => setModal("mapper")}
          toast={s.toast}
        />
      )}
      {modal === "media" && (
        <MediaManager
          clips={s.clips}
          activeId={s.activeId}
          onClose={() => setModal(null)}
          onSelect={s.selectClip}
          onNew={s.newVideo}
          onDelete={s.deleteClips}
          onClearAll={s.clearLibrary}
        />
      )}
      {modal === "scenario" && (
        <ScenarioStudio
          onClose={() => setModal(null)}
          onApply={s.applyScenario}
          onOpenDirector={() => {
            setSettingsTab("director");
            setModal("settings");
          }}
          toast={s.toast}
        />
      )}
    </div>
  );
}
