const camera = document.querySelector("#camera");
const captureCanvas = document.querySelector("#captureCanvas");
const overlayCanvas = document.querySelector("#overlayCanvas");
const startButton = document.querySelector("#startButton");
const stopButton = document.querySelector("#stopButton");
const resetButton = document.querySelector("#resetButton");
const connectionStatus = document.querySelector("#connectionStatus");
const bufferText = document.querySelector("#bufferText");
const wordText = document.querySelector("#wordText");
const messageText = document.querySelector("#messageText");
const predictionList = document.querySelector("#predictionList");
const delaySlider = document.querySelector("#delaySlider");
const delayValue = document.querySelector("#delayValue");

const JPEG_QUALITY = 0.72;
const FOCUS_SIZE_RATIO = 0.76;
let mediaStream = null;
let detectionTimer = null;
let requestInFlight = false;
let currentFocusRegion = null;
let detectDelay = 0.38;

const MESSAGES = {
    idle: "Arahkan tangan ke kamera untuk mulai mendeteksi.",
    detecting: "Mendeteksi bahasa isyarat...",
    no_hand: "Tidak ada tangan terdeteksi. Gerakkan tangan di depan kamera.",
    error: "Terjadi kesalahan. Coba mulai ulang kamera.",
    buffer_reset: "Semua huruf dihapus. Silakan mulai lagi.",
    camera_off: "Kamera tidak aktif. Klik 'Mulai Kamera' untuk memulai.",
};

startButton.addEventListener("click", startCamera);
stopButton.addEventListener("click", stopCamera);
resetButton.addEventListener("click", resetDetector);

delaySlider.addEventListener("input", () => {
    detectDelay = parseFloat(delaySlider.value);
    delayValue.textContent = detectDelay.toFixed(2) + " detik";
    if (detectionTimer) {
        clearInterval(detectionTimer);
        detectionTimer = setInterval(sendFrameForDetection, detectDelay * 1000);
    }
});

async function startCamera() {
    try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
            video: { width: 640, height: 480, facingMode: "user" },
            audio: false,
        });

        camera.srcObject = mediaStream;
        await camera.play();
        drawFocusGuide();
        detectionTimer = setInterval(sendFrameForDetection, detectDelay * 1000);

        startButton.disabled = true;
        stopButton.disabled = false;
        capturePhotoBtn.disabled = uploadedImages.length >= MAX_IMAGES;
        setConnectionStatus("Kamera aktif", "ok");
        messageText.textContent = MESSAGES.detecting;
    } catch (error) {
        setConnectionStatus("Kamera gagal", "warning");
        messageText.textContent = "Tidak bisa mengakses kamera. Periksa izin kamera di browser Anda.";
    }
}

function stopCamera() {
    if (detectionTimer) {
        clearInterval(detectionTimer);
        detectionTimer = null;
    }

    if (mediaStream) {
        mediaStream.getTracks().forEach((track) => track.stop());
        mediaStream = null;
    }

    camera.srcObject = null;
    clearOverlay();
    startButton.disabled = false;
    stopButton.disabled = true;
    capturePhotoBtn.disabled = true;
    setConnectionStatus("Kamera mati", "");
    messageText.textContent = MESSAGES.camera_off;
}

async function resetDetector() {
    const response = await fetch("/api/reset", { method: "POST" });
    const data = await response.json();
    renderState(data.state);
}

async function sendFrameForDetection() {
    if (!mediaStream || requestInFlight || camera.readyState < 2) return;

    requestInFlight = true;
    try {
        const frame = captureFrame();
        const response = await fetch("/api/detect", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(frame),
        });
        const data = await response.json();

        if (!response.ok) throw new Error(data.error || "Deteksi gagal.");

        renderDetection(data);
        setConnectionStatus("Mendeteksi", "ok");
    } catch (error) {
        setConnectionStatus("Gagal", "warning");
        messageText.textContent = "Gagal mendeteksi. Periksa koneksi internet Anda.";
    } finally {
        requestInFlight = false;
    }
}

