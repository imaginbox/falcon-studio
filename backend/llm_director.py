"""
FALCON STUDIO — llm_director.py
================================
Module "AI Director" : transforme une idée brute en prompt(s) vidéo
cinématographique(s) en anglais, via n'importe quelle API compatible
OpenAI (`POST {base_url}/chat/completions`) — Ollama / LM Studio /
llama.cpp en local, OpenRouter / Groq / DeepSeek / Gemini / custom.

Si aucun LLM n'est configuré (ou si l'appel échoue), un fallback
déterministe produit quand même un storyboard cohérent : l'outil ne
se retrouve jamais bloqué.

Config persistée dans `director_config.json` (machine locale).
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import httpx

ROOT = Path(__file__).resolve().parent
CONFIG_FILE = ROOT / "director_config.json"

DEFAULT_CONFIG = {
    "preset": "local",
    "server": "ollama",          # sous-choix quand preset == local
    "base_url": "http://127.0.0.1:11434/v1",
    "api_key": "",
    "model": "",
    "system_prompt": "",
}

DEFAULT_SYSTEM_PROMPT = """You are the SCREENPLAY AGENT of FALCON STUDIO, a high-end cinematic AI video tool.
The user gives a raw idea in French. You turn it into a complete, coherent short film script.

Hard rules:
- Answer with STRICT JSON only (no markdown, no comments):
  {"title":"...","logline":"...","clips":[{"index":1,"prompt":"...","camera":"...","narration":"...","dialogue":"...","voice":"...","music":"...","sfx":"...","duration":5}]}
