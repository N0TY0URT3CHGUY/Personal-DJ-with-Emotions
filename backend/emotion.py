import base64
import io
import numpy as np
import cv2
from PIL import Image

# Lazy-loaded model pipeline (downloaded on first call, ~300 MB cached after that)
_pipeline = None
_face_cascade = None

MODEL_ID = "trpakov/vit-face-expression"


def _get_pipeline():
    global _pipeline
    if _pipeline is None:
        from transformers import pipeline
        print("[emotion] Loading emotion model (first run downloads weights)...")
        _pipeline = pipeline(
            "image-classification",
            model=MODEL_ID,
            device=-1,  # CPU
            top_k=None,
        )
        print("[emotion] Model ready.")
    return _pipeline


def _get_cascade():
    global _face_cascade
    if _face_cascade is None:
        _face_cascade = cv2.CascadeClassifier(
            cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        )
    return _face_cascade


def analyze_frame(base64_jpeg: str) -> dict:
    """Decode a base64 JPEG, detect the largest face, and return emotion scores."""
    try:
        raw = base64.b64decode(base64_jpeg.split(",", 1)[-1])
        img_pil = Image.open(io.BytesIO(raw)).convert("RGB")
        img_bgr = cv2.cvtColor(np.array(img_pil), cv2.COLOR_RGB2BGR)
        gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)

        # Enhance contrast before detection — helps with uneven lighting
        gray = cv2.equalizeHist(gray)

        cascade = _get_cascade()
        faces = cascade.detectMultiScale(
            gray,
            scaleFactor=1.05,   # finer scale steps
            minNeighbors=3,     # less strict — beards confuse strict detection
            minSize=(30, 30),
        )

        if len(faces) == 0:
            # Fall back to the centre crop of the full frame (good enough for ViT)
            h_full, w_full = img_bgr.shape[:2]
            margin = min(h_full, w_full) // 8
            face_pil = img_pil.crop((margin, margin, w_full - margin, h_full - margin))
            face_detected = False
        else:
            x, y, w, h = max(faces, key=lambda f: f[2] * f[3])
            face_pil = img_pil.crop((x, y, x + w, y + h))
            face_detected = True

        pipe = _get_pipeline()
        results = pipe(face_pil)

        scores = {r["label"]: round(r["score"] * 100, 2) for r in results}
        dominant = max(results, key=lambda r: r["score"])["label"]

        return {"dominant": dominant, "scores": scores, "face_detected": face_detected}

    except Exception as exc:
        print(f"[emotion] Error: {exc}")
        return {"dominant": "neutral", "scores": {"neutral": 100.0}, "face_detected": False}
