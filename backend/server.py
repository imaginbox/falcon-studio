"""
FALCON STUDIO — server.py
==========================
Backend local (FastAPI + Uvicorn + WebSockets + FFmpeg) qui relie le frontend
"FALCON STUDIO" à ComfyUI (http://127.0.0.1:8188 par défaut).

Lancement :  start.bat   (ou  python -m uvicorn server:app --port 8000)

Contrat HTTP (les routes existent aussi sous /api/* et sans /api/*) :
    GET  /health                      → {comfy, vram:{used,total}, queue}
    GET  /workflows[?mode=t2v]        → [{id,name,modes,mapping,…}]
    GET  /workflows/{mode}            → workflows d'un mode
    GET  /workflows/{id}              → graph ComfyUI brut (format API)
    GET/PUT /workflows/{id}/mapping   → mapping champ → nœud
    GET  /workflows/{id}/analysis     → nœuds pertinents par slot + auto-détection + mapping sauvegardé
    POST /workflows/map               → enregistre <workflow>.map.json  {workflow_id, mapping}
    POST /workflows                   → import d'un JSON ComfyUI
    POST /generate                    → {job_id}  (multipart : payload + fichiers)
    GET  /jobs/{id}                   → progression (repli REST)
    POST /jobs/{id}/cancel            → annulation
    POST /director/expand             → idee → storyboard {clips:[{index,prompt,camera}]}
    GET/POST /director/config          → profils LLM (director_config.json)
    POST /director/test                → test de connexion LLM
    POST /stitch                      → assemble les clips en un MP4 (FFmpeg)
    GET  /history                     → clips générés (+ miniatures)
    WS   /ws  et  /ws/progress        → status / progress / preview / clip / done / error
"""

from __future__ import annotations

import asyncio
import copy
import json
import os
import time
import uuid
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

from fastapi import Body, FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

import llm_director as director
import video_utils as vu
from comfy_bridge import ComfyBridge, ComfyError

COMFY_URL = os.environ.get("COMFYUI_URL", "http://127.0.0.1:8188")
comfy = ComfyBridge(COMFY_URL)

# --------------------------------------------------------------------------- #
# App + CORS (large : le frontend tourne en file:// ou sur localhost:5173)
# --------------------------------------------------------------------------- #

vu.ensure_dirs()


@asynccontextmanager
async def lifespan(_: FastAPI):
    vu.ensure_dirs()
    status_task = asyncio.create_task(_status_loop())
    print(f"  FALCON STUDIO backend prêt — ComfyUI cible : {COMFY_URL}")
    print(f"  workspaces : {vu.WORKFLOWS}  |  sorties : {vu.OUTPUTS}")
    try:
        yield
    finally:
        status_task.cancel()
        await comfy.close()


app = FastAPI(title="FALCON STUDIO — local backend", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/media", StaticFiles(directory=str(vu.OUTPUTS)), name="media")
app.mount("/temp", StaticFiles(directory=str(vu.TEMP)), name="temp")


# --------------------------------------------------------------------------- #
# Hub WebSocket (relai frontend ← backend ← ComfyUI)
# --------------------------------------------------------------------------- #


class Hub:
    def __init__(self) -> None:
        self.clients: set[WebSocket] = set()

    async def send(self, message: dict) -> None:
        for ws in list(self.clients):
            try:
                await ws.send_json(message)
            except Exception:
                self.clients.discard(ws)


hub = Hub()


# --------------------------------------------------------------------------- #
# Jobs
# --------------------------------------------------------------------------- #


@dataclass
class Job:
    id: str
    mode: str = "t2v"
    status: str = "queued"  # queued | running | done | error | cancelled
    step: int = 0
    total: int = 20
    stage: str = "queue"
    segment: int = 1
    segments: int = 1
    completed: int = 0
    error: Optional[str] = None
    clip: Optional[dict] = None
    created: float = field(default_factory=time.time)
    cancel: asyncio.Event = field(default_factory=asyncio.Event)

    def snapshot(self) -> dict:
        return {
            "job_id": self.id,
            "status": self.status,
            "step": self.step,
            "total": self.total,
            "stage": self.stage,
            "segment": self.segment,
            "segments": self.segments,
            "completed": self.completed,
            "error": self.error,
            "clip": self.clip,
        }


JOBS: dict[str, Job] = {}
BACKGROUND: set[asyncio.Task] = set()


def _spawn(coro) -> None:
    task = asyncio.create_task(coro)
    BACKGROUND.add(task)
    task.add_done_callback(BACKGROUND.discard)


async def _status_loop() -> None:
    while True:
        try:
            await asyncio.sleep(3)
            await hub.send({"type": "status", "data": await status_payload()})
        except asyncio.CancelledError:
            raise
        except Exception:
            pass


async def status_payload() -> dict:
    try:
        used, total = await comfy.vram_gb()
        queue = await comfy.queue_size()
        return {"comfy": True, "queue": queue, "vram": {"used": used, "total": total}}
    except Exception:
        return {"comfy": False, "queue": 0, "vram": {"used": 0.0, "total": 0.0}}


# --------------------------------------------------------------------------- #
# Workflows : lecture, mapping, auto-détection
# --------------------------------------------------------------------------- #


def _base_name(path: Path) -> str:
    """nom de fichier SANS l'extension .json (conserve les points : 'Wan2.2')."""
    name = path.name
    return name[:-5] if name.endswith(".json") else name


def _load_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, json.JSONDecodeError):
        return None


