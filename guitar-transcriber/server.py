"""FastAPI server for guitar audio transcription."""
import json
import os
import uuid
import io
import re
import threading
from pathlib import Path

from fastapi import FastAPI, File, UploadFile, HTTPException, Request, Form, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from transcribe import transcribe, export_midi
from lyrics import available as lyrics_available

BASE_DIR = Path(__file__).parent
OUTPUT_DIR = Path(os.environ.get("GUITAR_OUTPUT_DIR", BASE_DIR / "outputs"))
OUTPUT_DIR.mkdir(exist_ok=True, parents=True)
UPLOAD_DIR = Path(os.environ.get("GUITAR_UPLOAD_DIR", BASE_DIR / "uploads"))
UPLOAD_DIR.mkdir(exist_ok=True)

app = FastAPI(title="Guitar Transcriber")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://jacky4212.github.io", "null"],
    allow_origin_regex=r"^https?://(?:localhost|127\.0\.0\.1)(?::\d+)?$",
    allow_methods=["GET","POST"],
    allow_headers=["*"],
)

@app.middleware("http")
async def local_only(request, call_next):
    # CORS alone doesn't block an arbitrary origin from submitting a form.
    origin = request.headers.get("origin")
    if origin and origin not in ("null","https://jacky4212.github.io") and not re.fullmatch(
            r"https?://(?:localhost|127\.0\.0\.1)(?::\d+)?", origin):
        return Response(status_code=403)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    if request.headers.get("access-control-request-private-network") == "true":
        response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


# Serialize CPU-heavy models and bound session-only history.
_worker = threading.Semaphore(1)
# In-memory task store (access guarded by Lock for thread safety)
tasks: dict = {}
_tasks_lock = threading.Lock()
# Cancel signal flags per task
_cancel_events: dict[str, threading.Event] = {}

# Allowed audio formats
ALLOWED_EXTS = {'.wav', '.mp3', '.ogg', '.flac', '.m4a', '.webm'}
# Max file size: 50 MB
MAX_FILE_SIZE = 50 * 1024 * 1024


