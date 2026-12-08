"""
FALCON STUDIO — comfy_bridge.py
================================
Pont asynchrone (httpx + websockets) vers l'instance ComfyUI locale.

Endpoints ComfyUI utilisés :
    GET  /system_stats               → VRAM / device
    GET  /queue                      → file d'attente
    POST /upload/image               → envoi d'une image OU d'une vidéo (input/)
    POST /prompt                     → mise en file d'un graph (format API)
    GET  /history/{prompt_id}        → résultats d'un job
    GET  /view?filename=&subfolder=&type= → téléchargement d'une frame / vidéo
    POST /interrupt                  → annulation
    WS   /ws?clientId=…              → events d'exécution (progress, preview, …)
"""

from __future__ import annotations

import asyncio
import base64
import json
import mimetypes
import os
import time
from pathlib import Path
from typing import Any, Awaitable, Callable

import httpx
import websockets

DEFAULT_URL = os.environ.get("COMFYUI_URL", "http://127.0.0.1:8188").rstrip("/")

VIDEO_EXT = {".mp4", ".webm", ".mov", ".mkv", ".avi", ".gif", ".m4v"}
PREVIEW_MAX_BYTES = 48 * 1024 * 1024


class ComfyError(RuntimeError):
    """Erreur remontée depuis ComfyUI."""


def _mime(path: Path) -> str:
    return mimetypes.guess_type(path.name)[0] or "application/octet-stream"