def _node_sort_key(key: str) -> tuple:
    return (0, int(key), key) if str(key).isdigit() else (1, 0, str(key))


def _nodes(graph: dict) -> dict[str, dict]:
    """Nœuds valides du graph, triés par id numérique (ordre déterministe)."""
    items = {str(k): v for k, v in (graph or {}).items() if isinstance(v, dict) and "class_type" in v}
    return dict(sorted(items.items(), key=lambda kv: _node_sort_key(kv[0])))


def _is_link(value: Any) -> bool:
    """Un lien ComfyUI vers un autre nœud ressemble à ["12", 0]."""
    return (
        isinstance(value, list)
        and len(value) == 2
        and isinstance(value[1], int)
        and not isinstance(value[1], bool)
    )


def _has(node: dict, key: str) -> bool:
    """L'entrée existe ET est éditable (valeur, pas un lien vers un autre nœud)."""
    inputs = node.get("inputs") or {}
    return key in inputs and not _is_link(inputs[key])


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def has_image_input(graph: dict) -> bool:
    return any("LoadImage" in str(n.get("class_type", "")) for n in _nodes(graph).values())


def has_video_input(graph: dict) -> bool:
    return any(
        "LoadVideo" in str(n.get("class_type", "")) or str(n.get("class_type", "")).startswith("VHS_Load")
        for n in _nodes(graph).values()
    )


def detect_modes(graph: dict, folder_mode: str) -> list[str]:
    modes = [folder_mode]
    if has_image_input(graph) and "extend" not in modes:
        modes.append("extend")  # l'auto-extend injecte la dernière frame en LoadImage
    if has_video_input(graph) and "edit" not in modes:
        modes.append("edit")
    return modes


def scan_workflows(mode: str | None = None) -> list[dict]:
    items: list[dict] = []
    for folder_mode in vu.MODES:
        if mode and folder_mode != mode:
            continue
        folder = vu.WORKFLOWS / folder_mode
        if not folder.is_dir():
            continue
        for file in sorted(folder.glob("*.json")):
            if file.name.endswith(".map.json"):
                continue
            graph = _load_json(file)
            if not isinstance(graph, dict):
                continue
            name = _base_name(file)
            mapping_file = folder / f"{name}.map.json"
            items.append(
                {
                    "id": f"{folder_mode}__{name}",
                    "name": name,
                    "mode": folder_mode,
                    "modes": detect_modes(graph, folder_mode),
                    "file": file.name,
                    "mapping": mapping_file.exists(),
                    "mapping_file": mapping_file.name if mapping_file.exists() else None,
                    "path": str(file.relative_to(vu.ROOT)),
                    "nodes": len(_nodes(graph)),
                }
            )
    return items


def find_workflow(key: str) -> tuple[Path, dict] | None:
    """Résout 'mode__nom', 'mode/nom' ou 'nom' vers (chemin, graph)."""
    key = (key or "").strip()
    if not key:
        return None

    candidates: list[tuple[str, str]] = []
    if "/" in key:
        mode, name = key.split("/", 1)
        candidates.append((mode, name))
    elif "__" in key:
        mode, name = key.split("__", 1)
        candidates.append((mode, name))
    else:
        candidates.append(("", key))

    for mode, name in candidates:
        name = name[:-5] if name.endswith(".json") else name
        folders = [vu.WORKFLOWS / mode] if mode else [vu.WORKFLOWS / m for m in vu.MODES]
        for folder in folders:
            file = folder / f"{name}.json"
            if file.exists():
                graph = _load_json(file)
                if isinstance(graph, dict):
                    return file, graph
    return None


def _mapping_path(workflow_file: Path) -> Path:
    return workflow_file.with_name(f"{_base_name(workflow_file)}.map.json")


def load_mapping(workflow_file: Path) -> dict | None:
    path = _mapping_path(workflow_file)
    data = _load_json(path) if path.exists() else None
    return data if isinstance(data, dict) else None


PROMPT_KEYS = ("text", "prompt", "text_g", "caption", "positive_prompt")
FRAME_KEYS = ("length", "num_frames", "frames", "frame_count", "video_frames")
SEED_KEYS = ("seed", "noise_seed")
SLOTS = ("prompt", "size", "frames", "seed", "start", "endref")
MAPPING_KEYS = (
    "prompt", "negative", "seed", "width", "height", "frames",
    "start_frame", "end_frame", "reference", "source_video",
)


def _prompt_candidates(nodes: dict[str, dict]) -> list[tuple[str, str]]:
    """(node_id, input) des champs texte susceptibles de porter le prompt."""
    found: list[tuple[str, str]] = []
    for nid, node in nodes.items():
        inputs = node.get("inputs") or {}
        ctype = str(node.get("class_type", ""))
        for key in PROMPT_KEYS:
            if isinstance(inputs.get(key), str):
                found.append((nid, key))
        if isinstance(inputs.get("value"), str) and any(t in ctype for t in ("String", "Prompt", "Text")):
            found.append((nid, "value"))
    return found


