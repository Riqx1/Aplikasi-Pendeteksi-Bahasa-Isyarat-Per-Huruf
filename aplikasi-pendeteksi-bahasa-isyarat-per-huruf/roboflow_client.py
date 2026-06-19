import base64
import re

import requests


class RoboflowConfigError(RuntimeError):
    pass


class RoboflowClient:
    def __init__(self, settings):
        self.settings = settings

    def detect(self, data_url):
        self._validate_config()
        image_base64 = self._extract_base64(data_url)
        url = (
            f"{self.settings.ROBOFLOW_API_URL.rstrip('/')}/"
            f"{self.settings.ROBOFLOW_MODEL_ENDPOINT}"
        )
        params = {
            "api_key": self.settings.ROBOFLOW_API_KEY,
            "confidence": self.settings.ROBOFLOW_CONFIDENCE,
            "overlap": self.settings.ROBOFLOW_OVERLAP,
        }

        try:
            response = requests.post(
                url,
                params=params,
                data=image_base64,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
                timeout=20,
            )
            response.raise_for_status()
        except requests.HTTPError as exc:
            status_code = exc.response.status_code if exc.response is not None else "unknown"
            response_text = exc.response.text if exc.response is not None else ""
            raise RuntimeError(
                f"Roboflow menolak request dengan status {status_code}. "
                f"Cek ROBOFLOW_MODEL_ID dan ROBOFLOW_MODEL_VERSION. "
                f"Endpoint yang dipakai: {self.settings.ROBOFLOW_API_URL.rstrip('/')}/"
                f"{self.settings.ROBOFLOW_MODEL_ENDPOINT}. "
                f"Respons: {response_text[:180]}"
            ) from exc

        return response.json()

    def _validate_config(self):
        if not self.settings.is_roboflow_configured:
            missing = ", ".join(self.settings.missing_roboflow_values)
            raise RoboflowConfigError(f"Konfigurasi Roboflow belum lengkap: {missing}.")

    @staticmethod
    def _extract_base64(data_url):
        if not isinstance(data_url, str):
            raise ValueError("Format frame kamera tidak valid.")

        match = re.match(r"^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$", data_url)
        image_base64 = match.group(1) if match else data_url

        try:
            base64.b64decode(image_base64, validate=True)
        except Exception as exc:
            raise ValueError("Frame kamera bukan base64 image yang valid.") from exc

        return image_base64