def _read_cache(task_id: str) -> dict | None:
    """Read cached transcription result from disk."""
    cache_path = OUTPUT_DIR / f"{task_id}.json"
    if not cache_path.exists():
        return None
    try:
        with open(cache_path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except (json.JSONDecodeError, OSError):
        return None


def _write_cache(task_id: str, data: dict) -> None:
    """Persist transcription result to disk cache."""
    cache_path = OUTPUT_DIR / f"{task_id}.json"
    try:
        with open(cache_path, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False)
        return True
    except OSError:
        return False


def _update_progress(task_id: str, progress: int, message: str = ''):
    """Thread-safe progress update."""
    with _tasks_lock:
        if task_id in tasks:
            tasks[task_id]['progress'] = progress
            if message:
                tasks[task_id]['message'] = message


def run_transcribe(task_id, audio_path, title, mode, bpm, meter, keep, include_lead=True, include_lyrics=False):
    """Run transcription in background thread with cancel support."""
    cancel_event = _cancel_events.get(task_id)
    if not cancel_event:
        cancel_event = threading.Event()
        _cancel_events[task_id] = cancel_event

    _update_progress(task_id, 3, '等待本机处理…')
    acquired = False
    try:
        while not cancel_event.is_set() and not acquired:
            acquired = _worker.acquire(timeout=.3)
        if cancel_event.is_set():
            _update_progress(task_id, 0, '已取消')
            with _tasks_lock:
                tasks[task_id]['status'] = 'cancelled'
            return

        _update_progress(task_id, 5, '正在分析音频特征…')

        result = transcribe(
            audio_path,
            str(OUTPUT_DIR),
            task_id,
            remove_vocals=mode=="song", bpm=bpm, meter=meter, keep=keep, include_lead=include_lead,
            include_lyrics=include_lyrics,
            progress_callback=lambda p, m: _update_progress(task_id, p, m),
            cancel_event=cancel_event,
        )

        if cancel_event.is_set():
            _update_progress(task_id, 0, '已取消')
            with _tasks_lock:
                tasks[task_id]['status'] = 'cancelled'
            return

        if result.get("status") == "done":
            result.update(title=title, task_id=task_id, progress=100, message="完成")
            if keep and not _write_cache(task_id,result):
                result["warnings"].append("未能保存转录记录，请下载结果。")
        with _tasks_lock:
            tasks[task_id].update(result)
            done = [key for key,task in tasks.items() if task.get("status")!="pending"]
            for key in done[:-20]:
                tasks.pop(key,None)
    except Exception as e:
        if not cancel_event.is_set():
            with _tasks_lock:
                tasks[task_id] = {
                    'status': 'error', 'progress': 0, 'message': str(e),
                }
    finally:
        try:
            os.remove(audio_path)
        except OSError:
            pass
        finally:
            _cancel_events.pop(task_id, None)
            if acquired:
                _worker.release()


@app.post("/api/transcribe")
async def api_transcribe(audio: UploadFile = File(...), mode: str = Form("song"),
                         bpm: int = Form(0), meter: int = Form(4), keep: bool = Form(False),
                         include_lead: bool = Form(True), include_lyrics: bool = Form(False)):
    """Upload audio file for transcription."""
    if mode not in ("song","guitar") or (bpm and not 20 <= bpm <= 300) or meter not in (3,4):
        raise HTTPException(400,"请检查模式、拍号和速度")
    if not audio or not audio.filename:
        raise HTTPException(400, "No file provided")

    ext = Path(audio.filename).suffix.lower()
    if ext not in ALLOWED_EXTS:
        raise HTTPException(400, f"Unsupported format: {ext} (allowed: {', '.join(sorted(ALLOWED_EXTS))})")

    task_id = uuid.uuid4().hex[:12]
    save_path = UPLOAD_DIR / f"{task_id}{ext}"

    # File size check (content-length header or stream size)
    content_length = audio.size
    if content_length and content_length > MAX_FILE_SIZE:
        raise HTTPException(413, f"文件过大 (最大 {MAX_FILE_SIZE // 1024 // 1024}MB)")

    try:
        with open(save_path, "wb") as f:
            written = 0
            while True:
                chunk = audio.file.read(8192)
                if not chunk:
                    break
                written += len(chunk)
                if written > MAX_FILE_SIZE:
                    raise HTTPException(413, f"文件过大 (最大 {MAX_FILE_SIZE // 1024 // 1024}MB)")
                f.write(chunk)
    except Exception as error:
        save_path.unlink(missing_ok=True)
        if isinstance(error,HTTPException):
            raise
        raise HTTPException(500, "本机无法写入临时文件") from error
    finally:
        if audio.file:
            audio.file.close()

    cancel_event = threading.Event()
    _cancel_events[task_id] = cancel_event

    # Derive default title from original filename
    orig_stem = Path(audio.filename).stem
    title = orig_stem[:80]  # limit length

    with _tasks_lock:
        tasks[task_id] = {'task_id': task_id, 'status': 'pending', 'progress': 0, 'message': '', 'title': title}

    thread = threading.Thread(
        target=run_transcribe,
        args=(task_id, str(save_path), title, mode, bpm, meter, keep, include_lead, include_lyrics),
        daemon=True,
    )
    thread.start()

    return {'task_id': task_id, 'status': 'pending'}


@app.get("/api/status/{task_id}")
async def api_status(task_id: str):
    """Get transcription task status."""
    with _tasks_lock:
        task = tasks.get(task_id)
    if task:
        return task
    if not re.fullmatch("[0-9a-f]{12}",task_id):
        raise HTTPException(404,"未找到转录记录")
    # Check disk cache
    cached = _read_cache(task_id)
    if cached:
        return cached
    raise HTTPException(404, f"Task '{task_id}' not found")


@app.get("/api/transcriptions")
async def api_list_transcriptions():
    """List recent cached transcriptions."""
    results = []
    for cache_file in sorted(OUTPUT_DIR.glob("*.json"), key=lambda x: x.stat().st_mtime, reverse=True):
        try:
            with open(cache_file, 'r', encoding='utf-8') as f:
                data = json.load(f)
            mtime = cache_file.stat().st_mtime
            title = data.get('title', '') or ''
            if not title:
                title = cache_file.stem[:12]
            results.append({
                'task_id': cache_file.stem,
                'title': title,
                'note_count': data.get('note_count', 0),
                'duration': data.get('duration', 0),
                'tempo': data.get('tempo', 120),
                'num_bars': data.get('num_bars', 0),
                'timestamp': mtime,
            })
        except (OSError, ValueError, TypeError, AttributeError):
            continue
        if len(results)>=20:
            break
    return results


@app.post("/api/transcriptions/{task_id}/rename")
async def api_rename_transcription(task_id: str, request: Request):
    """Rename a cached transcription."""
    if not re.fullmatch("[0-9a-f]{12}",task_id):
        raise HTTPException(404,"未找到转录记录")
    body = await request.json()
    new_title = body.get('title', '').strip()
    if not new_title or len(new_title) > 100:
        raise HTTPException(400, "Title must be 1-100 characters")

    cache_path = OUTPUT_DIR / f"{task_id}.json"
    if not cache_path.exists():
        raise HTTPException(404, "Transcription not found")
    try:
        with open(cache_path, 'r', encoding='utf-8') as f:
            cached = json.load(f)
        cached['title'] = new_title
        with open(cache_path, 'w', encoding='utf-8') as f:
            json.dump(cached, f, ensure_ascii=False)
    except Exception as e:
        raise HTTPException(500, f"Failed to rename: {e}")

    with _tasks_lock:
        if task_id in tasks:
            tasks[task_id]['title'] = new_title

    return {'status': 'ok', 'title': new_title}


@app.get("/outputs/{task_id}.mid")
async def midi_file(task_id: str):
    if not re.fullmatch("[0-9a-f]{12}",task_id):
        raise HTTPException(404,"文件不存在")
    path = OUTPUT_DIR / f"{task_id}.mid"
    if path.is_file():
        return FileResponse(path, media_type="audio/midi", filename=path.name)
    with _tasks_lock:
        data = tasks.get(task_id)
    if not data or data.get("status")!="done":
        raise HTTPException(404,"本次转录已过期")
    buf = io.BytesIO()
    export_midi(buf, data)
    return Response(content=buf.getvalue(),media_type="audio/midi",
                    headers={"Content-Disposition":f'attachment; filename="{path.name}"'})


@app.post("/api/cancel/{task_id}")
async def api_cancel(task_id: str):
    """Cancel a running transcription task."""
    cancel_event = _cancel_events.get(task_id)
    if not cancel_event:
        with _tasks_lock:
            task = tasks.get(task_id)
        if not task:
            raise HTTPException(404, "Task not found")
        if task.get('status') in ('done', 'error', 'cancelled'):
            return {"status": task['status'], "message": "任务已结束"}
        return {"status": "ok", "message": "取消信号已发送"}

    cancel_event.set()
    with _tasks_lock:
        if task_id in tasks:
            tasks[task_id]['status'] = 'cancelled'
            tasks[task_id]['message'] = '用户取消'
    return {"status": "cancelled"}


@app.get("/api/health")
async def health():
    return {"status": "ok", "lyrics": lyrics_available()}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        app,
        host="127.0.0.1",
        port=8765,
        log_level="info",
        reload=False,
    )