function captureFrame() {
    const context = captureCanvas.getContext("2d");
    const focus = getFocusRegion();
    currentFocusRegion = focus.normalized;

    context.drawImage(
        camera,
        focus.source.x,
        focus.source.y,
        focus.source.width,
        focus.source.height,
        0,
        0,
        captureCanvas.width,
        captureCanvas.height
    );

    return {
        image: captureCanvas.toDataURL("image/jpeg", JPEG_QUALITY),
        source_width: captureCanvas.width,
        source_height: captureCanvas.height,
    };
}

function renderDetection(data) {
    bufferText.textContent = data.buffer_text || "-";
    wordText.textContent = data.word || "-";
    messageText.textContent = data.message || "-";
    renderPredictions(data.predictions || []);
    drawPredictions(data.predictions || []);
}

function renderState(state) {
    bufferText.textContent = state.buffer_text || "-";
    wordText.textContent = state.word || "-";
    messageText.textContent = state.message || "-";
    renderPredictions([]);
    clearOverlay();
}

function renderPredictions(predictions) {
    predictionList.innerHTML = "";

    if (!predictions.length) {
        const emptyItem = document.createElement("li");
        emptyItem.textContent = "Belum ada deteksi.";
        predictionList.appendChild(emptyItem);
        return;
    }

    predictions.slice(0, 5).forEach((prediction) => {
        const item = document.createElement("li");
        const confidence = Math.round(prediction.confidence * 100);
        item.innerHTML = "<strong>" + prediction.letter + "</strong><span>" + confidence + "%</span>";
        predictionList.appendChild(item);
    });
}

function setConnectionStatus(text, mode) {
    connectionStatus.textContent = text;
    connectionStatus.className = "badge " + (mode || "");
}

function drawPredictions(predictions) {
    const context = overlayCanvas.getContext("2d");
    const focus = currentFocusRegion || getFocusRegion().normalized;

    clearOverlay();
    drawFocusGuide();

    predictions.forEach((prediction) => {
        if (prediction.x == null || prediction.y == null || prediction.width == null || prediction.height == null) return;

        const leftInCrop = prediction.x - prediction.width / 2;
        const topInCrop = prediction.y - prediction.height / 2;
        const left = (focus.x + (leftInCrop / captureCanvas.width) * focus.width) * overlayCanvas.width;
        const top = (focus.y + (topInCrop / captureCanvas.height) * focus.height) * overlayCanvas.height;
        const width = (prediction.width / captureCanvas.width) * focus.width * overlayCanvas.width;
        const height = (prediction.height / captureCanvas.height) * focus.height * overlayCanvas.height;
        const confidence = Math.round(prediction.confidence * 100);

        context.lineWidth = 4;
        context.strokeStyle = "#14b8a6";
        context.fillStyle = "rgba(20, 184, 166, 0.18)";
        context.strokeRect(left, top, width, height);
        context.fillRect(left, top, width, height);

        const label = prediction.letter + " " + confidence + "%";
        context.font = "bold 22px Arial";
        const labelWidth = context.measureText(label).width + 18;
        const labelTop = Math.max(top - 34, 0);

        context.fillStyle = "#0f766e";
        context.fillRect(left, labelTop, labelWidth, 30);
        context.fillStyle = "#ffffff";
        context.fillText(label, left + 9, labelTop + 22);
    });
}

function clearOverlay() {
    const context = overlayCanvas.getContext("2d");
    context.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
}

function drawFocusGuide() {
    const context = overlayCanvas.getContext("2d");
    const focus = currentFocusRegion || getFocusRegion().normalized;
    const left = focus.x * overlayCanvas.width;
    const top = focus.y * overlayCanvas.height;
    const width = focus.width * overlayCanvas.width;
    const height = focus.height * overlayCanvas.height;

    context.save();
    context.fillStyle = "rgba(17, 24, 39, 0.36)";
    context.fillRect(0, 0, overlayCanvas.width, top);
    context.fillRect(0, top + height, overlayCanvas.width, overlayCanvas.height - top - height);
    context.fillRect(0, top, left, height);
    context.fillRect(left + width, top, overlayCanvas.width - left - width, height);

    context.lineWidth = 4;
    context.strokeStyle = "#ffffff";
    context.strokeRect(left, top, width, height);
    context.lineWidth = 2;
    context.strokeStyle = "#14b8a6";
    context.strokeRect(left + 5, top + 5, width - 10, height - 10);
    context.restore();
}

