(() => {
  "use strict";

  const TOTAL_FRAMES = 80;
  const FRAME_DIR = "frames";
  const FRAME_PREFIX = "ezgif-frame-";
  const FRAME_EXT = ".jpg";
  const PRELOAD_CONCURRENCY = 8;
  const SMOOTHING_SPEED = 14;

  const scrollTrackEl = document.getElementById("scroll-track");
  const stageEl = scrollTrackEl.querySelector(".sticky-stage");
  const canvas = document.getElementById("animation-canvas");
  const ctx = canvas.getContext("2d", { alpha: false });

  // Ordered sequence: ezgif-frame-001.jpg through ezgif-frame-080.jpg
  const frameUrls = Array.from({ length: TOTAL_FRAMES }, (_, index) => {
    const padded = String(index + 1).padStart(3, "0");
    return `${FRAME_DIR}/${FRAME_PREFIX}${padded}${FRAME_EXT}`;
  });

  /** @type {(ImageBitmap | HTMLImageElement | null)[]} */
  const frames = new Array(TOTAL_FRAMES).fill(null);

  const state = {
    targetProgress: 0,
    currentProgress: 0,
    lastDrawnIndex: -1,
    needsRedraw: true,
    lastTimestamp: 0,
    scrollableDistance: 1,
    trackTop: 0,
  };

  async function loadFrame(index) {
    const url = frameUrls[index];
    const img = new Image();
    img.decoding = "async";
    img.src = url;

    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error(`Failed to load ${url}`));
    });

    if (typeof img.decode === "function") {
      try {
        await img.decode();
      } catch {
        // Proceed if decoded via onload fallback
      }
    }

    if (typeof createImageBitmap === "function") {
      try {
        frames[index] = await createImageBitmap(img);
        return;
      } catch {
        // Fallback to HTMLImageElement
      }
    }

    frames[index] = img;
  }

  async function preloadFrames() {
    try {
      await loadFrame(0);
      state.needsRedraw = true;
      renderFrame(0);
    } catch (err) {
      console.error(err);
    }

    let cursor = 1;
    const worker = async () => {
      while (cursor < TOTAL_FRAMES) {
        const index = cursor++;
        try {
          await loadFrame(index);
        } catch (err) {
          console.error(err);
        }
      }
    };

    const workers = Array.from(
      { length: Math.min(PRELOAD_CONCURRENCY, TOTAL_FRAMES - 1) },
      () => worker()
    );
    await Promise.all(workers);

    state.needsRedraw = true;
  }

  function updateMetrics() {
    const rect = stageEl.getBoundingClientRect();
    if (rect.width && rect.height) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        state.needsRedraw = true;
      }
    }

    state.trackTop = scrollTrackEl.offsetTop;
    state.scrollableDistance = Math.max(1, scrollTrackEl.offsetHeight - window.innerHeight);
  }

  function findNearestLoadedFrame(target) {
    for (let offset = 1; offset < TOTAL_FRAMES; offset++) {
      if (target - offset >= 0 && frames[target - offset]) {
        return frames[target - offset];
      }
      if (target + offset < TOTAL_FRAMES && frames[target + offset]) {
        return frames[target + offset];
      }
    }
    return null;
  }

  function renderFrame(index) {
    const clampedIndex = Math.max(0, Math.min(TOTAL_FRAMES - 1, index));
    const frame = frames[clampedIndex] || findNearestLoadedFrame(clampedIndex);
    if (!frame || !canvas.width || !canvas.height) return;

    const frameW = frame.width || frame.naturalWidth;
    const frameH = frame.height || frame.naturalHeight;
    if (!frameW || !frameH) return;

    const scale = Math.min(canvas.width / frameW, canvas.height / frameH);
    const drawW = frameW * scale;
    const drawH = frameH * scale;
    const drawX = (canvas.width - drawW) * 0.5;
    const drawY = (canvas.height - drawH) * 0.5;

    // Only fill edges if viewport aspect ratio differs from 16:9
    if (Math.abs(drawW - canvas.width) > 1 || Math.abs(drawH - canvas.height) > 1) {
      ctx.fillStyle = "#eab9c2";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(frame, drawX, drawY, drawW, drawH);

    state.lastDrawnIndex = clampedIndex;
    state.needsRedraw = false;
  }

  function syncTargetFromScroll() {
    const scrolled = Math.max(0, window.scrollY - state.trackTop);
    state.targetProgress = Math.max(0, Math.min(1, scrolled / state.scrollableDistance));
  }

  function tick(timestamp) {
    if (!state.lastTimestamp) state.lastTimestamp = timestamp;
    const dt = Math.min(0.05, Math.max(0.001, (timestamp - state.lastTimestamp) / 1000));
    state.lastTimestamp = timestamp;

    const alpha = 1 - Math.exp(-SMOOTHING_SPEED * dt);
    const diff = state.targetProgress - state.currentProgress;

    if (Math.abs(diff) < 0.00025) {
      state.currentProgress = state.targetProgress;
    } else {
      state.currentProgress += diff * alpha;
    }

    const targetIndex = Math.round(state.currentProgress * (TOTAL_FRAMES - 1));
    if (targetIndex !== state.lastDrawnIndex || state.needsRedraw) {
      renderFrame(targetIndex);
    }

    requestAnimationFrame(tick);
  }

  window.addEventListener("scroll", syncTargetFromScroll, { passive: true });
  window.addEventListener("resize", () => {
    updateMetrics();
    syncTargetFromScroll();
  });

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      updateMetrics();
      syncTargetFromScroll();
    });
    ro.observe(stageEl);
  }

  updateMetrics();
  syncTargetFromScroll();
  requestAnimationFrame(tick);
  preloadFrames();
})();
