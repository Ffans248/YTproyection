#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Helper CLI for Holyrics YouTube Projection module.
Receives a single Base64-encoded UTF-8 JSON payload as argv[1] and emits
line-oriented UTF-8 messages:
  STATUS:<text>
  PROGRESS:<percent>|<speed>|<eta>
  RESULT:<json>

Supports synchronous actions ("search", "download") as well as fast
detached-worker actions ("start_search", "start_download", "status", "cancel")
so Holyrics h.process(...) calls always finish well under 5 seconds.
"""

import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

ANSI_ESCAPE_RE = re.compile(r"\x1b\[[0-9;]*[mK]")
YT_ID_PATTERNS = [
    re.compile(r"(?:youtube\.com/watch\?(?:.*&)?v=|music\.youtube\.com/watch\?(?:.*&)?v=)([A-Za-z0-9_-]{11})"),
    re.compile(r"youtu\.be/([A-Za-z0-9_-]{11})"),
    re.compile(r"youtube\.com/(?:shorts|live|embed|v)/([A-Za-z0-9_-]{11})"),
    re.compile(r"^([A-Za-z0-9_-]{11})$"),
]
ILLEGAL_WIN_CHARS_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
JOB_ID_RE = re.compile(r"^[A-Za-z0-9_-]{6,64}$")


def configure_utf8_stdio():
    for stream_name in ("stdout", "stderr"):
        stream = getattr(sys, stream_name, None)
        if stream is not None and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def emit(line):
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


def emit_status(message):
    emit("STATUS:" + str(message))


def emit_result(payload):
    emit("RESULT:" + json.dumps(payload, ensure_ascii=False))


def get_jobs_dir():
    jobs_dir = Path(tempfile.gettempdir()) / "ytp_jobs"
    jobs_dir.mkdir(parents=True, exist_ok=True)
    return jobs_dir


def get_job_file(job_id):
    if not job_id or not JOB_ID_RE.match(str(job_id)):
        raise ValueError("Identificador de trabajo inválido.")
    return get_jobs_dir() / f"{job_id}.json"


def write_job_state(job_file, data):
    tmp_file = job_file.with_name(f"{job_file.name}.{os.getpid()}.tmp")
    raw = json.dumps(data, ensure_ascii=False)
    for attempt in range(4):
        try:
            tmp_file.write_text(raw, encoding="utf-8")
            os.replace(str(tmp_file), str(job_file))
            return
        except OSError:
            if attempt == 3:
                try:
                    if tmp_file.exists():
                        tmp_file.unlink()
                except Exception:
                    pass
                raise
            time.sleep(0.03)


def read_job_state(job_file):
    for attempt in range(4):
        try:
            if not job_file.is_file():
                return None
            return json.loads(job_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            if attempt == 3:
                return None
            time.sleep(0.03)
    return None


def find_yt_dlp(script_dir):
    local_exe = script_dir / "yt-dlp.exe"
    if local_exe.is_file():
        return [str(local_exe)]
    which_exe = shutil.which("yt-dlp")
    if which_exe:
        return [which_exe]
    try:
        import yt_dlp  # noqa: F401
        return [sys.executable, "-m", "yt_dlp"]
    except Exception:
        return None


def find_ffmpeg(script_dir):
    local_exe = script_dir / "ffmpeg.exe"
    if local_exe.is_file():
        return str(local_exe)
    which_exe = shutil.which("ffmpeg")
    if which_exe:
        return which_exe
    return None


def extract_video_id(url_or_id):
    if not url_or_id:
        return None
    text = str(url_or_id).strip()
    for pat in YT_ID_PATTERNS:
        m = pat.search(text)
        if m:
            return m.group(1)
    return None


def sanitize_filename(title, max_len=75):
    cleaned = ILLEGAL_WIN_CHARS_RE.sub("", str(title or ""))
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    cleaned = cleaned.rstrip(". ")
    if not cleaned:
        cleaned = "YouTube Video"
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len].rstrip(". ")
    return cleaned or "YouTube Video"


def sanitize_folder_name(folder):
    raw = str(folder or "YouTube").strip()
    parts = [p for p in re.split(r"[\\/]+", raw) if p and p not in (".", "..")]
    safe_parts = []
    for part in parts:
        clean_part = ILLEGAL_WIN_CHARS_RE.sub("", part).strip().rstrip(". ")
        if clean_part:
            safe_parts.append(clean_part)
    return Path(*safe_parts) if safe_parts else Path("YouTube")


def resolve_video_dir(script_dir, output_folder, custom_output_dir=None):
    if custom_output_dir:
        video_dir = Path(str(custom_output_dir)).expanduser().resolve()
    else:
        rel_folder = sanitize_folder_name(output_folder)
        # Expected layout: <Holyrics>/files/media/file/yt_projection/yt_helper.py
        # Target video dir: <Holyrics>/files/media/video/<output_folder>
        video_dir = (script_dir.parent.parent / "video" / rel_folder).resolve()
    video_dir.mkdir(parents=True, exist_ok=True)
    return video_dir


def format_duration(seconds):
    if seconds is None:
        return ""
    try:
        total = int(float(seconds))
    except (TypeError, ValueError):
        return ""
    if total <= 0:
        return ""
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours > 0:
        return f"{hours:d}:{minutes:02d}:{secs:02d}"
    return f"{minutes:d}:{secs:02d}"


def run_subprocess_utf8(cmd, cwd=None):
    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    creationflags = 0
    if os.name == "nt" and hasattr(subprocess, "CREATE_NO_WINDOW"):
        creationflags = subprocess.CREATE_NO_WINDOW
    return subprocess.run(
        cmd,
        cwd=cwd,
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        creationflags=creationflags,
    )


class SyncReporter:
    def status(self, message):
        emit_status(message)

    def progress(self, pct, raw_progress_line, detail):
        if raw_progress_line:
            emit(raw_progress_line)

    def set_tmp_dir(self, tmp_dir):
        pass

    def finish(self, result):
        emit_result(result)
        return 0 if result.get("ok") else 1


class JobFileReporter:
    def __init__(self, job_file, initial_message):
        self.job_file = job_file
        self.last_progress_write = 0.0
        self.state = {
            "state": "running",
            "pid": os.getpid(),
            "tmp_dir": "",
            "progress": 0,
            "message": initial_message,
            "detail": "",
            "result": None,
        }
        write_job_state(self.job_file, self.state)

    def status(self, message):
        self.state["message"] = str(message)
        write_job_state(self.job_file, self.state)

    def progress(self, pct, raw_progress_line, detail):
        if pct is not None:
            self.state["progress"] = pct
        if detail:
            self.state["detail"] = detail
        now = time.monotonic()
        if now - self.last_progress_write >= 0.2 or pct == 100:
            self.last_progress_write = now
            write_job_state(self.job_file, self.state)

    def set_tmp_dir(self, tmp_dir):
        self.state["tmp_dir"] = str(tmp_dir or "")
        write_job_state(self.job_file, self.state)

    def finish(self, result):
        ok = bool(result.get("ok"))
        self.state["state"] = "done" if ok else "error"
        if ok:
            self.state["progress"] = 100
        self.state["tmp_dir"] = ""
        self.state["result"] = result
        write_job_state(self.job_file, self.state)
        return 0 if ok else 1


def handle_search(yt_dlp_cmd, payload, reporter):
    query = str(payload.get("query") or "").strip()
    if not query:
        return reporter.finish({"ok": False, "error": "La consulta de búsqueda está vacía."})

    try:
        limit = int(payload.get("limit", 10))
    except (TypeError, ValueError):
        limit = 10
    limit = max(1, min(limit, 20))

    reporter.status(f"Buscando en YouTube: {query}")
    cmd = yt_dlp_cmd + [
        "--flat-playlist",
        "--dump-json",
        "--no-warnings",
        "--ignore-errors",
        "--skip-download",
        f"ytsearch{limit}:{query}",
    ]
    proc = run_subprocess_utf8(cmd)

    items = []
    for raw_line in proc.stdout.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
        except json.JSONDecodeError:
            continue

        vid = obj.get("id") or ""
        if not vid:
            continue
        title = obj.get("title") or vid
        channel = obj.get("channel") or obj.get("uploader") or ""
        duration = obj.get("duration")
        duration_str = obj.get("duration_string") or format_duration(duration)
        if not duration_str and obj.get("live_status") == "is_live":
            duration_str = "EN VIVO"
        url = obj.get("webpage_url") or obj.get("url") or f"https://www.youtube.com/watch?v={vid}"
        if not str(url).startswith("http"):
            url = f"https://www.youtube.com/watch?v={vid}"

        items.append({
            "id": vid,
            "title": title,
            "channel": channel,
            "duration": duration,
            "duration_str": duration_str,
            "url": url,
        })

    if not items and proc.returncode != 0:
        err_msg = (proc.stderr or "").strip() or "No se pudo realizar la búsqueda en YouTube."
        return reporter.finish({"ok": False, "error": err_msg})

    return reporter.finish({"ok": True, "items": items})


def find_cached_video(video_dir, video_id):
    suffix = f"[{video_id}].mp4"
    for entry in video_dir.iterdir():
        if entry.is_file() and entry.name.endswith(suffix) and entry.stat().st_size > 0:
            return entry
    return None


def try_get_cached_result(script_dir, payload):
    url = str(payload.get("url") or "").strip()
    if not url:
        return None
    output_folder = payload.get("output_folder") or "YouTube"
    custom_output_dir = payload.get("custom_output_dir") or None
    video_dir = resolve_video_dir(script_dir, output_folder, custom_output_dir)
    video_id = extract_video_id(url)
    title_hint = str(payload.get("title") or "").strip()
    if video_id:
        cached = find_cached_video(video_dir, video_id)
        if cached is not None:
            title_from_name = cached.name[: -(len(f"[{video_id}].mp4"))].strip()
            return {
                "ok": True,
                "cached": True,
                "filename": cached.name,
                "title": title_hint or title_from_name,
                "video_id": video_id,
            }
    return None


def fetch_video_info(yt_dlp_cmd, url):
    cmd = yt_dlp_cmd + [
        "--dump-json",
        "--no-playlist",
        "--no-warnings",
        "--skip-download",
        url,
    ]
    proc = run_subprocess_utf8(cmd)
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(err or "No se pudo obtener la información del video.")
    for line in proc.stdout.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            return json.loads(line)
        except json.JSONDecodeError:
            continue
    raise RuntimeError("Respuesta inválida al consultar metadatos del video.")


def build_format_selector(quality):
    q = str(quality or "1080").strip().lower()
    if q.isdigit():
        return (
            f"bv*[vcodec^=avc1][height<={q}]+ba[acodec^=mp4a]/"
            f"b[ext=mp4][height<={q}]/"
            f"bv*[height<={q}]+ba/"
            f"best[height<={q}]"
        )
    return (
        "bv*[vcodec^=avc1]+ba[acodec^=mp4a]/"
        "b[ext=mp4]/"
        "bv*+ba/"
        "best"
    )


def parse_progress_line(line):
    clean = ANSI_ESCAPE_RE.sub("", line).strip()
    if not clean.startswith("PROGRESS:"):
        return None
    parts = [p.strip() for p in clean[len("PROGRESS:"):].split("|")]
    while len(parts) < 3:
        parts.append("")
    pct_str, speed_str, eta_str = parts[0], parts[1], parts[2]
    raw_line = "PROGRESS:" + "|".join([pct_str, speed_str, eta_str])

    pct_num = None
    m = re.search(r"(\d+(?:\.\d+)?)", pct_str)
    if m:
        try:
            pct_num = max(0, min(100, round(float(m.group(1)))))
        except ValueError:
            pct_num = None

    detail_parts = []
    if pct_str and pct_str != "NA":
        detail_parts.append(pct_str)
    if speed_str and speed_str not in ("NA", "Unknown B/s"):
        detail_parts.append(speed_str)
    if eta_str and eta_str not in ("NA", "Unknown"):
        detail_parts.append(f"ETA {eta_str}")
    detail = "  •  ".join(detail_parts)

    return pct_num, raw_line, detail


def handle_download(script_dir, yt_dlp_cmd, payload, reporter):
    url = str(payload.get("url") or "").strip()
    if not url:
        return reporter.finish({"ok": False, "error": "La URL del video está vacía."})

    quality = str(payload.get("quality") or "1080").strip()
    output_folder = payload.get("output_folder") or "YouTube"
    custom_output_dir = payload.get("custom_output_dir") or None
    sponsorblock = bool(payload.get("sponsorblock", False))

    video_dir = resolve_video_dir(script_dir, output_folder, custom_output_dir)

    cached_res = try_get_cached_result(script_dir, payload)
    if cached_res is not None:
        reporter.status("Video encontrado en caché")
        return reporter.finish(cached_res)

    video_id = extract_video_id(url)
    title_hint = str(payload.get("title") or "").strip()

    reporter.status("Obteniendo información del video...")
    try:
        info = fetch_video_info(yt_dlp_cmd, url)
    except Exception as exc:
        return reporter.finish({"ok": False, "error": str(exc)})

    video_id = info.get("id") or video_id
    if not video_id:
        return reporter.finish({"ok": False, "error": "No se pudo determinar el ID del video de YouTube."})

    title = title_hint or info.get("title") or video_id

    cached = find_cached_video(video_dir, video_id)
    if cached is not None:
        reporter.status("Video encontrado en caché")
        return reporter.finish({
            "ok": True,
            "cached": True,
            "filename": cached.name,
            "title": title,
            "video_id": video_id,
        })

    safe_title = sanitize_filename(title)
    final_filename = f"{safe_title} [{video_id}].mp4"
    final_path = video_dir / final_filename

    ffmpeg_path = find_ffmpeg(script_dir)
    if not ffmpeg_path:
        reporter.status("Advertencia: ffmpeg no encontrado, intentando descarga directa MP4...")

    tmp_dir = Path(tempfile.mkdtemp(prefix="ytp_"))
    reporter.set_tmp_dir(tmp_dir)
    try:
        temp_template = str(tmp_dir / f"{video_id}.%(ext)s")
        cmd = yt_dlp_cmd + [
            "--no-playlist",
            "--no-warnings",
            "--newline",
            "-f", build_format_selector(quality),
            "--merge-output-format", "mp4",
            "--progress-template",
            "download:PROGRESS:%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s",
            "-o", temp_template,
        ]
        if ffmpeg_path:
            cmd.extend(["--ffmpeg-location", str(Path(ffmpeg_path).parent)])
        if sponsorblock:
            cmd.extend(["--sponsorblock-remove", "sponsor"])
        cmd.append(url)

        reporter.status(f"Descargando: {title}")

        env = os.environ.copy()
        env["PYTHONUTF8"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        creationflags = 0
        if os.name == "nt" and hasattr(subprocess, "CREATE_NO_WINDOW"):
            creationflags = subprocess.CREATE_NO_WINDOW

        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            creationflags=creationflags,
        )

        last_lines = []
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = ANSI_ESCAPE_RE.sub("", raw_line).strip()
            if not line:
                continue
            parsed = parse_progress_line(line)
            if parsed is not None:
                pct_num, raw_prog, detail = parsed
                reporter.progress(pct_num, raw_prog, detail)
                continue
            if any(tag in line for tag in ("[Merger]", "[Fixup", "[SponsorBlock]", "[VideoConvertor]")):
                reporter.status("Procesando y uniendo video/audio...")
            last_lines.append(line)
            if len(last_lines) > 15:
                last_lines.pop(0)

        returncode = proc.wait()
        if returncode != 0:
            err_detail = "\n".join(last_lines[-5:]) if last_lines else "Error desconocido de yt-dlp."
            return reporter.finish({"ok": False, "error": err_detail})

        downloaded_mp4 = tmp_dir / f"{video_id}.mp4"
        if not downloaded_mp4.is_file():
            candidates = sorted(
                [p for p in tmp_dir.iterdir() if p.is_file() and p.stat().st_size > 0],
                key=lambda p: p.stat().st_size,
                reverse=True,
            )
            if not candidates:
                return reporter.finish({"ok": False, "error": "yt-dlp terminó sin generar archivo de video."})
            downloaded_mp4 = candidates[0]
            if downloaded_mp4.suffix.lower() != ".mp4":
                final_filename = f"{safe_title} [{video_id}]{downloaded_mp4.suffix.lower()}"
                final_path = video_dir / final_filename

        reporter.status("Guardando video en biblioteca de Holyrics...")
        if final_path.exists():
            final_path.unlink()
        shutil.move(str(downloaded_mp4), str(final_path))

        return reporter.finish({
            "ok": True,
            "cached": False,
            "filename": final_filename,
            "title": title,
            "video_id": video_id,
        })
    except Exception as exc:
        return reporter.finish({"ok": False, "error": str(exc)})
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def spawn_detached_worker(script_path, job_id, raw_b64):
    creationflags = 0
    if os.name == "nt":
        for flag_name in ("CREATE_NO_WINDOW", "DETACHED_PROCESS", "CREATE_NEW_PROCESS_GROUP"):
            creationflags |= getattr(subprocess, flag_name, 0)

    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"

    subprocess.Popen(
        [sys.executable, str(script_path), "--worker", job_id, raw_b64],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        close_fds=True,
        env=env,
        creationflags=creationflags,
    )


def handle_start_search(script_path, raw_b64, payload):
    query = str(payload.get("query") or "").strip()
    if not query:
        emit_result({"ok": False, "error": "La consulta de búsqueda está vacía."})
        return 1

    job_id = uuid.uuid4().hex
    job_file = get_job_file(job_id)
    write_job_state(job_file, {
        "state": "running",
        "pid": 0,
        "tmp_dir": "",
        "progress": 0,
        "message": f"Buscando en YouTube: {query}",
        "detail": "",
        "result": None,
    })
    spawn_detached_worker(script_path, job_id, raw_b64)
    emit_result({"ok": True, "done": False, "job_id": job_id})
    return 0


def handle_start_download(script_dir, script_path, raw_b64, payload):
    url = str(payload.get("url") or "").strip()
    if not url:
        emit_result({"ok": False, "error": "La URL del video está vacía."})
        return 1

    cached_res = try_get_cached_result(script_dir, payload)
    if cached_res is not None:
        emit_result({"ok": True, "done": True, "result": cached_res})
        return 0

    job_id = uuid.uuid4().hex
    job_file = get_job_file(job_id)
    title_hint = str(payload.get("title") or "").strip()
    write_job_state(job_file, {
        "state": "running",
        "pid": 0,
        "tmp_dir": "",
        "progress": 0,
        "message": "Iniciando descarga sin anuncios...",
        "detail": title_hint or url,
        "result": None,
    })
    spawn_detached_worker(script_path, job_id, raw_b64)
    emit_result({"ok": True, "done": False, "job_id": job_id})
    return 0


def handle_status(payload):
    job_id = payload.get("job_id")
    try:
        job_file = get_job_file(job_id)
    except ValueError as exc:
        emit_result({"ok": False, "error": str(exc)})
        return 1

    data = read_job_state(job_file)
    if data is None:
        emit_result({
            "ok": True,
            "state": "error",
            "result": {"ok": False, "error": "Trabajo no encontrado o ya fue cancelado."},
        })
        return 0

    if data.get("state") in ("done", "error"):
        try:
            job_file.unlink()
        except Exception:
            pass

    out = {"ok": True}
    out.update(data)
    emit_result(out)
    return 0


def handle_cancel(payload):
    job_id = payload.get("job_id")
    try:
        job_file = get_job_file(job_id)
    except ValueError as exc:
        emit_result({"ok": False, "error": str(exc)})
        return 1

    data = read_job_state(job_file) or {}
    pid = data.get("pid")
    tmp_dir = data.get("tmp_dir")

    if pid and int(pid) > 0:
        if os.name == "nt":
            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(int(pid))],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=creationflags,
            )
        else:
            try:
                os.kill(int(pid), 15)
            except Exception:
                pass

    if tmp_dir:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    try:
        if job_file.exists():
            job_file.unlink()
    except Exception:
        pass

    emit_result({"ok": True})
    return 0


def run_worker_mode(script_dir, job_id, raw_b64):
    job_file = get_job_file(job_id)
    existing = read_job_state(job_file) or {}
    reporter = JobFileReporter(job_file, existing.get("message") or "Procesando...")

    try:
        raw_json = base64.b64decode(raw_b64).decode("utf-8")
        payload = json.loads(raw_json)
    except Exception as exc:
        return reporter.finish({"ok": False, "error": f"Payload inválido en worker: {exc}"})

    yt_dlp_cmd = find_yt_dlp(script_dir)
    if not yt_dlp_cmd:
        return reporter.finish({
            "ok": False,
            "error": "yt-dlp no está instalado ni en el PATH ni junto al helper.",
        })

    action = str(payload.get("action") or "").strip().lower()
    if action in ("search", "start_search"):
        return handle_search(yt_dlp_cmd, payload, reporter)
    if action in ("download", "start_download"):
        return handle_download(script_dir, yt_dlp_cmd, payload, reporter)

    return reporter.finish({"ok": False, "error": f"Acción no soportada en worker: {action}"})


def main():
    configure_utf8_stdio()
    script_path = Path(__file__).resolve()
    script_dir = script_path.parent

    if len(sys.argv) >= 4 and sys.argv[1] == "--worker":
        return run_worker_mode(script_dir, sys.argv[2], sys.argv[3])

    if len(sys.argv) < 2 or not sys.argv[1].strip():
        emit_result({"ok": False, "error": "Falta el argumento Base64 de entrada."})
        return 1

    try:
        raw_b64 = sys.argv[1].strip()
        raw_json = base64.b64decode(raw_b64).decode("utf-8")
        payload = json.loads(raw_json)
    except Exception as exc:
        emit_result({"ok": False, "error": f"Payload inválido: {exc}"})
        return 1

    action = str(payload.get("action") or "").strip().lower()
    if action == "status":
        return handle_status(payload)
    if action == "cancel":
        return handle_cancel(payload)

    yt_dlp_cmd = find_yt_dlp(script_dir)
    if not yt_dlp_cmd:
        emit_result({
            "ok": False,
            "error": "yt-dlp no está instalado ni en el PATH ni junto al helper.",
        })
        return 1

    if action == "start_search":
        return handle_start_search(script_path, raw_b64, payload)
    if action == "start_download":
        return handle_start_download(script_dir, script_path, raw_b64, payload)
    if action == "search":
        return handle_search(yt_dlp_cmd, payload, SyncReporter())
    if action == "download":
        return handle_download(script_dir, yt_dlp_cmd, payload, SyncReporter())

    emit_result({"ok": False, "error": f"Acción no soportada: {action}"})
    return 1


if __name__ == "__main__":
    sys.exit(main())
