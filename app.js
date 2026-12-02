const STORAGE_KEY = "chult_hex_progress_v3";
const CAL_KEY = "chult_hex_calibration_v3";
const CALIBRATION_ROWS = 30; // Long vertical span prevents drift across the map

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

// Zoom State
let zoom = 1.0;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 3.5;

// 2-Point Calibration State
let calMode = 0; // 0 = off, 1 = waiting for top hex, 2 = waiting for bottom hex
let pointA = null;

img.onload = () => {
  // Keep internal canvas resolution fixed to the raw image pixels
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;

  if (!config) {
    config = {
      radius: parseFloat((canvas.width * 0.0138).toFixed(2)),
      offsetX: parseFloat((canvas.width * 0.033).toFixed(2)),
      offsetY: parseFloat((canvas.height * 0.025).toFixed(2)),
    };
  }

  applyZoom();
  syncCalibrationInputs();
  buildHexGrid();
  render();
};

if (img.complete) img.onload();

// Zoom Handling (scales container display size while preserving exact pixel coordinates)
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

// Ctrl + Mouse Wheel (or Trackpad Pinch) to Zoom
viewport.addEventListener("wheel", (e) => {
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    setZoom(zoom + delta);
  }
}, { passive: false });

function syncCalibrationInputs() {
  document.getElementById("cal-radius").value = config.radius;
  document.getElementById("cal-offsetX").value = config.offsetX;
  document.getElementById("cal-offsetY").value = config.offsetY;
}

// Flat-Topped Odd-Q Hex Grid
function buildHexGrid() {
  hexCenters = [];
  const r = config.radius;
  const horizSpacing = 1.5 * r;
  const vertSpacing = Math.sqrt(3) * r;

  const cols = Math.ceil((canvas.width - config.offsetX) / horizSpacing) + 2;
  const rows = Math.ceil((canvas.height - config.offsetY) / vertSpacing) + 2;

  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      const cx = config.offsetX + col * horizSpacing;
      const cy = config.offsetY + row * vertSpacing + (col % 2 === 1 ? vertSpacing / 2 : 0);

      if (cx >= -r && cx <= canvas.width + r && cy >= -r && cy <= canvas.height + r) {
        hexCenters.push({ id: `${col},${row}`, col, row, cx, cy });
      }
    }
  }
}

function drawHexPath(cx, cy, r) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (const hex of hexCenters) {
    const isRevealed = revealedHexes.has(hex.id);
    drawHexPath(hex.cx, hex.cy, config.radius);

    if (!isRevealed) {
      const isCalibrating =
        calMode > 0 || !document.getElementById("calibration-panel").classList.contains("hidden");
      ctx.fillStyle = isCalibrating ? "rgba(18, 22, 26, 0.45)" : "rgba(18, 22, 26, 0.96)";
      ctx.fill();
    }

    if (showGrid) {
      ctx.strokeStyle = isRevealed ? "rgba(255, 255, 255, 0.25)" : "rgba(212, 175, 55, 0.35)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Visual guide for Step 1 click
  if (pointA) {
    ctx.strokeStyle = "#ff4d4d";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pointA.x, pointA.y);
    ctx.lineTo(pointA.x, canvas.height);
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "#ff4d4d";
    ctx.beginPath();
    ctx.arc(pointA.x, pointA.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  statsEl.textContent = `Revealed: ${revealedHexes.size} / ${hexCenters.length}`;
}

function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...revealedHexes]));
}

function getHexAtPoint(x, y) {
  let closest = null;
  let minDist = config.radius;
  for (const hex of hexCenters) {
    const dist = Math.hypot(hex.cx - x, hex.cy - y);
    if (dist <= minDist) {
      minDist = dist;
      closest = hex;
    }
  }
  return closest;
}

// Automatically accounts for zoom level via getBoundingClientRect()
function getCanvasCoords(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (canvas.width / rect.width),
    y: (e.clientY - rect.top) * (canvas.height / rect.height),
  };
}

// Vertical 2-Point Calibration + Fog Painting
canvas.addEventListener("mousedown", (e) => {
  const coords = getCanvasCoords(e);

  if (calMode === 1) {
    pointA = coords;
    calMode = 2;
    calHint.textContent = `Step 2: Follow the red vertical line straight DOWN and click the hex ${CALIBRATION_ROWS} rows below.`;
    render();
    return;
  }

  if (calMode === 2) {
    const dy = coords.y - pointA.y;
    if (dy <= 20) {
      calHint.textContent = "Please click a hex BELOW your first click.";
      return;
    }

    const vertSpacing = dy / CALIBRATION_ROWS; // 30 rows straight down
    const newRadius = vertSpacing / Math.sqrt(3);
    const horizSpacing = 1.5 * newRadius;

    // Average X between top and bottom clicks for extra horizontal centering accuracy
    const avgX = (pointA.x + coords.x) / 2;
    const approxCol = Math.round(avgX / horizSpacing);
    const colShift = approxCol % 2 === 1 ? vertSpacing / 2 : 0;

    const offsetX = ((avgX % horizSpacing) + horizSpacing) % horizSpacing;
    const offsetY = (((pointA.y - colShift) % vertSpacing) + vertSpacing) % vertSpacing;

    config = {
      radius: parseFloat(newRadius.toFixed(3)),
      offsetX: parseFloat(offsetX.toFixed(2)),
      offsetY: parseFloat(offsetY.toFixed(2)),
    };

    localStorage.setItem(CAL_KEY, JSON.stringify(config));
    syncCalibrationInputs();
    calMode = 0;
    pointA = null;
    calHint.textContent = "Aligned across 30 rows! Close Calibrate Grid when ready.";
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
  if (!isDragging || calMode > 0) return;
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
  calMode = 0;
  pointA = null;
  render();
});

document.getElementById("two-point-btn").addEventListener("click", () => {
  calMode = 1;
  pointA = null;
  calHint.textContent = "Step 1: Zoom in (+), then click the exact center of a hex near the TOP of the map.";
  render();
});

document.getElementById("save-cal").addEventListener("click", () => {
  config.radius = parseFloat(document.getElementById("cal-radius").value);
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