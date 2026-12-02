const STORAGE_KEY = "chult_hex_progress_v5";
const CAL_KEY = "chult_hex_calibration_v5";
const CAL_ROWS = 20;
const CAL_COLS = 20;

const img = document.getElementById("map-image");
const canvas = document.getElementById("hex-canvas");
const container = document.getElementById("map-container");
const viewport = document.getElementById("viewport");
const ctx = canvas.getContext("2d");
const statsEl = document.getElementById("stats");
const calHint = document.getElementById("cal-hint");
const zoomLabel = document.getElementById("zoom-label");

let config = JSON.parse(localStorage.getItem(CAL_KEY)) || null;
let revealedHexes = new Set(JSON.parse(localStorage.getItem(STORAGE_KEY)) || []);
let showGrid = true;
let hexCenters = [];
let isDragging = false;
let dragAction = null;

const DEFAULT_CONFIG = {
  radiusX: 10.654,
  radiusY: 10.682,
  offsetX: 25.4,
  offsetY: 26.15,
};

// Zoom State
let zoom = 1.0;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 3.5;

// 3-Click Calibration State
let calStep = 0;
let pointCenter = null;
let pointDown = null;
let measuredRadiusY = null;

img.onload = () => {
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;

  // Use saved localStorage calibration if present; otherwise use hardcoded defaults
  if (!config) {
    config = { ...DEFAULT_CONFIG };
  }

  applyZoom();
  syncCalibrationInputs();
  buildHexGrid();
  render();
};

if (img.complete) img.onload();

function applyZoom() {
  if (!img.naturalWidth || !img.naturalHeight) return;
  container.style.width = `${img.naturalWidth * zoom}px`;
  container.style.height = `${img.naturalHeight * zoom}px`;
  zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
}

function setZoom(newZoom) {
  zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, parseFloat(newZoom.toFixed(2))));
  applyZoom();
}

document.getElementById("zoom-in").addEventListener("click", () => setZoom(zoom + 0.25));
document.getElementById("zoom-out").addEventListener("click", () => setZoom(zoom - 0.25));
document.getElementById("zoom-reset").addEventListener("click", () => setZoom(1.0));

viewport.addEventListener(
  "wheel",
  (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setZoom(zoom + delta);
    }
  },
  { passive: false }
);

function syncCalibrationInputs() {
  document.getElementById("cal-radiusX").value = config.radiusX;
  document.getElementById("cal-radiusY").value = config.radiusY;
  document.getElementById("cal-offsetX").value = config.offsetX;
  document.getElementById("cal-offsetY").value = config.offsetY;
}

// Flat-Topped Odd-Q Hex Grid with decoupled X and Y scaling
function buildHexGrid() {
  hexCenters = [];
  const rx = config.radiusX;
  const ry = config.radiusY;
  const horizSpacing = 1.5 * rx;
  const vertSpacing = Math.sqrt(3) * ry;

  const cols = Math.ceil((canvas.width - config.offsetX) / horizSpacing) + 2;
  const rows = Math.ceil((canvas.height - config.offsetY) / vertSpacing) + 2;

  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      const cx = config.offsetX + col * horizSpacing;
      const cy = config.offsetY + row * vertSpacing + (col % 2 === 1 ? vertSpacing / 2 : 0);

      if (cx >= -rx && cx <= canvas.width + rx && cy >= -ry && cy <= canvas.height + ry) {
        hexCenters.push({ id: `${col},${row}`, col, row, cx, cy });
      }
    }
  }
}