- Each clip is ONE scene of exactly 5 seconds. Use "duration": 5 for every clip.
- "prompt" is in English, present tense, 2 to 4 sentences, written for a text-to-video diffusion model. Always specify subject/action, camera movement, lens feel, lighting, texture, atmosphere and colour palette.
- "camera" is a short technical shot description (e.g. "slow dolly-in, 35mm, low angle").
- "narration" is the voice-over text for this scene, written in the SAME language as the user's idea. Empty string if none.
- "dialogue" is what a character says in this scene, in the SAME language as the user's idea. Empty string if none.
- "voice" is a short voice direction in French, e.g. "voix off masculine, calme". Empty string if no voice.
- "music" is a short French description of the background music for this scene. Empty string if none.
- "sfx" is a short French list of sound effects for this scene. Empty string if none.
- Keep the SAME subject, palette and lighting across clips for visual continuity, and progress the narrative (establishing shot → development → climax or resolution). Vary camera language between clips.
- "title" is a short French title, "logline" is one French sentence summarising the film.
- The number of clips MUST equal the number of scenes requested by the user.
"""

# --------------------------------------------------------------------------- #
# Config
# --------------------------------------------------------------------------- #


def load_config() -> dict:
    cfg = dict(DEFAULT_CONFIG)
    if CONFIG_FILE.exists():
        try:
            stored = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
            if isinstance(stored, dict):
                cfg.update({k: stored.get(k, v) for k, v in DEFAULT_CONFIG.items()})
        except (OSError, json.JSONDecodeError):
            pass
    if not cfg.get("system_prompt"):
        cfg["system_prompt"] = DEFAULT_SYSTEM_PROMPT
    return cfg


def save_config(cfg: dict) -> dict:
    merged = {k: cfg.get(k, DEFAULT_CONFIG[k]) for k in DEFAULT_CONFIG}
    if not str(merged["system_prompt"]).strip():
        merged["system_prompt"] = DEFAULT_SYSTEM_PROMPT
    tmp = CONFIG_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(merged, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(CONFIG_FILE)
    return merged


# --------------------------------------------------------------------------- #
# Client OpenAI-compatible
# --------------------------------------------------------------------------- #


def _chat_url(cfg: dict) -> str:
    base = str(cfg.get("base_url") or "").strip().rstrip("/")
    if not base:
        raise ValueError("Base URL vide")
    return f"{base}/chat/completions"


def _auth_headers(cfg: dict) -> dict[str, str]:
    headers = {"Content-Type": "application/json"}
    key = str(cfg.get("api_key") or "").strip()
    if key:
        headers["Authorization"] = f"Bearer {key}"
    base = str(cfg.get("base_url") or "").lower()
    if "openrouter" in base:
        headers["HTTP-Referer"] = "https://falcon.studio"
        headers["X-Title"] = "Falcon Studio"
    return headers


async def list_models(cfg: dict) -> dict:
    """Récupère la liste des modèles exposés par le fournisseur OpenAI-compatible."""
    base = str(cfg.get("base_url") or "").strip().rstrip("/")
    if not base:
        raise ValueError("Base URL vide")
    url = f"{base}/models"
    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=8.0)) as client:
        r = await client.get(url, headers=_auth_headers(cfg))
    if r.status_code >= 400:
        raise ValueError(f"{r.status_code} : {r.text[:200]}")
    data = r.json()
    raw = data.get("data") if isinstance(data, dict) else None
    if raw is None and isinstance(data, dict):
        raw = data.get("models")
    models: list[str] = []
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, dict):
                mid = str(item.get("id") or item.get("name") or "").strip()
            else:
                mid = str(item).strip()
            if mid and mid not in models:
                models.append(mid)
    return {"models": models[:300], "count": len(models)}


async def _chat(cfg: dict, messages: list[dict], temperature: float = 0.95, max_tokens: int = 4000) -> str:
    url = _chat_url(cfg)
    headers = _auth_headers(cfg)
    body: dict[str, Any] = {
        "model": str(cfg.get("model") or "").strip() or "default",
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    async with httpx.AsyncClient(timeout=httpx.Timeout(90.0, connect=8.0)) as client:
        r = await client.post(url, json=body, headers=headers)
    if r.status_code >= 400:
        raise ValueError(f"{r.status_code} : {r.text[:200]}")
    data = r.json()
    content = (data.get("choices") or [{}])[0].get("message", {}).get("content")
    if not isinstance(content, str) or not content.strip():
        raise ValueError("réponse LLM vide")
    return content


async def test_connection(cfg: dict) -> dict:
    """Mini-requête pour valider la config. Renvoie {ok, error?, model?}."""
    try:
        answer = await _chat(cfg, [{"role": "user", "content": 'Reply with the single word "FALCON".'}], 0.0, 16)
        return {"ok": True, "model": str(cfg.get("model") or ""), "reply": answer.strip()[:40]}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc)[:200]}


# --------------------------------------------------------------------------- #
# Expand : idée → storyboard JSON strict
# --------------------------------------------------------------------------- #


def _strip_json(text: str) -> dict | None:
    """Extrait un objet JSON d'une réponse LLM (tolère ```json fences)."""
    text = re.sub(r"^```[a-zA-Z]*\s*", "", text.strip())
    text = re.sub(r"\s*```$", "", text)
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        data = json.loads(text[start : end + 1])
        return data if isinstance(data, dict) else None
    except json.JSONDecodeError:
        return None


SCENE_FIELDS = ("narration", "dialogue", "voice", "music", "sfx")


def _validate(clips: Any, num_segments: int) -> list[dict]:
    out: list[dict] = []
    if isinstance(clips, list):
        for i, item in enumerate(clips[:num_segments]):
            if isinstance(item, dict) and str(item.get("prompt") or "").strip():
                scene = {
                    "index": i + 1,
                    "prompt": str(item["prompt"]).strip(),
                    "camera": str(item.get("camera") or "").strip(),
                    "duration": 5,
                }
                for key in SCENE_FIELDS:
                    scene[key] = str(item.get(key) or "").strip()
                out.append(scene)
    while len(out) < num_segments:
        scene = fallback_expand("continue the same scene", 1, "extend")["clips"][0]
        scene["index"] = len(out) + 1
        scene["duration"] = 5
        for key in SCENE_FIELDS:
            scene.setdefault(key, "")
        out.append(scene)
    return out


def _text_field(data: dict | None, key: str, fallback: str) -> str:
    return str((data or {}).get(key) or "").strip() or fallback


