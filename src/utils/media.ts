import type { Asset, Ratio, Resolution } from "../types";

export const uid = () => Math.random().toString(36).slice(2, 10);

export const randomSeed = () => Math.floor(Math.random() * 2_147_483_647);

export function formatTime(s: number) {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

/** Output dimensions for a ratio + resolution (multiples of 16, Wan / LTX friendly) */
const DIMENSIONS: Record<Ratio, Record<Resolution, { width: number; height: number }>> = {
  "16:9": { "480p": { width: 832, height: 480 }, "720p": { width: 1280, height: 720 } },
  "9:16": { "480p": { width: 480, height: 832 }, "720p": { width: 720, height: 1280 } },
  "1:1": { "480p": { width: 480, height: 480 }, "720p": { width: 720, height: 720 } },
  "21:9": { "480p": { width: 1120, height: 480 }, "720p": { width: 1680, height: 720 } },
};

export function dimensionsFor(ratio: Ratio, resolution: Resolution) {
  return DIMENSIONS[ratio][resolution] ?? { width: 832, height: 480 };
}

function readDuration(url: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const done = (d?: number) => {
      v.removeAttribute("src");
      v.load();
      resolve(d);
    };
    const t = window.setTimeout(() => done(undefined), 2500);
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => {
      window.clearTimeout(t);
      done(Number.isFinite(v.duration) ? v.duration : undefined);
    };
    v.onerror = () => {
      window.clearTimeout(t);
      done(undefined);
    };
    v.src = url;
  });
}

export async function assetFromFile(file: File, only?: "image" | "video"): Promise<Asset | null> {
  const kind: "image" | "video" | null = file.type.startsWith("image/")
    ? "image"
    : file.type.startsWith("video/")
      ? "video"
      : null;
  if (!kind || (only && only !== kind)) return null;
  const url = URL.createObjectURL(file);
  const duration = kind === "video" ? await readDuration(url) : undefined;
  return { id: uid(), name: file.name, kind, url, file, duration };
}

export function revokeAsset(a: Asset | null | undefined) {
  if (a && a.file && a.url.startsWith("blob:")) URL.revokeObjectURL(a.url);
}

export function timeAgo(ts: number) {
  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}