def auto_map(graph: dict) -> dict:
    """
    Auto-détection intelligente : repère dans le JSON ComfyUI
      · le prompt positif / négatif (CLIPTextEncode ou champ text/prompt)
      · la largeur / hauteur et le nombre de frames (nœud latent)
      · le seed (KSampler / RandomNoise)
      · LoadImage (start / end / reference) et LoadVideo (source)
    """
    nodes = _nodes(graph)
    mapping: dict[str, dict] = {}

    def cls(node: dict) -> str:
        return str(node.get("class_type", ""))

    def title(node: dict) -> str:
        return str((node.get("_meta") or {}).get("title") or "")

    # --- prompts ---------------------------------------------------------- #
    texts = [k for k, n in nodes.items() if "TextEncode" in cls(n) and _has(n, "text")]
    negatives = [k for k in texts if "neg" in title(nodes[k]).lower() or "neg" in cls(nodes[k]).lower()]
    positives = [k for k in texts if k not in negatives]
    if positives:
        mapping["prompt"] = {"node": positives[0], "input": "text"}
    if negatives:
        mapping["negative"] = {"node": negatives[0], "input": "text"}
    if "prompt" not in mapping:
        # prompt saisi ailleurs (nœud String/Primitive relié au CLIPTextEncode, champ « prompt »…)
        for nid, key in _prompt_candidates(nodes):
            label = (title(nodes[nid]) + cls(nodes[nid])).lower()
            if "neg" not in label:
                mapping["prompt"] = {"node": nid, "input": key}
                break

    # --- seed ------------------------------------------------------------- #
    seed_node = next(
        (
            k
            for k, n in nodes.items()
            if ("KSampler" in cls(n) or "RandomNoise" in cls(n))
            and (_has(n, "seed") or _has(n, "noise_seed"))
        ),
        None,
    ) or next((k for k, n in nodes.items() if _has(n, "seed") or _has(n, "noise_seed")), None)
    if seed_node:
        mapping["seed"] = {
            "node": seed_node,
            "input": "seed" if _has(nodes[seed_node], "seed") else "noise_seed",
        }

    # --- dimensions / frames --------------------------------------------- #
    sized = [k for k, n in nodes.items() if _has(n, "width") and _has(n, "height")]
    latent = next(
        (k for k in sized if any(t in cls(nodes[k]) for t in ("Latent", "ImageToVideo", "Video"))),
        sized[0] if sized else None,
    )
    if latent:
        mapping["width"] = {"node": latent, "input": "width"}
        mapping["height"] = {"node": latent, "input": "height"}
        for key in FRAME_KEYS:
            if _is_number((nodes[latent].get("inputs") or {}).get(key)):
                mapping["frames"] = {"node": latent, "input": key}
                break
    if "frames" not in mapping:
        for k, n in nodes.items():
            key = next((f for f in FRAME_KEYS if _is_number((n.get("inputs") or {}).get(f))), None)
            if key:
                mapping["frames"] = {"node": k, "input": key}
                break

    # --- médias ------------------------------------------------------------ #
    images = [k for k, n in nodes.items() if "LoadImage" in cls(n) and _has(n, "image")]
    start = next((k for k in images if "start" in title(nodes[k]).lower() or "first" in title(nodes[k]).lower()), None)
    end = next((k for k in images if k != start and ("end" in title(nodes[k]).lower() or "last" in title(nodes[k]).lower())), None)
    ref = next((k for k in images if k not in (start, end) and "ref" in title(nodes[k]).lower()), None)
    start = start or (images[0] if images else None)
    end = end or next((k for k in images if k not in (start, ref)), None)
    ref = ref or next((k for k in images if k not in (start, end)), None)

    if start:
        mapping["start_frame"] = {"node": start, "input": "image"}
    if end and end != start:
        mapping["end_frame"] = {"node": end, "input": "image"}
    if ref and ref not in (start, end):
        mapping["reference"] = {"node": ref, "input": "image"}
    elif len(images) >= 3:
        mapping["reference"] = {"node": images[2], "input": "image"}

    video = next(
        (k for k, n in nodes.items() if "LoadVideo" in cls(n) or cls(n).startswith("VHS_Load")),
        None,
    )
    if video:
        input_name = "video" if _has(nodes[video], "video") else next(iter(nodes[video].get("inputs", {})), "video")
        mapping["source_video"] = {"node": video, "input": input_name}

    return mapping