async def expand(idea: str, num_segments: int, mode: str, style_hint: str, cfg: dict | None = None) -> dict:
    """
    Retourne {"clips":[{index,prompt,camera,narration,dialogue,voice,music,sfx,duration}...],
              "title":..., "logline":..., "source":"llm"|"fallback"}.
    N'échoue jamais : repli déterministe si le LLM est absent / muet.
    """
    cfg = cfg or load_config()
    num_segments = max(1, min(5, int(num_segments or 1)))
    idea = (idea or "").strip()
    if not idea:
        raise ValueError("idée vide")

    user = (
        f"Idea: {idea}\n"
        f"Mode: {mode}\n"
        f"Segments: {num_segments}\n"
        + (f"Style hint: {style_hint}\n" if style_hint else "")
        + f'Return exactly {num_segments} clip(s) as JSON.'
    )
    try:
        if not str(cfg.get("base_url") or "").strip():
            raise ValueError("aucun LLM configuré")
        raw = await _chat(cfg, [{"role": "system", "content": cfg.get("system_prompt") or DEFAULT_SYSTEM_PROMPT}, {"role": "user", "content": user}])
        data = _strip_json(raw)
        clips = _validate((data or {}).get("clips"), num_segments)
        return {
            "clips": clips,
            "title": _text_field(data, "title", idea[:48]),
            "logline": _text_field(data, "logline", ""),
            "source": "llm",
            "model": str(cfg.get("model") or ""),
        }
    except Exception:  # noqa: BLE001 — le studio doit rester utilisable sans LLM
        fallback = fallback_expand(idea, num_segments, mode)
        clips = _validate(fallback["clips"], num_segments)
        # Le générateur local fournit déjà narration/voix/musique : on les garde.
        for i, scene in enumerate(clips):
            for key in SCENE_FIELDS:
                if not scene.get(key) and i < len(fallback["clips"]):
                    scene[key] = fallback["clips"][i].get(key, "")
        return {
            "clips": clips,
            "title": fallback.get("title", idea[:48]),
            "logline": fallback.get("logline", ""),
            "source": "fallback",
        }


# --------------------------------------------------------------------------- #
# Fallback déterministe (aucun LLM requis)
# --------------------------------------------------------------------------- #

CAMERAS = [
    "slow dolly-in, 35mm, eye level",
    "smooth orbit left, 50mm",
    "low-angle crane rise, 24mm",
    "handheld tracking shot, 35mm",
    "aerial pull-back reveal, drone",
]
LIGHTS = [
    ("night|neon|rain|cyber|city|street", "wet neon reflections, rim light from signage, deep blacks"),
    ("forest|fog|mist|tree|wood|dawn", "volumetric mist, soft diffused dawn light"),
    ("ocean|sea|wave|beach|coast|aerial", "golden-hour backlight on water spray"),
    ("desert|dune|sand", "harsh low sun, long shadows, heat haze"),
]

# Thèmes repérés dans l'idée → images et formulations anglaises pour le prompt.
THEMES = [
    (r"rêv|sonne|sommeil|lucide|dream", "the fragile border between dreams and waking life", "les rêves"),
    (r"conscience|esprit|cerveau|pensée|mind", "the nature of consciousness", "la conscience"),
    (r"onde|son|fréquence|audio|vibration|sound", "sound waves made visible", "les ondes sonores"),
    (r"prof|faculté|université|labo|recherche|science|expérience", "an obsessive scientific investigation", "la recherche"),
    (r"forêt|nature|montagne|rivière|arbre", "a forgotten natural world", "la nature"),
    (r"ville|cité|métro|urbain|rue|street", "a city breathing at night", "la ville"),
    (r"mer|océan|vague|plage|côte", "the restless sea", "la mer"),
]
MOTIFS = [
    (r"rêv|sonne|sommeil|lucide", "translucent dream fragments, half-formed images drifting in slow motion"),
    (r"onde|son|fréquence|audio|vibration", "rippling sound waves in the air, resonant light bands, vibrating dust"),
    (r"conscience|esprit|cerveau|pensée", "glowing neural filaments, shifting inner-space geometry"),
    (r"prof|faculté|labo|recherche|science|expérience", "chalk equations, glass instruments, faint diagrams floating in the air"),
    (r"forêt|arbre|nature|montagne", "mist between trunks, organic textures, dappled light"),
    (r"ville|cité|métro|urbain|rue", "wet pavement, layered neon signage, silhouettes in motion"),
    (r"mer|océan|vague|plage", "spray and reflections, a shifting horizon, salt in the light"),
]
DEFAULT_THEME = ("an unexplained phenomenon", "cette énigme")
DEFAULT_MOTIF = "subtle light anomalies, floating dust, layered shadows"