function getFocusRegion() {
    const sourceWidth = camera.videoWidth || 640;
    const sourceHeight = camera.videoHeight || 480;
    const size = Math.min(sourceWidth, sourceHeight) * FOCUS_SIZE_RATIO;
    const source = {
        x: (sourceWidth - size) / 2,
        y: (sourceHeight - size) / 2,
        width: size,
        height: size,
    };

    return {
        source,
        normalized: {
            x: source.x / sourceWidth,
            y: source.y / sourceHeight,
            width: source.width / sourceWidth,
            height: source.height / sourceHeight,
        },
    };
}

const fileInput = document.querySelector("#fileInput");
const capturePhotoBtn = document.querySelector("#capturePhotoBtn");
const imageGrid = document.querySelector("#imageGrid");
const imageCount = document.querySelector("#imageCount");
const processBatchBtn = document.querySelector("#processBatchBtn");
const clearImagesBtn = document.querySelector("#clearImagesBtn");
const batchResults = document.querySelector("#batchResults");

const MAX_IMAGES = 10;
let uploadedImages = [];

fileInput.addEventListener("change", (e) => {
    const files = Array.from(e.target.files);
    const remaining = MAX_IMAGES - uploadedImages.length;
    const toAdd = files.slice(0, remaining);

    toAdd.forEach((file) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
            uploadedImages.push({ src: ev.target.result, name: file.name });
            renderImageGrid();
        };
        reader.readAsDataURL(file);
    });

    if (files.length > remaining) {
        showToast(`Maksimal ${MAX_IMAGES} gambar. ${files.length - remaining} dilewati.`, "error");
    }
    fileInput.value = "";
});

capturePhotoBtn.addEventListener("click", () => {
    if (!mediaStream || !camera || camera.readyState < 2) {
        showToast("Kamera belum aktif.", "error");
        return;
    }
    if (uploadedImages.length >= MAX_IMAGES) {
        showToast(`Maksimal ${MAX_IMAGES} gambar.`, "error");
        return;
    }

    try {
        const context = captureCanvas.getContext("2d");
        const focus = getFocusRegion();

        context.drawImage(
            camera,
            focus.source.x,
            focus.source.y,
            focus.source.width,
            focus.source.height,
            0,
            0,
            captureCanvas.width,
            captureCanvas.height
        );

        const dataUrl = captureCanvas.toDataURL("image/jpeg", 0.92);
        uploadedImages.push({ src: dataUrl, name: "Webcam_" + (uploadedImages.length + 1) });
        renderImageGrid();
        showToast("Foto berhasil diambil.", "success");
    } catch (error) {
        showToast("Gagal mengambil foto: " + error.message, "error");
    }
});

processBatchBtn.addEventListener("click", processBatch);

clearImagesBtn.addEventListener("click", () => {
    uploadedImages = [];
    renderImageGrid();
    batchResults.innerHTML = "";
});

function renderImageGrid() {
    imageGrid.innerHTML = "";
    imageCount.textContent = `${uploadedImages.length} / ${MAX_IMAGES}`;

    uploadedImages.forEach((img, index) => {
        const div = document.createElement("div");
        div.className = "image-grid-item";

        const thumb = document.createElement("img");
        thumb.src = img.src;
        thumb.alt = img.name;

        const removeBtn = document.createElement("button");
        removeBtn.className = "btn btn-danger btn-sm image-remove";
        removeBtn.textContent = "×";
        removeBtn.addEventListener("click", () => {
            uploadedImages.splice(index, 1);
            renderImageGrid();
        });

        div.appendChild(thumb);
        div.appendChild(removeBtn);
        imageGrid.appendChild(div);
    });

    capturePhotoBtn.disabled = !mediaStream || uploadedImages.length >= MAX_IMAGES;
    processBatchBtn.disabled = uploadedImages.length === 0;
    clearImagesBtn.disabled = uploadedImages.length === 0;
}

