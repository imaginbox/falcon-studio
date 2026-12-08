import type { Clip } from "../types";

/**
 * Builds the ordered chain of clips around `id`:
 * ancestors (via parentId) → clip → newest descendants.
 * `clips` is expected to be sorted newest-first.
 */
export function buildTimeline(clips: Clip[], id: string | null): Clip[] {
  if (!id) return [];
  const byId = new Map(clips.map((c) => [c.id, c]));
  const chain: Clip[] = [];
  const seen = new Set<string>();

  let cur = byId.get(id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }

  let tail = chain[chain.length - 1];
  while (tail) {
    const kids = clips.filter((c) => c.parentId === tail!.id && !seen.has(c.id));
    if (!kids.length) break;
    const next = kids.reduce((a, b) => (a.createdAt >= b.createdAt ? a : b));
    seen.add(next.id);
    chain.push(next);
    tail = next;
  }
  return chain;
}

export function clipEnd(c: Clip, videoDuration: number) {
  return c.start != null ? c.start + c.duration : videoDuration;
}