# Beats narratifs : chaque scène raconte quelque chose de différent.
BEATS = [
    {
        "action": "A quiet world is revealed, one small detail catches the eye",
        "visual": "wide atmospheric framing, environmental storytelling, slow reveal",
        "narration": "Tout commence par un détail que personne n'avait remarqué.",
        "music": "nappe ambient discrète, piano espacé",
        "sfx": "vent faible, respiration calme",
        "voice": "voix off masculine, calme",
    },
    {
        "action": "An unexpected signal appears and the subject leans closer",
        "visual": "close tactile details, a faint movement in the background",
        "narration": "Puis quelque chose répond, sans bruit.",
        "dialogue": "Tu entends ça ?",
        "music": "synthétiseur qui monte doucement",
        "sfx": "bourdonnement, cliquetis métallique",
        "voice": "voix off féminine, curieuse",
    },
    {
        "action": "The pattern breaks, the familiar turns strange",
        "visual": "distorted reflections, shifting scale, unsettling symmetry",
        "narration": "Les règles du monde commencent à changer.",
        "music": "rythme irrégulier, cordes tendues",
        "sfx": "grincement, distorsion",
        "voice": "voix off grave, mystérieuse",
    },
    {
        "action": "The subject crosses a threshold and reality folds",
        "visual": "match-cut transition, bloom, particles, impossible geometry",
        "narration": "Il ne s'agit plus d'observer. Il faut entrer.",
        "dialogue": "Je ne suis plus sûr de ce que je vois.",
        "music": "montée émotionnelle, percussions",
        "sfx": "souffle, battement de cœur",
        "voice": "voix off masculine, tendue",
    },
    {
        "action": "Silence returns, but nothing is quite the same",
        "visual": "intimate closer framing, warm light, quiet aftermath",
        "narration": "Et le monde garde une trace de ce passage.",
        "music": "retour au piano, note finale suspendue",
        "sfx": "silence, léger souffle",
        "voice": "voix off féminine, apaisée",
    },
]


def _lighting(idea: str) -> str:
    for pattern, light in LIGHTS:
        if re.search(pattern, idea, re.I):
            return light
    return "warm golden-hour key light, gentle falloff"


def _theme(idea: str) -> tuple[str, str]:
    for pattern, english, french in THEMES:
        if re.search(pattern, idea, re.I):
            return english, french
    return DEFAULT_THEME


def _motif(idea: str) -> str:
    for pattern, motif in MOTIFS:
        if re.search(pattern, idea, re.I):
            return motif
    return DEFAULT_MOTIF


def fallback_expand(idea: str, num_segments: int, mode: str) -> dict:
    """Générateur local créatif : découpe l'idée en beats narratifs distincts."""
    idea = idea.strip().rstrip(".!?")
    theme_en, theme_fr = _theme(idea)
    motif = _motif(idea)
    light = _lighting(idea)

    if num_segments == 1:
        beat_ids = [0]
    else:
        beat_ids = [round(i * (len(BEATS) - 1) / (num_segments - 1)) for i in range(num_segments)]

    clips = []
    for position, beat_id in enumerate(beat_ids):
        beat = BEATS[beat_id]
        cam = CAMERAS[position % len(CAMERAS)]
        prompt = (
            f"{beat['action']}, centred on {theme_en}. "
            f"{beat['visual']}. {motif.capitalize()}. "
            f"Camera: {cam}. {light.capitalize()}, rich filmic texture, "
            f"shallow depth of field, cinematic colour grade."
        )
        narration = beat["narration"]
        if position == 0:
            narration = f"Tout commence avec {theme_fr}. {narration}"
        clips.append(
            {
                "index": position + 1,
                "prompt": prompt,
                "camera": cam,
                "narration": narration,
                "dialogue": beat.get("dialogue", ""),
                "voice": beat["voice"],
                "music": beat["music"],
                "sfx": beat["sfx"],
                "duration": 5,
            }
        )

    return {
        "clips": clips,
        "title": f"{theme_fr.capitalize()} : variations",
        "logline": f"En {num_segments} scènes de 5 secondes, un voyage à travers {theme_fr}, du premier signe à la révélation finale.",
        "source": "fallback",
    }
