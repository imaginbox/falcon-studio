"""
FALCON STUDIO — video_utils.py
================================
Toutes les opérations FFmpeg / ffprobe du backend :

  * probing (durée, résolution, fps, nombre de frames, piste audio)
  * extraction de la dernière frame nette en PNG   (moteur auto-extend)
  * miniatures JPG                                 (galerie / timeline)
  * collage de segments en un MP4 final            (concat sans frame dupliquée)
  * arborescence + historique des rendus (outputs/history.json)

Prérequis : `ffmpeg` et `ffprobe` accessibles depuis le PATH
            (`start.bat` vérifie leur présence).
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

# --------------------------------------------------------------------------- #
# Arborescence
# --------------------------------------------------------------------------- #

ROOT = Path(__file__).resolve().parent
MODES = ("t2v", "frames", "references", "edit", "extend")

WORKFLOWS = ROOT / "workflows"
OUTPUTS = ROOT / "outputs"
THUMBS = OUTPUTS / "thumbs"
SOURCES = OUTPUTS / "sources"
TEMP = ROOT / "temp"
UPLOADS = TEMP / "uploads"

HISTORY_FILE = OUTPUTS / "history.json"
HISTORY_LIMIT = 500

# CREATE_NO_WINDOW sous Windows : évite d'ouvrir une console pour chaque ffmpeg
_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def ensure_dirs() -> None:
    """Crée workflows/<mode>/, outputs/, temp/ (idempotent)."""
    for folder in [WORKFLOWS, OUTPUTS, THUMBS, SOURCES, TEMP, UPLOADS] + [
        WORKFLOWS / mode for mode in MODES
    ]:
        folder.mkdir(parents=True, exist_ok=True)


# --------------------------------------------------------------------------- #
# Exécution des binaires
# --------------------------------------------------------------------------- #


def ffmpeg_exe() -> str:
    exe = shutil.which("ffmpeg")
    if not exe:
        raise RuntimeError("ffmpeg introuvable dans le PATH — installez FFmpeg puis relancez start.bat")
    return exe


def ffprobe_exe() -> str:
    exe = shutil.which("ffprobe")
    if not exe:
        raise RuntimeError("ffprobe introuvable dans le PATH — installez FFmpeg puis relancez start.bat")
    return exe


def _run(cmd: list[str], timeout: int = 600) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        timeout=timeout,
        creationflags=_NO_WINDOW,
    )


def _run_bytes(cmd: list[str], timeout: int = 600) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, timeout=timeout, creationflags=_NO_WINDOW)


def _fail(proc: subprocess.CompletedProcess, action: str) -> None:
    tail = (proc.stderr or proc.stdout or "").strip()[-700:]
    raise RuntimeError(f"{action} a échoué (code {proc.returncode}) : {tail}")


# --------------------------------------------------------------------------- #
# Probing
# --------------------------------------------------------------------------- #


def _parse_rate(value: str | None) -> float:
    if not value or value in ("0/0", "N/A"):
        return 25.0
    try:
        if "/" in value:
            num, den = value.split("/")
            num, den = float(num), float(den)
            return num / den if den else 25.0
        return float(value)
    except (ValueError, ZeroDivisionError):
        return 25.0


def probe(path: Path | str) -> dict:
    """Retourne {duration, width, height, fps, frames, has_audio, codec}."""
    path = Path(path)
    proc = _run(
        [
            ffprobe_exe(),
            "-v", "error",
            "-print_format", "json",
            "-show_format",
            "-show_streams",
            "-count_packets",
            str(path),
        ],
        timeout=120,
    )
    if proc.returncode != 0:
        _fail(proc, f"ffprobe {path.name}")
    data = json.loads(proc.stdout or "{}")

    video = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), None)
    audio = next((s for s in data.get("streams", []) if s.get("codec_type") == "audio"), None)
    if not video:
        raise RuntimeError(f"aucun flux vidéo dans {path.name}")

    fps = _parse_rate(video.get("avg_frame_rate") or video.get("r_frame_rate"))
    duration = float(data.get("format", {}).get("duration") or video.get("duration") or 0.0)

    frames = None
    if video.get("nb_read_packets"):
        try:
            frames = int(video["nb_read_packets"])
        except (TypeError, ValueError):
            frames = None
    if not frames and duration and fps:
        frames = max(1, int(round(duration * fps)))

    return {
        "path": str(path),
        "duration": round(duration, 3),
        "width": int(video.get("width") or 0),
        "height": int(video.get("height") or 0),
        "fps": round(fps, 3),
        "frames": frames,
        "has_audio": audio is not None,
        "codec": video.get("codec_name"),
    }


# --------------------------------------------------------------------------- #
# Frames & miniatures
# --------------------------------------------------------------------------- #


def extract_frame(video: Path | str, at: float, out_png: Path) -> Path:
    """Extrait UNE frame à `at` secondes en PNG."""
    video, out_png = Path(video), Path(out_png)
    proc = _run(
        [ffmpeg_exe(), "-y", "-ss", f"{max(0.0, at):.3f}", "-i", str(video), "-frames:v", "1", str(out_png)],
        timeout=180,
    )
    if proc.returncode != 0 or not out_png.exists() or out_png.stat().st_size == 0:
        _fail(proc, f"extraction frame {video.name}")
    return out_png


def extract_last_frame(video: Path | str, out_png: Path, back: float = 0.06) -> Path:
    """
    Dernière frame nette du clip — matière première du moteur auto-extend :
    elle est ré-injectée en LoadImage pour le segment suivant (Image-to-Video).
    """
    video, out_png = Path(video), Path(out_png)
    try:
        duration = probe(video)["duration"]
    except Exception:
        duration = 0.0
    target = max(0.0, duration - back)

    proc = _run(
        [ffmpeg_exe(), "-y", "-ss", f"{target:.3f}", "-i", str(video), "-frames:v", "1", str(out_png)],
        timeout=180,
    )
    if proc.returncode != 0 or not out_png.exists() or out_png.stat().st_size == 0:
        # repli : -sseof (depuis la fin) si le seek est raté
        proc = _run(
            [ffmpeg_exe(), "-y", "-sseof", f"-{back}", "-i", str(video), "-frames:v", "1", str(out_png)],
            timeout=180,
        )
        if proc.returncode != 0 or not out_png.exists() or out_png.stat().st_size == 0:
            _fail(proc, f"dernière frame de {video.name}")
    return out_png


def make_thumbnail(video: Path | str, out_jpg: Path, at: float = 0.6, width: int = 480) -> Path:
    video, out_jpg = Path(video), Path(out_jpg)
    out_jpg.parent.mkdir(parents=True, exist_ok=True)
    try:
        duration = probe(video)["duration"]
        start = min(max(0.0, at), max(0.0, duration - 0.05))
    except Exception:
        start = 0.0

    proc = _run(
        [
            ffmpeg_exe(), "-y",
            "-ss", f"{start:.3f}",
            "-i", str(video),
            "-frames:v", "1",
            "-vf", f"scale={width}:-2",
            "-q:v", "4",
            str(out_jpg),
        ],
        timeout=180,
    )
    if proc.returncode != 0 or not out_jpg.exists() or out_jpg.stat().st_size == 0:
        proc = _run(
            [ffmpeg_exe(), "-y", "-i", str(video), "-frames:v", "1",
             "-vf", f"scale={width}:-2", "-q:v", "4", str(out_jpg)],
            timeout=180,
        )
        if proc.returncode != 0 or not out_jpg.exists():
            _fail(proc, f"miniature de {video.name}")
    return out_jpg


# --------------------------------------------------------------------------- #
# Collage FFmpeg
# --------------------------------------------------------------------------- #


def stitch(paths: list[Path], out_mp4: Path, drop_junction_frames: bool = True) -> Path:
    """
    Assemble les segments en un seul MP4.

    Sans saut d'image : à chaque jonction, le segment N et le segment N+1
    partagent une frame identique (le segment N+1 est né de la dernière frame
    du segment N). On retire donc la dernière frame de chaque segment sauf le
    dernier, puis on concatène en ré-encodant (une seule passe, CRF 18).
    """
    if not paths:
        raise RuntimeError("aucun segment à assembler")
    out_mp4.parent.mkdir(parents=True, exist_ok=True)

    if len(paths) == 1:
        shutil.copy2(paths[0], out_mp4)
        return out_mp4

    infos = [probe(p) for p in paths]
    target = infos[0]
    width, height, fps = target["width"], target["height"], target["fps"] or 25.0
    any_audio = any(i["has_audio"] for i in infos)

    cmd: list[str] = [ffmpeg_exe(), "-y", "-hide_banner", "-loglevel", "error"]
    filters: list[str] = []

    for idx, (path, info) in enumerate(zip(paths, infos)):
        cmd += ["-i", str(path)]

        n_frames = info.get("frames") or max(1, int(round(info["duration"] * (info["fps"] or fps))))
        is_last = idx == len(paths) - 1
        keep = n_frames if (is_last or not drop_junction_frames) else max(1, n_frames - 1)
        keep_seconds = keep / (info["fps"] or fps)

        ops: list[str] = []
        if (info["width"], info["height"]) != (width, height):
            ops.append(
                f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
                f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2"
            )
        ops += ["setsar=1", f"trim=end_frame={keep}", "setpts=PTS-STARTPTS", f"fps={fps:g}"]
        # l'étiquette d'entrée colle au premier filtre : [0:v]setsar=1,trim=…
        filters.append(f"[{idx}:v]" + ",".join(ops) + f"[v{idx}]")

        if any_audio:
            if info["has_audio"]:
                filters.append(
                    f"[{idx}:a]atrim=0:{keep_seconds:.4f},asetpts=PTS-STARTPTS,"
                    f"aresample=48000,"
                    f"aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a{idx}]"
                )
            else:
                filters.append(
                    f"anullsrc=channel_layout=stereo:sample_rate=48000,"
                    f"atrim=0:{keep_seconds:.4f},asetpts=PTS-STARTPTS[a{idx}]"
                )

    joiner = "".join(
        f"[v{i}][a{i}]" if any_audio else f"[v{i}]" for i in range(len(paths))
    )
    filters.append(f"{joiner}concat=n={len(paths)}:v=1:a={1 if any_audio else 0}[v][a]" if any_audio
                   else f"{joiner}concat=n={len(paths)}:v=1:a=0[v]")

    cmd += ["-filter_complex", ";".join(filters), "-map", "[v]"]
    if any_audio:
        cmd += ["-map", "[a]", "-c:a", "aac", "-b:a", "192k"]
    else:
        cmd += ["-an"]
    cmd += [
        "-c:v", "libx264",
        "-preset", "medium",
        "-crf", "18",
        "-pix_fmt", "yuv420p",
        "-r", f"{fps:g}",
        "-movflags", "+faststart",
        str(out_mp4),
    ]

    proc = _run(cmd, timeout=1800)
    if proc.returncode != 0 or not out_mp4.exists() or out_mp4.stat().st_size == 0:
        _fail(proc, "assemblage FFmpeg")
    return out_mp4


# --------------------------------------------------------------------------- #
# Historique des rendus
# --------------------------------------------------------------------------- #


def load_history() -> list[dict]:
    if not HISTORY_FILE.exists():
        return []
    try:
        data = json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, json.JSONDecodeError):
        return []


def save_history(items: list[dict]) -> None:
    OUTPUTS.mkdir(parents=True, exist_ok=True)
    tmp = HISTORY_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(items[:HISTORY_LIMIT], ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(HISTORY_FILE)


def add_history(entry: dict) -> dict:
    items = load_history()
    items = [i for i in items if i.get("id") != entry.get("id")]
    items.insert(0, entry)
    save_history(items)
    return entry


def history_index() -> dict[str, dict]:
    return {str(i.get("id")): i for i in load_history()}


def _inside_outputs(path: Path) -> bool:
    """Évite de supprimer un fichier situé hors du dossier des sorties."""
    try:
        return path.resolve().is_relative_to(OUTPUTS.resolve())
    except (OSError, ValueError):
        return False


def delete_history_entries(ids: list[str]) -> int:
    """Retire des rendus de l'historique et supprime leurs fichiers associés.

    Ne touche que les fichiers situés dans outputs/. Les entrées introuvables
    sont ignorées. Renvoie le nombre d'entrées réellement supprimées.
    """
    wanted = {str(i) for i in ids if str(i)}
    if not wanted:
        return 0

    items = load_history()
    doomed = [i for i in items if str(i.get("id")) in wanted]
    if not doomed:
        return 0

    for entry in doomed:
        clip_id = str(entry.get("id"))
        for url in (entry.get("url"), entry.get("source_url")):
            path = resolve_media(url)
            if path and _inside_outputs(path) and path.is_file():
                try:
                    path.unlink()
                except OSError:
                    pass
        for folder in (THUMBS, SOURCES):
            for path in folder.glob(f"{clip_id}*"):
                try:
                    path.unlink()
                except OSError:
                    pass

    save_history([i for i in items if str(i.get("id")) not in wanted])
    return len(doomed)


def resolve_media(url: str | None) -> Path | None:
    """Convertit une URL '/media/xxx.mp4' (ou un chemin absolu) en chemin local."""
    if not url:
        return None
    if url.startswith("/media/"):
        return OUTPUTS / url[len("/media/"):]
    if url.startswith(("http://", "https://")):
        name = url.rstrip("/").split("/")[-1]
        return OUTPUTS / name
    p = Path(url)
    return p if p.is_absolute() else (OUTPUTS / url)


def slugify(value: str, fallback: str = "clip") -> str:
    value = re.sub(r"[^\w\-]+", "_", value or "").strip("_")
    return value[:60] or fallback