def _short(value: Any, limit: int = 24) -> str:
    text = " ".join(str(value).split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def analyze_graph(graph: dict) -> dict:
    """
    Analyse d'un workflow : pour chacun des 6 slots du studio, ne garde que les
    nœuds PERTINENTS (ex. « #6 CLIPTextEncode → text », « #12 EmptyLatentVideo → width »)
    + l'auto-détection la plus probable.
    """
    nodes = _nodes(graph)
    options: dict[str, list[dict]] = {slot: [] for slot in SLOTS}

    for nid, node in nodes.items():
        ctype = str(node.get("class_type", ""))
        title = str((node.get("_meta") or {}).get("title") or ctype)
        inputs = {k: v for k, v in (node.get("inputs") or {}).items() if not _is_link(v)}

        def add(slot: str, name: str, preview: Any = None) -> None:
            options[slot].append(
                {
                    "node": nid,
                    "input": name,
                    "type": ctype,
                    "title": title,
                    "value": _short(inputs[name] if preview is None else preview),
                }
            )

        for key in PROMPT_KEYS:
            if isinstance(inputs.get(key), str):
                add("prompt", key)
        if isinstance(inputs.get("value"), str) and any(t in ctype for t in ("String", "Prompt", "Text")):
            add("prompt", "value")

        if _is_number(inputs.get("width")) and _is_number(inputs.get("height")):
            add("size", "width", f'{inputs["width"]}×{inputs["height"]}')
        for key in FRAME_KEYS:
            if _is_number(inputs.get(key)):
                add("frames", key)
        for key in SEED_KEYS:
            if _is_number(inputs.get(key)):
                add("seed", key)

        if "LoadImage" in ctype and isinstance(inputs.get("image"), str):
            add("start", "image")
            add("endref", "image")

    return {"nodes": len(nodes), "options": options, "auto": auto_map(graph)}


def analysis_payload(workflow_file: Path, graph: dict) -> dict:
    return {**analyze_graph(graph), "saved": load_mapping(workflow_file)}


def clean_mapping(graph: dict, mapping: Any) -> dict:
    """Valide un mapping contre le graph. Une valeur null désactive explicitement un champ."""
    if not isinstance(mapping, dict):
        raise ValueError("mapping invalide (objet attendu)")
    nodes = _nodes(graph)
    cleaned: dict[str, dict | None] = {}
    errors: list[str] = []
    for key, target in mapping.items():
        if key not in MAPPING_KEYS:
            continue  # clé inconnue : ignorée
        if target is None:
            cleaned[key] = None
            continue
        if not isinstance(target, dict) or "node" not in target or "input" not in target:
            errors.append(f"{key} : cible invalide")
            continue
        nid, name = str(target["node"]), str(target["input"])
        node = nodes.get(nid)
        if node is None:
            errors.append(f"{key} : nœud #{nid} introuvable")
        elif name not in (node.get("inputs") or {}):
            errors.append(f"{key} : #{nid} n'a pas d'entrée « {name} »")
        else:
            cleaned[key] = {"node": nid, "input": name}
    if errors:
        raise ValueError(" ; ".join(errors))
    return cleaned


def effective_mapping(graph: dict, saved: dict | None) -> dict:
    """Auto-détection surchargée par le .map.json (null = champ désactivé)."""
    mapping = dict(auto_map(graph))
    for key, target in (saved or {}).items():
        if target is None:
            mapping.pop(key, None)
        else:
            mapping[key] = target
    return mapping


def inject(graph: dict, mapping: dict, values: dict) -> list[str]:
    """Écrit les valeurs dans le graph via le mapping. Renvoie les champs appliqués."""
    applied: list[str] = []
    for key, value in values.items():
        if value is None:
            continue
        target = mapping.get(key)
        if not target:
            continue
        node = graph.get(str(target.get("node")))
        if not isinstance(node, dict):
            continue
        inputs = node.setdefault("inputs", {})
        field_name = str(target.get("input"))
        inputs[field_name] = value
        applied.append(key)
    return applied


# --------------------------------------------------------------------------- #
# Moteur auto-extend : un job = 1 à 5 segments chaînés
# --------------------------------------------------------------------------- #


async def _save_upload(upload: UploadFile | None, prefix: str) -> Path | None:
    if upload is None:
        return None
    try:
        data = await upload.read()
    except Exception:
        return None
    if not data:
        return None
    original = Path(upload.filename or f"{prefix}.bin").name
    safe = vu.slugify(original, fallback=prefix)
    path = vu.UPLOADS / f"{uuid.uuid4().hex[:8]}_{safe}"
    path.write_bytes(data)
    return path


async def run_job(job: Job, params: dict, uploads: dict[str, Path | None]) -> None:
    """Exécute 1..N segments : T2V puis auto-extend (dernière frame → LoadImage)."""
    job.status = "running"
    job.stage = "queue"

    async def progress(step: int, total: int, stage: str) -> None:
        job.step, job.total, job.stage = int(step), int(total), stage
        await hub.send({"type": "progress", "data": _progress_data(job)})

    async def preview(url: str) -> None:
        await hub.send({"type": "preview", "data": {"job_id": job.id, "image": url}})

    async def error(message: str) -> None:
        await hub.send({"type": "error", "data": {"job_id": job.id, "message": message}})

    try:
        resolved = find_workflow(params.get("workflow_id") or "")
        if not resolved:
            raise ComfyError(f"workflow introuvable : {params.get('workflow_id')}")
        workflow_file, graph_base = resolved
        # auto-détection par défaut, complétée (et non remplacée) par le .map.json
        mapping = effective_mapping(graph_base, load_mapping(workflow_file))

        if not await comfy.is_up():
            raise ComfyError(f"ComfyUI injoignable sur {comfy.base} — lancez ComfyUI puis réessayez")

        # --- médias envoyés par le frontend ---------------------------------
        uploaded: dict[str, str] = {}
        for key, path in uploads.items():
            if path and Path(path).exists():
                uploaded[key] = await comfy.upload(Path(path))

        mode = str(params.get("origin_mode") or params.get("mode") or "t2v")
        segments = 1 if mode == "edit" else max(1, min(5, int(params.get("segment_total") or 1)))
        job.segments = segments
        job.mode = mode

        # vidéo source du mode Edit : conservée pour la comparaison avant/après
        source_url = None
        source_path = uploads.get("source_video")
        if source_path and Path(source_path).exists():
            dest = vu.SOURCES / f"{job.id}_src{Path(source_path).suffix or '.mp4'}"
            dest.write_bytes(Path(source_path).read_bytes())
            source_url = f"/media/sources/{dest.name}"

        # Extend sans frame fournie → dernière frame du clip parent
        current_image = uploaded.get("start_frame")
        parent_id = params.get("extend_from") or None
        if mode == "extend" and not current_image and parent_id:
            parent = vu.history_index().get(str(parent_id))
            parent_path = vu.resolve_media((parent or {}).get("url"))
            if parent_path and parent_path.exists():
                png = await asyncio.to_thread(
                    vu.extract_last_frame, parent_path, vu.TEMP / f"{job.id}_parent.png"
                )
                current_image = await comfy.upload(png)

        parent_clip_id = str(parent_id) if parent_id else None
        last_clip: dict | None = None

        # Storyboard AI Director : un prompt propre à chaque segment.
        # En multi-segments, le chaînage auto-extend garde la même dernière
        # frame mais change de prompt plan par plan.
        raw_story = params.get("storyboard")
        storyboard: list[dict] = []
        if isinstance(raw_story, list):
            storyboard = [c for c in raw_story if isinstance(c, dict) and str(c.get("prompt") or "").strip()][:5]

        for index in range(segments):
            if job.cancel.is_set():
                break
            job.segment = index + 1
            await progress(0, 20, "queue")

            graph = copy.deepcopy(graph_base)
            seg_prompt = (
                str(storyboard[index].get("prompt") or "").strip()
                if index < len(storyboard)
                else ""
            ) or str(params.get("prompt") or "")
            values = {
                "prompt": seg_prompt,
                "negative": params.get("negative") or None,
                "width": int(params.get("width") or 0) or None,
                "height": int(params.get("height") or 0) or None,
                "seed": int(params.get("seed") or 0) + (0 if params.get("seed_locked") else index),
                "start_frame": current_image
                if (index > 0 or mode in ("frames", "extend"))
                else None,
                "end_frame": uploaded.get("end_frame") if mode == "frames" else None,
                "reference": uploaded.get("reference_0") if mode in ("refs", "references") else None,
                "source_video": uploaded.get("source_video") if mode == "edit" else None,
            }
            # Durée cible des scènes (5 s par défaut) → frames du latents ComfyUI.
            duration = float(params.get("duration") or 5)
            fps = float(params.get("fps") or 24)
            if "frames" in mapping:
                values["frames"] = max(1, int(round(duration * fps)))
            applied = inject(graph, mapping, values)
            if "start_frame" not in applied and (index > 0 or mode in ("frames", "extend")):
                print(f"  [!] workflow sans LoadImage → segment {index + 1} lancé en Text-to-Video")

            client_id = f"falcon-{job.id}"
            prompt_id = await comfy.queue_prompt(graph, client_id)

            async def on_progress(p: dict, _i: int = index) -> None:
                await progress(p.get("value", 0), p.get("max", 20) or 20, p.get("stage") or "sample")

            await comfy.stream(
                prompt_id,
                client_id,
                on_progress=on_progress,
                on_preview=preview,
                on_error=error,
            )

            # --- récupération de la vidéo produite --------------------------
            entry = await comfy.wait_for_video(prompt_id, timeout=900)
            video = comfy.find_video_output(entry)
            if not video:
                raise ComfyError("aucune vidéo dans la sortie ComfyUI (node SaveVideo / VHS_VideoCombine ?)")

            blob = await comfy.view(video["filename"], video["subfolder"], video["type"])
            is_last = index == segments - 1
            out_name = f"{job.id}.mp4" if is_last else f"{job.id}_{index + 1}.mp4"
            out_path = vu.OUTPUTS / out_name
            out_path.write_bytes(blob)

            info = await asyncio.to_thread(vu.probe, out_path)
            thumb = await asyncio.to_thread(
                vu.make_thumbnail, out_path, vu.THUMBS / f"{out_name}.jpg"
            )

            clip = {
                "id": f"{job.id}_{index + 1}" if not is_last else job.id,
                "mode": mode,
                "prompt": seg_prompt,
                "camera": str(storyboard[index].get("camera") or "").strip() if index < len(storyboard) else "",
                "url": f"/media/{out_name}",
                "thumbnail": f"/media/thumbs/{thumb.name}",
                "ratio": str(params.get("ratio") or "16:9"),
                "resolution": str(params.get("resolution") or "480p"),
                "seed": int(params.get("seed") or 0) + (0 if params.get("seed_locked") else index),
                "duration": info["duration"],
                "width": info["width"],
                "height": info["height"],
                "fps": info["fps"],
                "frames": info["frames"],
                "created_at": int(time.time() * 1000),
                "parent_id": parent_clip_id,
                "workflow_id": params.get("workflow_id"),
                "source_url": source_url,
                "stitched": False,
                "segment": index + 1,
                "segments": segments,
            }
            vu.add_history(clip)
            last_clip = clip
            parent_clip_id = clip["id"]

            await hub.send({"type": "clip", "data": {"job_id": job.id, "clip": clip}})
            job.completed = index + 1
            job.clip = clip
            await progress(20, 20, "decode")

            # --- auto-extend : dernière frame → segment suivant -------------
            if not is_last and not job.cancel.is_set():
                png = await asyncio.to_thread(
                    vu.extract_last_frame, out_path, vu.TEMP / f"{job.id}_{index + 1}_last.png"
                )
                current_image = await comfy.upload(png)

        if job.cancel.is_set():
            job.status = "cancelled"
            await hub.send({"type": "error", "data": {"job_id": job.id, "message": "cancelled"}})
            return

        job.status = "done"
        job.stage = "decode"
        await hub.send({"type": "done", "data": {"job_id": job.id, "clip": last_clip}})

    except asyncio.CancelledError:
        job.status = "cancelled"
        raise
    except Exception as exc:  # noqa: BLE001 — toute erreur remonte au frontend
        message = str(exc)
        job.status = "error"
        job.error = message
        print(f"  [!] job {job.id} : {message}")
        await hub.send({"type": "error", "data": {"job_id": job.id, "message": message}})


def _progress_data(job: Job) -> dict:
    return {
        "job_id": job.id,
        "value": job.step,
        "max": job.total,
        "stage": job.stage,
        "segment": job.segment,
        "segments": job.segments,
        "completed": job.completed,
    }


# --------------------------------------------------------------------------- #
# Routes
# --------------------------------------------------------------------------- #


def _route(path: str, methods: list[str]):
    """Enregistre la route telle quelle ET sous /api/* (les deux contrats coexistent)."""

    def decorator(fn):
        app.add_api_route(path, fn, methods=methods)
        app.add_api_route("/api" + path, fn, methods=methods)
        return fn

    return decorator


@_route("/health", ["GET"])
async def health() -> dict:
    return await status_payload()


@_route("/comfy/status", ["GET"])
async def comfy_status() -> dict:
    """État de la connexion ComfyUI utilisée par ce backend."""
    return {"url": comfy.base, "connected": await comfy.is_up()}


@_route("/comfy/url", ["GET"])
async def get_comfy_url() -> dict:
    return {"url": comfy.base}


@_route("/comfy/url", ["POST"])
async def set_comfy_url(payload: dict = Body(...)) -> dict:
    url = str(payload.get("url") or "").strip()
    if not url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="URL ComfyUI invalide")
    return {"url": comfy.set_base(url), "connected": await comfy.is_up()}