function drawHexPath(cx, cy, rx, ry) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i;
    const x = cx + rx * Math.cos(angle);
    const y = cy + ry * Math.sin(angle);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const isCalibrating =
    calStep > 0 || !document.getElementById("calibration-panel").classList.contains("hidden");

  for (const hex of hexCenters) {
    const isRevealed = revealedHexes.has(hex.id);
    drawHexPath(hex.cx, hex.cy, config.radiusX, config.radiusY);

    if (!isRevealed) {
      ctx.fillStyle = isCalibrating ? "rgba(18, 22, 26, 0.45)" : "rgba(18, 22, 26, 0.96)";
      ctx.fill();
    }

    if (showGrid) {
      ctx.strokeStyle = isRevealed ? "rgba(255, 255, 255, 0.25)" : "rgba(212, 175, 55, 0.35)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  if (pointCenter) {
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);

    ctx.strokeStyle = "#ff4d4d";
    ctx.beginPath();
    ctx.moveTo(pointCenter.x, pointCenter.y);
    ctx.lineTo(pointCenter.x, canvas.height);
    ctx.stroke();

    ctx.strokeStyle = "#4da6ff";
    ctx.beginPath();
    ctx.moveTo(pointCenter.x, pointCenter.y);
    ctx.lineTo(canvas.width, pointCenter.y);
    ctx.stroke();

    ctx.setLineDash([]);

    ctx.fillStyle = "#ff4d4d";
    ctx.beginPath();
    ctx.arc(pointCenter.x, pointCenter.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (pointDown) {
    ctx.fillStyle = "#ffa64d";
    ctx.beginPath();
    ctx.arc(pointDown.x, pointDown.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  statsEl.textContent = `Revealed: ${revealedHexes.size} / ${hexCenters.length}`;
}

function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...revealedHexes]));
}

function getHexAtPoint(x, y) {
  let closest = null;
  let minNormDist = 1.0;

  for (const hex of hexCenters) {
    // Normalized elliptical distance handles stretched hexes cleanly
    const nx = (hex.cx - x) / config.radiusX;
    const ny = (hex.cy - y) / config.radiusY;
    const normDist = Math.hypot(nx, ny);
    if (normDist <= minNormDist) {
      minNormDist = normDist;
      closest = hex;
    }
  }
  return closest;
}

function getCanvasCoords(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (canvas.width / rect.width),
    y: (e.clientY - rect.top) * (canvas.height / rect.height),
  };
}

// 3-Click Calibration + Fog Painting
canvas.addEventListener("mousedown", (e) => {
  const coords = getCanvasCoords(e);

  if (calStep === 1) {
    pointCenter = coords;
    pointDown = null;
    measuredRadiusY = null;
    calStep = 2;
    calHint.textContent = `Click 2/3: Follow the red line straight DOWN ${CAL_ROWS} rows (e.g. row 10 -> 30) and click that hex center.`;
    render();
    return;
  }

  if (calStep === 2) {
    const dy = coords.y - pointCenter.y;
    if (dy <= 10) {
      calHint.textContent = `Please click a hex BELOW your first click (${CAL_ROWS} rows down).`;
      return;
    }

    pointDown = coords;
    const vertSpacing = dy / CAL_ROWS;
    measuredRadiusY = vertSpacing / Math.sqrt(3);
    calStep = 3;
    calHint.textContent = `Click 3/3: Follow the blue line ${CAL_COLS} columns RIGHT from your FIRST hex (e.g. col 04 -> 24) and click its center.`;
    render();
    return;
  }

  if (calStep === 3) {
    const dx = coords.x - pointCenter.x;
    if (Math.abs(dx) <= 10) {
      calHint.textContent = `Please click a hex ${CAL_COLS} columns to the RIGHT of your first click.`;
      return;
    }

    const horizSpacing = Math.abs(dx) / CAL_COLS;
    const measuredRadiusX = horizSpacing / 1.5;

    const finalRadiusX = measuredRadiusX;
    const finalRadiusY = measuredRadiusY || measuredRadiusX;

    const finalHoriz = 1.5 * finalRadiusX;
    const finalVert = Math.sqrt(3) * finalRadiusY;

    const approxCol = Math.round(pointCenter.x / finalHoriz);
    const colShift = approxCol % 2 === 1 ? finalVert / 2 : 0;

    const offsetX = ((pointCenter.x % finalHoriz) + finalHoriz) % finalHoriz;
    const offsetY = (((pointCenter.y - colShift) % finalVert) + finalVert) % finalVert;

    config = {
      radiusX: parseFloat(finalRadiusX.toFixed(4)),
      radiusY: parseFloat(finalRadiusY.toFixed(4)),
      offsetX: parseFloat(offsetX.toFixed(2)),
      offsetY: parseFloat(offsetY.toFixed(2)),
    };

    localStorage.setItem(CAL_KEY, JSON.stringify(config));
    syncCalibrationInputs();

    calStep = 0;
    pointCenter = null;
    pointDown = null;
    measuredRadiusY = null;
    calHint.textContent = "Calibrated Radius X, Radius Y, and Offsets! Use Radius Y +/- 0.01 for tiny top-to-bottom tweaks.";
    buildHexGrid();
    render();
    return;
  }

  const hex = getHexAtPoint(coords.x, coords.y);
  if (!hex) return;

  isDragging = true;
  dragAction = revealedHexes.has(hex.id) ? "hide" : "reveal";
  applyHexAction(hex);
});

