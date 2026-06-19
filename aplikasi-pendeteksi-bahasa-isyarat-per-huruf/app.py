from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request


load_dotenv()

from config import Settings
from roboflow_client import RoboflowClient, RoboflowConfigError
from word_detector import WordDetector


app = Flask(__name__)
settings = Settings()
roboflow_client = RoboflowClient(settings)
word_detector = WordDetector(settings.WORDS_FILE, settings)


@app.get("/")
def index():
    return render_template("index.html", settings=settings.public_dict())


@app.get("/api/status")
def status():
    return jsonify(
        {
            "configured": settings.is_roboflow_configured,
            "missing": settings.missing_roboflow_values,
            "state": word_detector.snapshot(),
        }
    )


@app.post("/api/detect")
def detect():
    payload = request.get_json(silent=True) or {}
    image_data = payload.get("image")
    source_width = payload.get("source_width")
    source_height = payload.get("source_height")

    if not image_data:
        return jsonify({"error": "Frame kamera tidak ditemukan."}), 400

    try:
        roboflow_result = roboflow_client.detect(image_data)
        detector_result = word_detector.process(
            roboflow_result.get("predictions", []),
            source_width=source_width,
            source_height=source_height,
        )
    except RoboflowConfigError as exc:
        return jsonify({"error": str(exc), "state": word_detector.snapshot()}), 400
    except Exception as exc:
        return jsonify({"error": f"Gagal memproses deteksi: {exc}", "state": word_detector.snapshot()}), 500

    return jsonify(
        {
            "predictions": detector_result["predictions"],
            "buffer": detector_result["buffer"],
            "buffer_text": detector_result["buffer_text"],
            "word": detector_result["word"],
            "message": detector_result["message"],
            "status": detector_result["status"],
            "configured": settings.is_roboflow_configured,
        }
    )


@app.post("/api/detect-batch")
def detect_batch():
    payload = request.get_json(silent=True) or {}
    images = payload.get("images", [])

    if not images:
        return jsonify({"error": "Tidak ada gambar untuk diproses."}), 400
    if len(images) > 10:
        return jsonify({"error": "Maksimal 10 gambar."}), 400

    results = []
    for item in images:
        image_data = item.get("image")
        source_width = item.get("source_width")
        source_height = item.get("source_height")

        if not image_data:
            results.append({"error": "Gambar tidak ditemukan."})
            continue

        try:
            roboflow_result = roboflow_client.detect(image_data)
            predictions = roboflow_result.get("predictions", [])
            results.append({"predictions": predictions})
        except Exception as exc:
            results.append({"error": str(exc)})

    return jsonify({"results": results})


ADJUSTABLE_SETTINGS = {
    "STABLE_DETECTION_COUNT": {"min": 1, "max": 10, "label": "Kestabilan Huruf", "description": "Berapa kali huruf yang sama harus terdeteksi sebelum diterima"},
    "LETTER_COOLDOWN_SECONDS": {"min": 0.1, "max": 5.0, "step": 0.1, "label": "Jeda Huruf (detik)", "description": "Waktu tunggu sebelum huruf berbeda bisa ditambahkan"},
    "SAME_LETTER_COOLDOWN_SECONDS": {"min": 0.1, "max": 5.0, "step": 0.1, "label": "Jeda Huruf Sama (detik)", "description": "Waktu tunggu sebelum huruf yang sama bisa dideteksi lagi"},
    "NO_HAND_NEUTRAL_SECONDS": {"min": 0.1, "max": 3.0, "step": 0.05, "label": "Reset Sementara (detik)", "description": "Jika tangan tidak terlihat, kandidat huruf akan direset dalam waktu ini"},
    "NO_HAND_TIMEOUT_SECONDS": {"min": 0.5, "max": 10.0, "step": 0.1, "label": "Hapus Semua Huruf (detik)", "description": "Jika tangan tidak terlihat selama ini, semua huruf akan dihapus"},
}


@app.get("/api/settings")
def get_settings():
    values = {key: getattr(settings, key) for key in ADJUSTABLE_SETTINGS}
    return jsonify({"settings": values, "meta": ADJUSTABLE_SETTINGS})


@app.post("/api/settings")
def update_settings():
    payload = request.get_json(silent=True) or {}
    for key, value in payload.items():
        if key not in ADJUSTABLE_SETTINGS:
            continue
        meta = ADJUSTABLE_SETTINGS[key]
        cls = int if key == "STABLE_DETECTION_COUNT" else float
        clamped = max(meta["min"], min(meta["max"], cls(value)))
        setattr(settings, key, clamped)
    values = {key: getattr(settings, key) for key in ADJUSTABLE_SETTINGS}
    return jsonify({"settings": values})


@app.post("/api/reset")
def reset():
    word_detector.reset()
    return jsonify({"state": word_detector.snapshot()})


if __name__ == "__main__":
    app.run(host=settings.FLASK_HOST, port=settings.FLASK_PORT, debug=settings.FLASK_DEBUG)