@_route("/workflows", ["GET"])
async def list_workflows(mode: str | None = None) -> list[dict]:
    return scan_workflows(mode if mode in vu.MODES else None)


@_route("/workflows/{key}", ["GET"])
async def workflow_detail(key: str):
    if key in vu.MODES:
        return scan_workflows(key)
    resolved = find_workflow(key)
    if not resolved:
        raise HTTPException(404, f"workflow introuvable : {key}")
    return resolved[1]


@_route("/workflows/{key}/mapping", ["GET"])
async def get_mapping(key: str):
    resolved = find_workflow(key)
    if not resolved:
        raise HTTPException(404, f"workflow introuvable : {key}")
    mapping = load_mapping(resolved[0])
    if mapping is None:
        raise HTTPException(404, "aucun .map.json — le frontend utilisera l'auto-détection")
    return mapping


@_route("/workflows/{key}/mapping", ["PUT"])
async def put_mapping(key: str, mapping: dict = Body(...)) -> dict:
    resolved = find_workflow(key)
    if not resolved:
        raise HTTPException(404, f"workflow introuvable : {key}")
    try:
        cleaned = clean_mapping(resolved[1], mapping)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    path = _mapping_path(resolved[0])
    path.write_text(json.dumps(cleaned, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"saved": True, "file": path.name}


def _norm_mode(mode: str | None) -> str | None:
    """Accepte les noms du frontend (« refs ») comme ceux des dossiers (« references »)."""
    if not mode:
        return None
    mode = mode.strip().lower()
    mode = "references" if mode == "refs" else mode
    return mode if mode in vu.MODES else None


def _graph_kind(graph: Any) -> str:
    """'api' (export « Save (API Format) ») · 'ui' (export éditeur, inutilisable) · 'invalid'."""
    if not isinstance(graph, dict):
        return "invalid"
    if isinstance(graph.get("nodes"), list):
        return "ui"
    return "api" if any(isinstance(v, dict) and "class_type" in v for v in graph.values()) else "invalid"


def _detect_folder(graph: dict) -> str:
    if has_video_input(graph):
        return "edit"
    if has_image_input(graph):
        return "frames"
    return "t2v"


@_route("/workflows", ["POST"])
async def import_workflow(file: UploadFile = File(...), mode: str = Form(None)) -> dict:
    """Importe un JSON ComfyUI (format API) dans workflows/<mode>/ et renvoie son analyse."""
    try:
        graph = json.loads((await file.read()).decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(400, f"JSON invalide : {exc}") from exc

    kind = _graph_kind(graph)
    if kind == "ui":
        raise HTTPException(400, "Export éditeur détecté — utilise « Save (API Format) » dans ComfyUI")
    if kind != "api":
        raise HTTPException(400, "Ce fichier n'est pas un workflow ComfyUI au format API")

    folder_mode = _norm_mode(mode) or _detect_folder(graph)
    folder = vu.WORKFLOWS / folder_mode
    folder.mkdir(parents=True, exist_ok=True)
    name = vu.slugify(Path(file.filename or "workflow").name.replace(".json", ""), "workflow")
    dest = folder / f"{name}.json"
    dest.write_text(json.dumps(graph, ensure_ascii=False, indent=2), encoding="utf-8")
    return {
        "id": f"{folder_mode}__{name}",
        "name": name,
        "mode": folder_mode,
        "modes": detect_modes(graph, folder_mode),
        "mapping": _mapping_path(dest).exists(),
        "nodes": len(_nodes(graph)),
        "path": str(dest.relative_to(vu.ROOT)),
        "analysis": analysis_payload(dest, graph),
    }


@_route("/workflows/map", ["POST"])
async def save_workflow_map(body: dict = Body(...)) -> dict:
    """
    Enregistre le fichier <workflow>.map.json à côté du workflow.
    Corps : { "workflow_id": "frames__Wan22", "mapping": { "prompt": {"node":"6","input":"text"}, ... } }
    Une valeur `null` désactive explicitement un champ (prioritaire sur l'auto-détection).
    """
    key = body.get("workflow_id") or body.get("id") or body.get("workflow")
    resolved = find_workflow(str(key or ""))
    if not resolved:
        raise HTTPException(404, f"workflow introuvable : {key}")
    workflow_file, graph = resolved
    try:
        cleaned = clean_mapping(graph, body.get("mapping"))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    path = _mapping_path(workflow_file)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(cleaned, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)
    return {
        "saved": True,
        "file": path.name,
        "path": str(path.relative_to(vu.ROOT)),
        "mapping": cleaned,
    }


@_route("/workflows/{key}/analysis", ["GET"])
async def workflow_analysis(key: str) -> dict:
    resolved = find_workflow(key)
    if not resolved:
        raise HTTPException(404, f"workflow introuvable : {key}")
    return analysis_payload(*resolved)


@_route("/generate", ["POST"])
async def generate(
    payload: str = Form(...),
    start_frame: Optional[UploadFile] = File(None),
    end_frame: Optional[UploadFile] = File(None),
    source_video: Optional[UploadFile] = File(None),
    reference_0: Optional[UploadFile] = File(None),
    reference_1: Optional[UploadFile] = File(None),
    reference_2: Optional[UploadFile] = File(None),
    reference_3: Optional[UploadFile] = File(None),
) -> dict:
    try:
        params = json.loads(payload)
    except json.JSONDecodeError as exc:
        raise HTTPException(400, f"payload JSON invalide : {exc}") from exc
    if not isinstance(params, dict):
        raise HTTPException(400, "payload JSON invalide")

    if not await comfy.is_up():
        raise HTTPException(503, f"ComfyUI injoignable sur {comfy.base}")

    uploads = {
        "start_frame": await _save_upload(start_frame, "start_frame"),
        "end_frame": await _save_upload(end_frame, "end_frame"),
        "source_video": await _save_upload(source_video, "source_video"),
        "reference_0": await _save_upload(reference_0, "reference_0"),
        "reference_1": await _save_upload(reference_1, "reference_1"),
        "reference_2": await _save_upload(reference_2, "reference_2"),
        "reference_3": await _save_upload(reference_3, "reference_3"),
    }

    mode = str(params.get("origin_mode") or params.get("mode") or "t2v")
    job = Job(
        id=f"job_{uuid.uuid4().hex[:12]}",
        mode=mode,
        segments=1 if mode == "edit" else max(1, min(5, int(params.get("segment_total") or 1))),
    )
    JOBS[job.id] = job
    _spawn(run_job(job, params, uploads))
    return {"job_id": job.id, "segments": job.segments}


@_route("/jobs/{job_id}", ["GET"])
async def job_status(job_id: str) -> dict:
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "job introuvable")
    return job.snapshot()


@_route("/jobs/{job_id}/cancel", ["POST"])
async def cancel_job(job_id: str) -> dict:
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "job introuvable")
    job.cancel.set()
    job.status = "cancelled"
    await comfy.interrupt()
    await hub.send({"type": "error", "data": {"job_id": job.id, "message": "cancelled"}})
    return {"status": "cancelled"}