class ComfyBridge:
    def __init__(self, base_url: str = DEFAULT_URL) -> None:
        self.base = base_url.rstrip("/")
        self.ws_base = self.base.replace("https://", "wss://").replace("http://", "ws://")
        self.http = httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=5.0))

    async def close(self) -> None:
        try:
            await self.http.aclose()
        except Exception:  # pragma: no cover
            pass

    def set_base(self, url: str) -> str:
        """Change l'URL de ComfyUI à chaud (réglages de l'application)."""
        self.base = (url or "").strip().rstrip("/") or DEFAULT_URL
        self.ws_base = self.base.replace("https://", "wss://").replace("http://", "ws://")
        return self.base

    # ------------------------------------------------------------------ #
    # État
    # ------------------------------------------------------------------ #

    async def is_up(self) -> bool:
        try:
            r = await self.http.get(f"{self.base}/system_stats", timeout=3.0)
            return r.status_code == 200
        except Exception:
            return False

    async def system_stats(self) -> dict:
        r = await self.http.get(f"{self.base}/system_stats", timeout=8.0)
        r.raise_for_status()
        return r.json()

    async def vram_gb(self) -> tuple[float, float]:
        """→ (utilisé, total) en gigaoctets."""
        stats = await self.system_stats()
        devices = stats.get("devices") or [{}]
        dev = devices[0]
        total = float(dev.get("vram_total") or 0) / (1024 ** 3)
        free = float(dev.get("vram_free") or 0) / (1024 ** 3)
        used = max(0.0, total - free)
        return round(used, 2), round(total, 2)

    async def queue_size(self) -> int:
        r = await self.http.get(f"{self.base}/queue", timeout=8.0)
        r.raise_for_status()
        data = r.json()
        return len(data.get("queue_running") or []) + len(data.get("queue_pending") or [])

    async def interrupt(self) -> None:
        try:
            await self.http.post(f"{self.base}/interrupt", timeout=8.0)
        except Exception:
            pass

    # ------------------------------------------------------------------ #
    # Médias
    # ------------------------------------------------------------------ #

    async def upload(self, path: Path | str) -> str:
        """
        Envoie un fichier vers le dossier input/ de ComfyUI.
        Fonctionne pour les images (LoadImage) comme pour les vidéos
        (VHS_LoadVideo / LoadVideo lisent depuis input/).
        Retourne le nom réellement stocké côté ComfyUI.
        """
        path = Path(path)
        if not path.exists():
            raise ComfyError(f"fichier introuvable : {path.name}")
        try:
            with path.open("rb") as fh:
                r = await self.http.post(
                    f"{self.base}/upload/image",
                    files={"image": (path.name, fh, _mime(path))},
                    data={"overwrite": "true", "type": "input"},
                    timeout=300.0,
                )
            r.raise_for_status()
            data = r.json()
            return str(data.get("name") or path.name)
        except httpx.HTTPError as exc:  # pragma: no cover
            raise ComfyError(f"échec d'upload {path.name} : {exc}") from exc

    # ------------------------------------------------------------------ #
    # Exécution
    # ------------------------------------------------------------------ #

    async def queue_prompt(self, graph: dict, client_id: str) -> str:
        try:
            r = await self.http.post(
                f"{self.base}/prompt",
                json={"prompt": graph, "client_id": client_id},
                timeout=60.0,
            )
        except httpx.HTTPError as exc:
            raise ComfyError(f"ComfyUI injoignable ({self.base}) : {exc}") from exc
        if r.status_code >= 400:
            raise ComfyError(f"/prompt → {r.status_code} : {r.text[:400]}")
        data = r.json()
        errors = data.get("node_errors") or {}
        if errors:
            first = next(iter(errors.values()), {})
            msgs = [e.get("message", "") for e in first.get("errors", []) if isinstance(e, dict)]
            raise ComfyError("workflow invalide : " + (" ; ".join(msgs) or str(first))[:300])
        prompt_id = data.get("prompt_id")
        if not prompt_id:
            raise ComfyError(f"pas de prompt_id : {json.dumps(data)[:300]}")
        return str(prompt_id)

    async def history(self, prompt_id: str) -> dict:
        try:
            r = await self.http.get(f"{self.base}/history/{prompt_id}", timeout=20.0)
            if r.status_code != 200:
                return {}
            data = r.json()
            return data.get(prompt_id) or {}
        except Exception:
            return {}

    async def view(self, filename: str, subfolder: str = "", type_: str = "output") -> bytes:
        r = await self.http.get(
            f"{self.base}/view",
            params={"filename": filename, "subfolder": subfolder, "type": type_},
            timeout=180.0,
        )
        r.raise_for_status()
        return r.content

    @staticmethod
    def find_video_output(history_entry: dict) -> dict | None:
        """Cherche la vidéo produite (SaveVideo, VHS_VideoCombine, …) dans /history."""
        outputs = (history_entry or {}).get("outputs") or {}
        for node in outputs.values():
            if not isinstance(node, dict):
                continue
            for key in ("videos", "gifs", "images", "audio"):
                for item in node.get(key) or []:
                    if not isinstance(item, dict):
                        continue
                    name = str(item.get("filename") or "")
                    fmt = str(item.get("format") or "")
                    if Path(name).suffix.lower() in VIDEO_EXT or fmt.startswith("video") or fmt == "video/h264-mp4":
                        return {
                            "filename": name,
                            "subfolder": str(item.get("subfolder") or ""),
                            "type": str(item.get("type") or "output"),
                        }
        # dernier recours : n'importe quel fichier vidéo présent
        for node in outputs.values():
            if not isinstance(node, dict):
                continue
            for items in node.values():
                if not isinstance(items, list):
                    continue
                for item in items:
                    if isinstance(item, dict) and Path(str(item.get("filename") or "")).suffix.lower() in VIDEO_EXT:
                        return {
                            "filename": str(item["filename"]),
                            "subfolder": str(item.get("subfolder") or ""),
                            "type": str(item.get("type") or "output"),
                        }
        return None

    async def wait_for_video(self, prompt_id: str, timeout: float = 900.0) -> dict:
        """Attend la fin du job (polling /history) puis renvoie l'entrée d'historique."""
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            entry = await self.history(prompt_id)
            if entry:
                return entry
            await asyncio.sleep(1.0)
        raise ComfyError(f"timeout en attendant le résultat {prompt_id}")

    # ------------------------------------------------------------------ #
    # Streaming des events (WebSocket + repli polling)
    # ------------------------------------------------------------------ #

    async def stream(
        self,
        prompt_id: str,
        client_id: str,
        on_progress: Callable[[dict], Awaitable[None]] | None = None,
        on_preview: Callable[[str], Awaitable[None]] | None = None,
        on_error: Callable[[str], Awaitable[None]] | None = None,
        timeout: float = 1800.0,
    ) -> None:
        """
        Relaie les events d'exécution de ComfyUI.
        - progress : {"value","max","stage"}
        - preview  : data-URL (base64)
        Si le WebSocket échoue, bascule automatiquement sur /history (polling).
        """
        uri = f"{self.ws_base}/ws?clientId={client_id}"
        deadline = time.monotonic() + timeout

        while True:
            if await self.history(prompt_id):
                return  # déjà terminé (reprise / repli)
            try:
                async with websockets.connect(
                    uri, max_size=PREVIEW_MAX_BYTES, open_timeout=5, close_timeout=2
                ) as ws:
                    async for raw in ws:
                        done = await self._handle_message(
                            raw, prompt_id, on_progress, on_preview, on_error
                        )
                        if done:
                            return
                        if time.monotonic() > deadline:
                            raise ComfyError("délai d'exécution dépassé")
                    # socket fermée sans completion → vérifie l'historique
                    if await self.history(prompt_id):
                        return
            except ComfyError:
                raise
            except Exception:
                # WS indisponible → polling REST
                entry = await self.history(prompt_id)
                if entry:
                    return
                await asyncio.sleep(1.5)

            if time.monotonic() > deadline:
                raise ComfyError("délai d'exécution dépassé")
            await asyncio.sleep(0.6)

    async def _handle_message(
        self,
        raw: Any,
        prompt_id: str,
        on_progress,
        on_preview,
        on_error,
    ) -> bool:
        """Traite un message WS. Renvoie True quand le job est terminé."""

        # --- frame binaire : preview (type 1 = image, 2 = audio) -------------
        if isinstance(raw, (bytes, bytearray)):
            if len(raw) >= 8 and int.from_bytes(raw[:4], "little") == 1 and on_preview:
                fmt = "image/png" if int.from_bytes(raw[4:8], "little") == 2 else "image/jpeg"
                b64 = base64.b64encode(bytes(raw[8:])).decode("ascii")
                await on_preview(f"data:{fmt};base64,{b64}")
            return False

        try:
            msg = json.loads(raw)
        except (TypeError, ValueError, json.JSONDecodeError):
            return False

        mtype = msg.get("type") or ""
        data = msg.get("data") or {}
        if data.get("prompt_id") and str(data["prompt_id"]) != str(prompt_id):
            return False  # event d'un autre job

        if mtype in ("preview", "preview_image", "executed_preview"):
            image = data.get("image")
            if isinstance(image, str) and on_preview:
                await on_preview(image if image.startswith("data:") else f"data:image/jpeg;base64,{image}")
            elif isinstance(image, dict) and on_preview:
                try:
                    blob = await self.view(
                        str(image.get("filename")), str(image.get("subfolder") or ""),
                        str(image.get("type") or "preview"),
                    )
                    await on_preview("data:image/png;base64," + base64.b64encode(blob).decode("ascii"))
                except Exception:
                    pass
            return False

        if mtype == "progress" and on_progress:
            await on_progress(
                {
                    "value": int(data.get("value") or 0),
                    "max": int(data.get("max") or 1),
                    "stage": _stage_for_node(str(data.get("node") or "")),
                }
            )
            return False

        if mtype == "executing":
            node = data.get("node")
            if node is None:
                return True  # fin du prompt
            if on_progress:
                await on_progress({"value": 0, "max": 1, "stage": _stage_for_node(str(node))})
            return False

        if mtype == "execution_start":
            if on_progress:
                await on_progress({"value": 0, "max": 1, "stage": "encode"})
            return False

        if mtype in ("execution_error", "execution_interrupted"):
            message = (
                data.get("exception_message")
                or data.get("exception_type")
                or ("exécution interrompue" if mtype == "execution_interrupted" else "erreur ComfyUI")
            )
            if on_error:
                await on_error(str(message))
            return True

        if mtype == "execution_success":
            return True

        return False


def _stage_for_node(node_type: str) -> str:
    """Mappe un class_type ComfyUI sur une étape UI (encode / sample / decode)."""
    lowered = node_type.lower()
    if any(k in lowered for k in ("textencode", "clipencode", "cliploader", "tokenizer")):
        return "encode"
    if any(k in lowered for k in ("savevideo", "vhs_video", "vhs_videocombine", "saveanimated")):
        return "decode"
    if any(k in lowered for k in ("ksampler", "sampler", "randomnoise", "unet", "model", "vae", "latent")):
        return "sample"
    return "sample"
