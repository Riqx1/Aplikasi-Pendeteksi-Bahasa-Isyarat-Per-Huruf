import os
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent


class Settings:
    def __init__(self):
        self.ROBOFLOW_API_KEY = os.getenv("ROBOFLOW_API_KEY", "")
        self.ROBOFLOW_MODEL_ID = os.getenv("ROBOFLOW_MODEL_ID", "")
        self.ROBOFLOW_MODEL_VERSION = os.getenv("ROBOFLOW_MODEL_VERSION", "")

        self.ROBOFLOW_API_URL = os.getenv("ROBOFLOW_API_URL", "https://detect.roboflow.com")
        self.ROBOFLOW_CONFIDENCE = int(os.getenv("ROBOFLOW_CONFIDENCE", "55"))
        self.ROBOFLOW_OVERLAP = int(os.getenv("ROBOFLOW_OVERLAP", "30"))

        self.LOCAL_CONFIDENCE_MIN = float(os.getenv("LOCAL_CONFIDENCE_MIN", "0.70"))
        self.STABLE_DETECTION_COUNT = int(os.getenv("STABLE_DETECTION_COUNT", "2"))
        self.LETTER_COOLDOWN_SECONDS = float(os.getenv("LETTER_COOLDOWN_SECONDS", "1.0"))
        self.SAME_LETTER_COOLDOWN_SECONDS = float(os.getenv("SAME_LETTER_COOLDOWN_SECONDS", "1.0"))
        self.NO_HAND_NEUTRAL_SECONDS = float(os.getenv("NO_HAND_NEUTRAL_SECONDS", "0.35"))
        self.NO_HAND_TIMEOUT_SECONDS = float(os.getenv("NO_HAND_TIMEOUT_SECONDS", "1.4"))
        self.MIN_BOX_AREA_RATIO = float(os.getenv("MIN_BOX_AREA_RATIO", "0.015"))
        self.MAX_BOX_AREA_RATIO = float(os.getenv("MAX_BOX_AREA_RATIO", "0.72"))

        self.WORDS_FILE = Path(os.getenv("WORDS_FILE", BASE_DIR / "words.json"))

        self.FLASK_HOST = os.getenv("FLASK_HOST", "127.0.0.1")
        self.FLASK_PORT = int(os.getenv("FLASK_PORT", "5000"))
        self.FLASK_DEBUG = os.getenv("FLASK_DEBUG", "true").lower() == "true"
        self.ROBOFLOW_MODEL_ENDPOINT = self._build_model_endpoint()

    @property
    def is_roboflow_configured(self):
        return all([self.ROBOFLOW_API_KEY, self.ROBOFLOW_MODEL_ENDPOINT])

    @property
    def missing_roboflow_values(self):
        missing = []
        if not self.ROBOFLOW_API_KEY:
            missing.append("ROBOFLOW_API_KEY")
        if not self.ROBOFLOW_MODEL_ID:
            missing.append("ROBOFLOW_MODEL_ID")
        if "/" not in self.ROBOFLOW_MODEL_ID and not self.ROBOFLOW_MODEL_VERSION:
            missing.append("ROBOFLOW_MODEL_VERSION")
        return missing

    def public_dict(self):
        return {
            "configured": self.is_roboflow_configured,
            "missing": self.missing_roboflow_values,
            "model_endpoint": self.ROBOFLOW_MODEL_ENDPOINT,
            "confidence": self.ROBOFLOW_CONFIDENCE,
            "no_hand_timeout": self.NO_HAND_TIMEOUT_SECONDS,
        }

    def _build_model_endpoint(self):
        model_id = self.ROBOFLOW_MODEL_ID.strip().strip("/")
        version = self.ROBOFLOW_MODEL_VERSION.strip().strip("/")

        if "/" in model_id:
            return model_id

        if not model_id or not version:
            return ""

        return f"{model_id}/{version}"