@_route("/director/expand", ["POST"])
async def director_expand(body: dict = Body(...)) -> dict:
    """Idee brute → storyboard JSON strict {clips:[{index,prompt,camera}]}."""
    try:
        return await director.expand(
            str(body.get("idea") or ""),
            int(body.get("num_segments") or 1),
            str(body.get("mode") or "t2v"),
            str(body.get("style_hint") or ""),
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@_route("/director/config", ["GET"])
async def director_config_get() -> dict:
    return director.load_config()


@_route("/director/config", ["POST"])
async def director_config_post(body: dict = Body(...)) -> dict:
    return director.save_config(body)


@_route("/director/test", ["POST"])
async def director_config_test(body: dict = Body(...)) -> dict:
    """Valide un profil LLM (sans l'enregistrer) via un mini /chat/completions."""
    return await director.test_connection(body)


@_route("/director/models", ["POST"])
async def director_models(body: dict = Body(...)) -> dict:
    """Liste les modèles disponibles chez le fournisseur configuré."""
    try:
        return await director.list_models(body)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=str(exc)[:200])


@_route("/stitch", ["POST"])
async def stitch(body: dict = Body(...)) -> dict:
    ids = [str(i) for i in (body.get("clip_ids") or [])]
    if not ids:
        raise HTTPException(400, "clip_ids vide")
    index = vu.history_index()

    paths: list[Path] = []
    for clip_id in ids:
        entry = index.get(clip_id)
        if not entry:
            raise HTTPException(404, f"clip inconnu : {clip_id}")
        path = vu.resolve_media(entry.get("url"))
        if not path or not path.exists():
            raise HTTPException(404, f"fichier manquant pour {clip_id}")
        paths.append(path)

    out_name = f"stitch_{uuid.uuid4().hex[:10]}.mp4"
    out_path = vu.OUTPUTS / out_name
    try:
        await asyncio.to_thread(vu.stitch, paths, out_path)
    except RuntimeError as exc:
        raise HTTPException(500, str(exc)) from exc

    info = await asyncio.to_thread(vu.probe, out_path)
    thumb = await asyncio.to_thread(vu.make_thumbnail, out_path, vu.THUMBS / f"{out_name}.jpg")
    first = index[ids[0]]
    clip = {
        "id": f"stitch_{uuid.uuid4().hex[:10]}",
        "mode": first.get("mode", "t2v"),
        "prompt": first.get("prompt", ""),
        "url": f"/media/{out_name}",
        "thumbnail": f"/media/thumbs/{thumb.name}",
        "ratio": first.get("ratio", "16:9"),
        "resolution": first.get("resolution", "480p"),
        "seed": first.get("seed", 0),
        "duration": info["duration"],
        "width": info["width"],
        "height": info["height"],
        "fps": info["fps"],
        "frames": info["frames"],
        "created_at": int(time.time() * 1000),
        "parent_id": None,
        "workflow_id": "ffmpeg",
        "stitched": True,
        "clip_ids": ids,
    }
    vu.add_history(clip)
    await hub.send({"type": "clip", "data": {"job_id": "stitch", "clip": clip}})
    return clip


