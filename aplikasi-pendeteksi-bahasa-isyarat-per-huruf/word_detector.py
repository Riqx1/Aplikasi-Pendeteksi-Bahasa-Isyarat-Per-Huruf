import json
import re
import time


class WordDetector:
    def __init__(self, words_file, settings):
        self.settings = settings
        self.words = self._load_words(words_file)
        self.reset()

    def reset(self):
        self.letter_buffer = []
        self.last_detection_at = None
        self.last_added_at = 0
        self.last_added_letter = None
        self.candidate_letter = None
        self.candidate_count = 0
        self.no_prediction_started_at = None
        self.neutral_seen_after_add = True
        self.no_hand_already_checked = False
        self.last_word = None
        self.last_message = "Arahkan tangan ke kamera."
        self.last_status = "idle"

    def process(self, predictions, source_width=None, source_height=None):
        now = time.monotonic()
        normalized_predictions = self._normalize_predictions(predictions, source_width, source_height)
        best_prediction = self._best_prediction(normalized_predictions)

        if best_prediction:
            self.last_detection_at = now
            self.no_prediction_started_at = None
            self.no_hand_already_checked = False
            was_added = self._observe_letter(best_prediction["letter"], now)
            self.last_status = "detecting"
            if was_added:
                self.last_message = f"Huruf masuk: {best_prediction['letter']}"
            else:
                stable_target = self.settings.STABLE_DETECTION_COUNT
                stable_count = min(self.candidate_count, stable_target)
                self.last_message = (
                    f"Menstabilkan huruf: {best_prediction['letter']} "
                    f"({stable_count}/{stable_target})"
                )
        else:
            self._mark_no_prediction(now)
            self._handle_no_hand(now)

        return {
            "predictions": normalized_predictions,
            "buffer": self.letter_buffer,
            "buffer_text": self.buffer_text,
            "word": self.last_word,
            "message": self.last_message,
            "status": self.last_status,
        }

    def snapshot(self):
        return {
            "buffer": self.letter_buffer,
            "buffer_text": self.buffer_text,
            "word": self.last_word,
            "message": self.last_message,
            "status": self.last_status,
        }

    @property
    def buffer_text(self):
        return "".join(self.letter_buffer)

    def _try_add_letter(self, letter, now):
        cooldown = self.settings.LETTER_COOLDOWN_SECONDS
        if letter == self.last_added_letter:
            cooldown = self.settings.SAME_LETTER_COOLDOWN_SECONDS
            if not self.neutral_seen_after_add:
                return False

        if now - self.last_added_at < cooldown:
            return False

        self.letter_buffer.append(letter)
        self.last_added_at = now
        self.last_added_letter = letter
        self.neutral_seen_after_add = False
        self.last_word = None
        return True

    def _observe_letter(self, letter, now):
        if letter == self.candidate_letter:
            self.candidate_count += 1
        else:
            self.candidate_letter = letter
            self.candidate_count = 1

        if self.candidate_count < self.settings.STABLE_DETECTION_COUNT:
            return False

        return self._try_add_letter(letter, now)

    def _mark_no_prediction(self, now):
        if self.no_prediction_started_at is None:
            self.no_prediction_started_at = now

        elapsed = now - self.no_prediction_started_at
        if elapsed >= self.settings.NO_HAND_NEUTRAL_SECONDS:
            self.neutral_seen_after_add = True
            self.candidate_letter = None
            self.candidate_count = 0

    def _handle_no_hand(self, now):
        if not self.letter_buffer:
            self.last_status = "waiting"
            self.last_message = "Belum ada huruf di penampungan."
            return

        if self.last_detection_at is None:
            return

        elapsed = now - self.last_detection_at
        if elapsed < self.settings.NO_HAND_TIMEOUT_SECONDS:
            self.last_status = "pause"
            self.last_message = "Menunggu jeda tanpa tangan..."
            return

        if self.no_hand_already_checked:
            return

        self.no_hand_already_checked = True
        self._evaluate_buffer()

    def _evaluate_buffer(self):
        key = self._normalize_word_key(self.buffer_text)
        word = self.words.get(key)

        if word:
            self.last_word = word
            self.last_message = f"Kata terdeteksi: {word}"
            self.last_status = "word_found"
        else:
            self.last_word = None
            self.last_message = "Tidak ada kata dalam database"
            self.last_status = "word_not_found"

        self.letter_buffer = []
        self.last_added_letter = None
        self.candidate_letter = None
        self.candidate_count = 0
        self.neutral_seen_after_add = True

    def _normalize_predictions(self, predictions, source_width=None, source_height=None):
        normalized = []
        for item in predictions or []:
            letter = self._normalize_letter(item.get("class") or item.get("label") or "")
            confidence = float(item.get("confidence") or 0)
            width = item.get("width")
            height = item.get("height")

            if not letter or confidence < self.settings.LOCAL_CONFIDENCE_MIN:
                continue

            if self._is_bad_box_size(width, height, source_width, source_height):
                continue

            normalized.append(
                {
                    "letter": letter,
                    "confidence": confidence,
                    "x": item.get("x"),
                    "y": item.get("y"),
                    "width": width,
                    "height": height,
                }
            )
        return normalized

    @staticmethod
    def _best_prediction(predictions):
        if not predictions:
            return None
        return max(predictions, key=lambda item: item["confidence"])

    @staticmethod
    def _normalize_letter(label):
        cleaned = str(label).strip().upper()
        cleaned = cleaned.replace("LETTER_", "").replace("HURUF_", "")
        cleaned = re.sub(r"[^A-Z]", "", cleaned)
        return cleaned if len(cleaned) == 1 else ""

    @staticmethod
    def _normalize_word_key(word):
        return re.sub(r"[^A-Z]", "", str(word).upper())

    def _is_bad_box_size(self, width, height, source_width, source_height):
        if not all([width, height, source_width, source_height]):
            return False

        area_ratio = (float(width) * float(height)) / (float(source_width) * float(source_height))
        return area_ratio < self.settings.MIN_BOX_AREA_RATIO or area_ratio > self.settings.MAX_BOX_AREA_RATIO

    def _load_words(self, words_file):
        with open(words_file, "r", encoding="utf-8") as file:
            raw_words = json.load(file)

        return {self._normalize_word_key(key): value for key, value in raw_words.items()}