canvas.addEventListener("mousemove", (e) => {
  if (!isDragging || calStep > 0) return;
  const { x, y } = getCanvasCoords(e);
  const hex = getHexAtPoint(x, y);
  if (hex) applyHexAction(hex);
});

window.addEventListener("mouseup", () => {
  if (isDragging) {
    isDragging = false;
    saveProgress();
  }
});

function applyHexAction(hex) {
  if (dragAction === "reveal" && !revealedHexes.has(hex.id)) {
    revealedHexes.add(hex.id);
    render();
  } else if (dragAction === "hide" && revealedHexes.has(hex.id)) {
    revealedHexes.delete(hex.id);
    render();
  }
}

// Toolbar Buttons
document.getElementById("toggle-grid").addEventListener("click", (e) => {
  showGrid = !showGrid;
  e.target.textContent = `Grid: ${showGrid ? "ON" : "OFF"}`;
  render();
});

document.getElementById("reveal-all").addEventListener("click", () => {
  hexCenters.forEach((h) => revealedHexes.add(h.id));
  saveProgress();
  render();
});

document.getElementById("hide-all").addEventListener("click", () => {
  revealedHexes.clear();
  saveProgress();
  render();
});

document.getElementById("toggle-calibrate").addEventListener("click", () => {
  document.getElementById("calibration-panel").classList.toggle("hidden");
  calStep = 0;
  pointCenter = null;
  pointDown = null;
  measuredRadiusY = null;
  render();
});

document.getElementById("three-point-btn").addEventListener("click", () => {
  calStep = 1;
  pointCenter = null;
  pointDown = null;
  measuredRadiusY = null;
  calHint.textContent = "Click 1/3: Click the center of a printed hex (use its 4-digit XXYY label to count easily!).";
  render();
});

document.getElementById("save-cal").addEventListener("click", () => {
  config.radiusX = parseFloat(document.getElementById("cal-radiusX").value);
  config.radiusY = parseFloat(document.getElementById("cal-radiusY").value);
  config.offsetX = parseFloat(document.getElementById("cal-offsetX").value);
  config.offsetY = parseFloat(document.getElementById("cal-offsetY").value);
  localStorage.setItem(CAL_KEY, JSON.stringify(config));
  buildHexGrid();
  render();
});

// Export / Import JSON
document.getElementById("export-btn").addEventListener("click", () => {
  const payload = JSON.stringify({ config, revealed: [...revealedHexes] }, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "chult-progress.json";
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById("import-input").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (evt) => {
    try {
      const data = JSON.parse(evt.target.result);
      if (data.config) {
        config = data.config;
        localStorage.setItem(CAL_KEY, JSON.stringify(config));
        syncCalibrationInputs();
        buildHexGrid();
      }
      if (Array.isArray(data.revealed)) {
        revealedHexes = new Set(data.revealed);
        saveProgress();
      }
      render();
    } catch {
      alert("Invalid JSON file.");
    }
  };
  reader.readAsText(file);
});