@_route("/history", ["GET"])
async def history() -> list[dict]:
    return vu.load_history()


@_route("/history/{clip_id}", ["DELETE"])
async def delete_history(clip_id: str) -> dict:
    """Supprime un rendu (fichier + entrée d'historique)."""
    removed = vu.delete_history_entries([clip_id])
    if not removed:
        raise HTTPException(status_code=404, detail="Vidéo introuvable")
    await hub.send({"type": "clip_deleted", "data": {"id": clip_id}})
    return {"ok": True, "deleted": removed}


@_route("/history", ["DELETE"])
async def clear_history() -> dict:
    """Vide la bibliothèque de vidéos."""
    ids = [str(i.get("id")) for i in vu.load_history() if i.get("id")]
    removed = vu.delete_history_entries(ids)
    await hub.send({"type": "clip_deleted", "data": {"ids": ids}})
    return {"ok": True, "deleted": removed}


# --------------------------------------------------------------------------- #
# WebSocket
# --------------------------------------------------------------------------- #


async def _ws_endpoint(ws: WebSocket) -> None:
    await ws.accept()
    hub.clients.add(ws)
    try:
        await ws.send_json({"type": "status", "data": await status_payload()})
        while True:
            await ws.receive_text()  # keep-alive / ping du frontend
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        hub.clients.discard(ws)


