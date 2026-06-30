import json
from pathlib import Path
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse

from emotion import analyze_frame
from spotify import get_tracks_for_emotion

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

FRONTEND_DIR = Path(__file__).parent.parent / "frontend"
app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


@app.get("/")
async def serve_landing():
    return FileResponse(str(FRONTEND_DIR / "landing.html"))


@app.get("/app")
async def serve_app():
    return FileResponse(str(FRONTEND_DIR / "index.html"))


# Shared state per WebSocket session is handled inside the WS handler.
# This endpoint lets the frontend force a re-fetch on unlock.
_session_reset: set[int] = set()


@app.post("/reset")
async def reset_emotion():
    """Signal that the next WS frame should force a fresh track fetch."""
    _session_reset.add(0)   # single-session flag
    return JSONResponse({"ok": True})


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await ws.accept()
    current_emotion: str | None = None

    try:
        while True:
            data = await ws.receive_text()

            # Check if frontend requested a reset (user unlocked)
            forced = 0 in _session_reset
            if forced:
                _session_reset.discard(0)
                current_emotion = None   # force re-fetch on next frame

            emotion_result = analyze_frame(data)
            dominant = emotion_result["dominant"]

            response: dict = {
                "emotion": dominant,
                "scores": emotion_result["scores"],
                "face_detected": emotion_result["face_detected"],
                "tracks": [],
                "emotion_changed": False,
            }

            if dominant != current_emotion:
                current_emotion = dominant
                tracks = get_tracks_for_emotion(dominant)
                response["tracks"] = tracks
                response["emotion_changed"] = True

            await ws.send_text(json.dumps(response))

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        print(f"[ws] Unexpected error: {exc}")
        try:
            await ws.close()
        except Exception:
            pass
