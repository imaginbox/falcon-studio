import { ArrowLeftRight, Flag, ImagePlus, Link2, Play, Video } from "lucide-react";
import type { Asset, Clip, Composer } from "../../types";
import { assetFromFile } from "../../utils/media";
import { cn } from "../../utils/cn";
import { IconButton } from "../ui/IconButton";
import { Tip } from "../ui/Tip";
import { VideoThumb } from "../ui/VideoThumb";
import { DropSlot } from "./DropSlot";

interface ModeZoneProps {
  composer: Composer;
  activeClip: Clip | null;
  clipLookup: (id: string) => Clip | undefined;
  invalid: boolean;
}

/** Dynamic zone shown left of the prompt, depending on the active mode. */
export function ModeZone({ composer: c, activeClip, clipLookup, invalid }: ModeZoneProps) {
  const pickImage = (set: (a: Asset | null) => void) => async (files: File[]) => {
    const a = await assetFromFile(files[0], "image");
    if (a) set(a);
  };

  switch (c.mode) {
    case "frames":
      return (
        <div className="flex items-center gap-1">
          <DropSlot
            label="Start Frame"
            icon={Play}
            accept="image"
            asset={c.startFrame}
            invalid={invalid && !c.startFrame && !c.endFrame}
            onFiles={pickImage(c.setStartFrame)}
            onClear={() => c.setStartFrame(null)}
          />
          <IconButton label="Inverser" size="xs" disabled={!c.startFrame && !c.endFrame} onClick={c.swapFrames}>
            <ArrowLeftRight size={13} />
          </IconButton>
          <DropSlot
            label="End Frame"
            icon={Flag}
            accept="image"
            asset={c.endFrame}
            onFiles={pickImage(c.setEndFrame)}
            onClear={() => c.setEndFrame(null)}
          />
        </div>
      );

    case "refs":
      return (
        <div className="flex items-center gap-1.5">
          {c.refs.map((r, i) => (
            <DropSlot
              key={r.id}
              label={`Référence ${i + 1}`}
              icon={ImagePlus}
              accept="image"
              asset={r}
              badge={<span className="font-mono text-[9px] font-semibold">{i + 1}</span>}
              onFiles={() => {}}
              onClear={() => c.removeRef(r.id)}
            />
          ))}
          {c.refs.length < 4 && (
            <DropSlot
              label="Ajouter des références"
              icon={ImagePlus}
              accept="image"
              multiple
              asset={null}
              invalid={invalid && c.refs.length === 0}
              onFiles={async (files) => {
                const room = 4 - c.refs.length;
                const out = (await Promise.all(files.slice(0, room).map((f) => assetFromFile(f, "image")))).filter(Boolean) as Asset[];
                if (out.length) c.addRefs(out);
              }}
            />
          )}
          <span className="ml-0.5 font-mono text-[10px] tabular-nums text-zinc-600">{c.refs.length}/4</span>
        </div>
      );

    case "edit":
      return (
        <DropSlot
          label="Vidéo source"
          icon={Video}
          accept="video"
          className="w-24"
          asset={c.sourceVideo}
          invalid={invalid && !c.sourceVideo}
          onFiles={async (files) => {
            const a = await assetFromFile(files[0], "video");
            if (a) c.setSourceVideo(a);
          }}
          onClipDrop={(id) => {
            const clip = clipLookup(id);
            if (!clip) return;
            c.setSourceVideo({
              id: `clip-${clip.id}`,
              name: clip.id,
              kind: "video",
              url: clip.url,
              clipId: clip.id,
              start: clip.start,
              duration: clip.duration,
              fx: clip.fx,
            });
          }}
          onClear={() => c.setSourceVideo(null)}
        />
      );

    case "extend":
      return (
        <Tip label={activeClip ? "Dernière frame du clip actif" : "Aucun clip actif"} side="top">
          <div
            className={cn(
              "relative h-14 w-24 shrink-0 overflow-hidden rounded-xl border transition-colors",
              activeClip ? "border-[#D2FF00]/40" : "border-dashed border-white/20 bg-white/[0.03]",
              invalid && !activeClip && "animate-shake border-red-500/70",
            )}
          >
            {activeClip ? (
              <>
                <VideoThumb
                  key={activeClip.id}
                  src={activeClip.url}
                  start={activeClip.start}
                  duration={activeClip.duration}
                  fx={activeClip.fx}
                  frame="last"
                  hoverPlay={false}
                  className="h-full w-full"
                />
                <span className="pointer-events-none absolute bottom-1 left-1 flex h-4 w-4 items-center justify-center rounded-md bg-[#D2FF00] text-black">
                  <Link2 size={9} />
                </span>
              </>
            ) : (
              <div className="flex h-full w-full items-center justify-center text-zinc-600">
                <Link2 size={18} />
              </div>
            )}
          </div>
        </Tip>
      );

    default:
      return null;
  }
}