@app.websocket("/ws")
async def ws_root(ws: WebSocket) -> None:
    await _ws_endpoint(ws)


@app.websocket("/ws/progress")
async def ws_progress(ws: WebSocket) -> None:
    await _ws_endpoint(ws)


# --------------------------------------------------------------------------- #
# Page de statut
# --------------------------------------------------------------------------- #

_INDEX_HTML = """<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>FALCON STUDIO — backend</title>
<style>
 body{margin:0;background:#070709;color:#e4e4e7;font:14px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;padding:48px}
 h1{font:700 22px/1.2 ui-sans-serif,system-ui;letter-spacing:.34em;color:#D2FF00;margin:0 0 4px}
 .muted{color:#71717a} .ok{color:#D2FF00} .bad{color:#ef4444}
 table{border-collapse:collapse;margin-top:20px;width:100%;max-width:820px}
 td,th{border-bottom:1px solid rgba(255,255,255,.08);padding:7px 10px;text-align:left}
 th{color:#a1a1aa;font-weight:500} code{color:#D2FF00}
</style></head><body>
<h1>FALCON</h1>
<div class="muted">backend local — ComfyUI <span id="comfy">…</span></div>
<table><tr><th>route</th><th>usage</th></tr>
<tr><td><code>GET /health</code></td><td>VRAM / file d'attente / état ComfyUI</td></tr>
<tr><td><code>GET /workflows</code></td><td>workflows des dossiers t2v · frames · references · edit · extend</td></tr>
<tr><td><code>POST /generate</code></td><td>lance 1 à 5 segments (auto-extend)</td></tr>
<tr><td><code>POST /stitch</code></td><td>assemble la timeline en un MP4 (FFmpeg)</td></tr>
<tr><td><code>GET /history</code></td><td>rendus + miniatures</td></tr>
<tr><td><code>WS /ws</code></td><td>progress · preview · clip · done · error</td></tr></table>
<p class="muted">dossiers : <code>workflows/&lt;mode&gt;</code> · <code>outputs/</code> · <code>temp/</code></p>
<script>
 fetch('/health').then(r=>r.json()).then(s=>{
   const el=document.getElementById('comfy');
   el.textContent = s.comfy ? ('OK - ' + s.vram.used + '/' + s.vram.total + ' Go, file ' + s.queue) : 'HORS LIGNE';
   el.className = s.comfy ? 'ok' : 'bad';
 }).catch(()=>{document.getElementById('comfy').textContent='HORS LIGNE'});
</script></body></html>"""


@app.get("/", response_class=HTMLResponse)
async def index() -> str:
    return _INDEX_HTML


@app.exception_handler(HTTPException)
async def http_error(_, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
