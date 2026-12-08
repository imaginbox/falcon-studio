import type { StoryboardClip } from "../types";

/**
 * Frontend twin of the backend's deterministic fallback (Preview/Mock mode):
 * raw idea → cinematic English prompts, single shot or multi-clip storyboard.
 */

const CAMERAS = [
  "slow dolly-in, 35mm, eye level",
  "smooth orbit left, 50mm",
  "low-angle crane rise, 24mm",
  "handheld tracking shot, 35mm",
  "aerial pull-back reveal, drone",
];

const LIGHTS: [RegExp, string][] = [
  [/night|neon|rain|cyber|city|street/i, "wet neon reflections, rim light from signage, deep blacks"],
  [/forest|fog|mist|tree|wood|dawn/i, "volumetric mist, soft diffused dawn light"],
  [/ocean|sea|wave|beach|coast|aerial/i, "golden-hour backlight on water spray"],
  [/desert|dune|sand/i, "harsh low sun, long shadows, heat haze"],
];

const lighting = (idea: string) => LIGHTS.find(([re]) => re.test(idea))?.[1] ?? "warm golden-hour key light, gentle falloff";

export function expandIdea(idea: string, numSegments: number): StoryboardClip[] {
  const clean = idea.trim().replace(/\.$/, "");
  const subject = (clean || "a lone figure in a vast landscape").slice(0, 240);
  const light = lighting(idea);
  const n = Math.max(1, Math.min(5, numSegments));

  return Array.from({ length: n }, (_, i) => {
    const camera = CAMERAS[i % CAMERAS.length];
    let prompt: string;
    if (n === 1) {
      prompt = `${subject}. Camera: ${camera}. ${light[0].toUpperCase()}${light.slice(1)}, rich filmic texture, shallow depth of field, cinematic color grade.`;
    } else if (i === 0) {
      prompt = `Establishing shot — ${subject}. Camera: ${camera}. ${light[0].toUpperCase()}${light.slice(1)}, wide atmospheric framing, cinematic color grade.`;
    } else if (i === n - 1) {
      prompt = `Continuation of the same scene: ${subject}. Camera: ${camera}. Same palette and lighting, intimate closer framing, emotional resolution.`;
    } else {
      prompt = `The scene develops: ${subject}. Camera: ${camera}. Identical palette and lighting for continuity, rising tension, detailed textures.`;
    }
    return { index: i + 1, prompt, camera };
  });
}