async function processBatch() {
    if (uploadedImages.length === 0) return;

    processBatchBtn.disabled = true;
    processBatchBtn.textContent = "Memproses...";
    batchResults.innerHTML = "";

    try {
        const items = uploadedImages.map((img) => ({
            image: img.src,
            source_width: captureCanvas.width,
            source_height: captureCanvas.height,
        }));

        const response = await fetch("/api/detect-batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ images: items }),
        });

        const data = await response.json();

        if (!response.ok) throw new Error(data.error || "Batch gagal.");

        renderBatchResults(data.results);
        showToast(`${data.results.length} gambar berhasil diproses.`, "success");
    } catch (error) {
        showToast("Gagal memproses batch: " + error.message, "error");
    } finally {
        processBatchBtn.disabled = false;
        processBatchBtn.textContent = "Deteksi Semua";
    }
}

function renderBatchResults(results) {
    batchResults.innerHTML = "";

    results.forEach((result, index) => {
        const card = document.createElement("div");
        card.className = "batch-result-card";

        const header = document.createElement("div");
        header.className = "batch-result-header";
        header.textContent = `Gambar ${index + 1}: ${uploadedImages[index]?.name || ""}`;

        const body = document.createElement("div");
        body.className = "batch-result-body";

        if (result.error) {
            body.innerHTML = `<span class="text-danger">Error: ${result.error}</span>`;
        } else if (!result.predictions || result.predictions.length === 0) {
            body.innerHTML = '<span class="text-dim">Tidak ada deteksi.</span>';
        } else {
            const list = document.createElement("ul");
            list.className = "batch-prediction-list";
            result.predictions.slice(0, 5).forEach((pred) => {
                const li = document.createElement("li");
                const conf = Math.round(pred.confidence * 100);
                li.innerHTML = `<strong>${pred.letter || pred.class || pred.label}</strong><span>${conf}%</span>`;
                list.appendChild(li);
            });
            body.appendChild(list);
        }

        card.appendChild(header);
        card.appendChild(body);
        batchResults.appendChild(card);
    });
}

const settingsGrid = document.querySelector("#settingsGrid");
let settingsMeta = {};
let settingsValues = {};

async function loadSettings() {
    try {
        const response = await fetch("/api/settings");
        const data = await response.json();
        settingsMeta = data.meta;
        settingsValues = data.settings;
        renderSettings();
    } catch (error) {
        settingsGrid.innerHTML = "<p class='text-dim'>Gagal memuat pengaturan.</p>";
    }
}

function renderSettings() {
    settingsGrid.innerHTML = "";
    for (const [key, meta] of Object.entries(settingsMeta)) {
        const value = settingsValues[key];
        const isInt = key === "STABLE_DETECTION_COUNT";
        const step = meta.step || (isInt ? 1 : 0.1);

        const div = document.createElement("div");
        div.className = "setting-item";

        const label = document.createElement("label");
        label.className = "setting-label";
        label.textContent = meta.label;

        const valueSpan = document.createElement("span");
        valueSpan.className = "setting-value";
        valueSpan.id = "sv_" + key;
        valueSpan.textContent = isInt ? value : value.toFixed(2);

        const desc = document.createElement("p");
        desc.className = "setting-desc";
        desc.textContent = meta.description || "";

        const input = document.createElement("input");
        input.type = "range";
        input.className = "setting-slider";
        input.min = meta.min;
        input.max = meta.max;
        input.step = step;
        input.value = value;
        input.dataset.key = key;

        input.addEventListener("input", () => {
            const newVal = parseFloat(input.value);
            valueSpan.textContent = isInt ? newVal : newVal.toFixed(2);
        });

        input.addEventListener("change", () => {
            updateSetting(key, parseFloat(input.value));
        });

        label.appendChild(valueSpan);
        div.appendChild(label);
        div.appendChild(desc);
        div.appendChild(input);
        settingsGrid.appendChild(div);
    }
}

async function updateSetting(key, value) {
    const payload = {};
    payload[key] = value;
    try {
        await fetch("/api/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        });
    } catch (error) {
        showToast("Gagal menyimpan: " + key, "error");
    }
}

loadSettings();

function showToast(message, type) {
    const container = document.getElementById("toastContainer");
    const toast = document.createElement("div");
    toast.className = "toast " + (type || "");
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = "0";
        toast.style.transition = "opacity 0.3s";
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}
