// 小红书转盘Bot笔记制作工具 — 主应用控制器

import { PRESETS, RATIOS, THEMES, clonePreset } from './presets.js';
import { renderCard, getWinningSlice, getSlicesWithAngles, createVideoCompositor } from './renderer.js';
import { encodeGIF } from './gif.js';
import { generateCopyVariants } from './copywriter.js';

const STORAGE_KEY_CURRENT = 'xhs_wheelbot_current_v1';
const STORAGE_KEY_DRAFTS = 'xhs_wheelbot_drafts_v1';

// 精选小红书审美扇区色板（24色：马卡龙 / 奶油 / 莫兰迪 / 多巴胺 / 极简）
const SLICE_PALETTE = [
  '#FFFFFF', '#F7F7F8', '#FFF5E4', '#FFEED9', '#FFE0D6', '#FFC2B4',
  '#FFD1DC', '#FFB7C5', '#FF6B9D', '#FFE45E', '#FFF3B0', '#E2F8D9',
  '#D9F8EE', '#B8EFE0', '#CFF4FA', '#BFE3FF', '#6BE5FF', '#DCE4FF',
  '#E6D9FF', '#C4B5FD', '#F5D0FE', '#F2E5C7', '#FFA351', '#7BF1A8'
];

// 状态初始化
let state = loadInitialState();
let activeTab = 'content';
let activeCopyStyle = 'interactive';
let isPlayOnlyMode = false;

// 动画状态
let rotation = 0;
let isSpinning = false;
let isPaused = false;
let pauseStartedAt = 0;
let totalPausedMs = 0;
let pointerTilt = 0;
let highlightIndex = -1;
let lastResult = null;
let confetti = [];
let animFrameId = null;
let lastSliceIndex = -1;
let exporting = false;
let loadedBgImage = null;
let loadedBgSrc = '';

// 加载并缓存转盘自定义背景图（供预览及 PNG/GIF/WebM 导出共用）
function loadBgImage(src, notify = false) {
  if (!src) {
    loadedBgImage = null;
    loadedBgSrc = '';
    updateBgPreviewUI();
    drawFrame();
    return;
  }
  if (src === loadedBgSrc && loadedBgImage) {
    updateBgPreviewUI();
    drawFrame();
    return;
  }
  const img = new Image();
  if (!src.startsWith('data:')) {
    img.crossOrigin = 'anonymous';
  }
  img.onload = () => {
    loadedBgImage = img;
    loadedBgSrc = src;
    updateBgPreviewUI();
    drawFrame();
    if (notify) showToast('已替换转盘背景图 ✨');
  };
  img.onerror = () => {
    // 若跨域加载失败，尝试去掉 crossOrigin 仅做预览
    if (img.crossOrigin) {
      const fallback = new Image();
      fallback.onload = () => {
        loadedBgImage = fallback;
        loadedBgSrc = src;
        updateBgPreviewUI();
        drawFrame();
        if (notify) showToast('背景图已加载（注意：该外链未开放跨域，导出请改用本地上传）');
      };
      fallback.onerror = () => {
        loadedBgImage = null;
        loadedBgSrc = '';
        updateBgPreviewUI();
        if (notify) showToast('背景图加载失败，请检查链接或上传本地图片');
      };
      fallback.src = src;
    } else if (notify) {
      showToast('背景图加载失败，请检查链接或上传本地图片');
    }
  };
  img.src = src;
}

function updateBgPreviewUI() {
  const wrap = $('#bgPreviewWrap');
  const imgEl = $('#bgPreviewImg');
  const statusEl = $('#bgStatus');
  const urlInput = $('#inputBgUrl');
  const hasBg = !!state.bgImage;

  if (wrap && imgEl) {
    if (hasBg) {
      imgEl.src = state.bgImage;
      wrap.classList.add('show');
    } else {
      imgEl.removeAttribute('src');
      wrap.classList.remove('show');
    }
  }
  if (statusEl) {
    statusEl.textContent = hasBg
      ? (state.bgImage.startsWith('data:') ? '已使用本地图片' : '已使用图片链接')
      : '未设置背景图';
  }
  if (urlInput && document.activeElement !== urlInput) {
    urlInput.value = hasBg && !state.bgImage.startsWith('data:') ? state.bgImage : '';
  }

  const bgOp = state.bgOpacity !== undefined ? Number(state.bgOpacity) : 1;
  const cardOp = state.cardOpacity !== undefined ? Number(state.cardOpacity) : 0.72;
  if ($('#inputBgOpacity')) $('#inputBgOpacity').value = bgOp;
  if ($('#inputCardOpacity')) $('#inputCardOpacity').value = cardOp;
  if ($('#bgOpacityVal')) $('#bgOpacityVal').textContent = `${Math.round(bgOp * 100)}%`;
  if ($('#cardOpacityVal')) $('#cardOpacityVal').textContent = `${Math.round(cardOp * 100)}%`;
}

// DOM 引用
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const canvas = $('#wheelCanvas');
const ctx = canvas.getContext('2d');

function loadInitialState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_CURRENT);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.items)) {
        if (!parsed.hubText || parsed.hubText === 'SPIN') {
          parsed.hubText = '暂停';
        }
        if (parsed.theme === 'pureWhite') {
          parsed.theme = 'peach';
        }
        if (parsed.subtitle === '长按暂停或截图，抽到什么就去吃！') {
          parsed.subtitle = '暂停或截图，抽到什么就去吃！';
        }
        if (parsed.footer === '评论区晒出你的截图结果 ✨') {
          parsed.footer = '';
        }
        return { ...clonePreset(PRESETS[0]), ...parsed };
      }
    }
  } catch {
    // 忽略本地存储异常
  }
  return clonePreset(PRESETS[0]);
}

function saveCurrentState() {
  try {
    localStorage.setItem(STORAGE_KEY_CURRENT, JSON.stringify(state));
  } catch {
    // 忽略配额错误
  }
}

function showToast(msg) {
  const toast = $('#toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => toast.classList.remove('show'), 2400);
}

function syncCanvasSize() {
  const ratio = RATIOS[state.ratio] || RATIOS['3:4'];
  // 预览画布使用 1080 基准分辨率保证文字超清
  if (canvas.width !== ratio.width || canvas.height !== ratio.height) {
    canvas.width = ratio.width;
    canvas.height = ratio.height;
  }
}

function drawFrame(extra = {}) {
  syncCanvasSize();
  renderCard(ctx, state, {
    rotation,
    pointerTilt,
    highlightIndex,
    confetti,
    bgImage: loadedBgImage,
    resultBanner: extra.resultBanner || null
  });
}

// 彩带粒子
function spawnConfetti() {
  const ratio = RATIOS[state.ratio] || RATIOS['3:4'];
  const colors = ['#FF5A79', '#FFD166', '#06D6A0', '#4ECDC4', '#A78BFA', '#FF9F1C'];
  confetti = [];
  for (let i = 0; i < 90; i++) {
    confetti.push({
      x: ratio.width / 2 + (Math.random() - 0.5) * 140,
      y: ratio.height / 2 + (Math.random() - 0.5) * 80,
      vx: (Math.random() - 0.5) * 18,
      vy: -Math.random() * 20 - 8,
      w: Math.random() * 14 + 8,
      h: Math.random() * 8 + 6,
      angle: Math.random() * Math.PI * 2,
      vAngle: (Math.random() - 0.5) * 0.35,
      color: colors[i % colors.length],
      alpha: 1
    });
  }
}

function tickConfetti() {
  if (confetti.length === 0) return false;
  let alive = false;
  for (const p of confetti) {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.65;
    p.vx *= 0.99;
    p.angle += p.vAngle;
    p.alpha -= 0.012;
    if (p.alpha > 0.02) alive = true;
  }
  if (!alive) confetti = [];
  return alive;
}

// 真实物理减速旋转 + 指针碰撞微抖
function spinWheel() {
  if (isSpinning) return;
  if (!state.items || state.items.length < 2) {
    showToast('请至少添加 2 个转盘选项～');
    return;
  }
  isSpinning = true;
  isPaused = false;
  pauseStartedAt = 0;
  totalPausedMs = 0;
  highlightIndex = -1;
  lastResult = null;
  hideResultModal();

  // 加权随机选择目标扇区（与渲染器权重严格一致）
  const slices = getSlicesWithAngles(state.items);
  const totalWeight = slices.reduce((sum, s) => sum + s.weight, 0);
  let r = Math.random() * totalWeight;
  let chosen = slices[0];
  for (const s of slices) {
    r -= s.weight;
    if (r <= 0) {
      chosen = s;
      break;
    }
  }

  // 计算目标旋转角：让 chosen 扇区内部随机位置停在正上方 (-PI/2)
  const innerOffset = (Math.random() * 0.72 + 0.14) * chosen.arc;
  const targetLocalAngle = chosen.startAngle + innerOffset;
  const desiredMod = ((-Math.PI / 2 - targetLocalAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  const currentMod = ((rotation % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  let delta = desiredMod - currentMod;
  if (delta <= 0) delta += Math.PI * 2;

  const spinDurationSec = Math.max(1, Math.min(15, Number(state.spinDuration) || 4));
  const spinSpeedTps = Math.max(0.5, Math.min(6, Number(state.spinSpeed) || 2));
  const extraTurns = Math.max(1, Math.round(spinDurationSec * spinSpeedTps));
  const startRotation = rotation;
  const targetRotation = startRotation + extraTurns * Math.PI * 2 + delta;
  const duration = spinDurationSec * 1000;
  const startTime = performance.now();

  const spinBtn = $('#btnSpin');
  const pauseBtn = $('#btnPause');
  if (spinBtn) {
    spinBtn.disabled = true;
    spinBtn.textContent = '旋转中…';
  }
  if (pauseBtn) {
    pauseBtn.disabled = false;
    pauseBtn.textContent = '⏸️ 暂停';
  }

  const easeOutQuint = (t) => 1 - Math.pow(1 - t, 5);

  function frame(now) {
    if (isPaused) {
      animFrameId = requestAnimationFrame(frame);
      return;
    }

    const elapsed = now - startTime - totalPausedMs;
    const progress = Math.min(1, elapsed / duration);
    const eased = easeOutQuint(progress);
    rotation = startRotation + (targetRotation - startRotation) * eased;

    // 指针保持固定不动
    pointerTilt = 0;

    drawFrame();

    if (progress < 1) {
      animFrameId = requestAnimationFrame(frame);
    } else {
      isSpinning = false;
      isPaused = false;
      pointerTilt = 0;
      const win = getWinningSlice(state.items, rotation);
      highlightIndex = win.index;
      lastResult = win.item;
      spawnConfetti();
      runConfettiLoop();
      if (spinBtn) {
        spinBtn.disabled = false;
        spinBtn.textContent = '🎡 再转一次';
      }
      if (pauseBtn) {
        pauseBtn.disabled = true;
        pauseBtn.textContent = '⏸️ 暂停';
      }
      showToast(`🎉 抽中：${win.item.emoji ? win.item.emoji + ' ' : ''}${win.item.label}`);
      renderCopyPanel();
    }
  }

  animFrameId = requestAnimationFrame(frame);
}

function togglePause() {
  if (!isSpinning) return;
  const pauseBtn = $('#btnPause');
  const spinBtn = $('#btnSpin');
  if (!isPaused) {
    isPaused = true;
    pauseStartedAt = performance.now();
    if (pauseBtn) pauseBtn.textContent = '▶️ 继续';
    if (spinBtn) spinBtn.textContent = '已暂停';
  } else {
    isPaused = false;
    totalPausedMs += performance.now() - pauseStartedAt;
    pauseStartedAt = 0;
    if (pauseBtn) pauseBtn.textContent = '⏸️ 暂停';
    if (spinBtn) spinBtn.textContent = '旋转中…';
  }
}

function runConfettiLoop() {
  const step = () => {
    const alive = tickConfetti();
    drawFrame();
    if (alive) {
      requestAnimationFrame(step);
    }
  };
  requestAnimationFrame(step);
}

function showResultModal(item) {
  const box = $('#resultBanner');
  if (!box) return;
  const emoji = $('#resultEmoji');
  const text = $('#resultText');
  if (emoji) emoji.textContent = item.emoji || '🎉';
  if (text) text.textContent = item.label || '';
  box.classList.add('show');
}

function hideResultModal() {
  const box = $('#resultBanner');
  if (box) box.classList.remove('show');
}

// 导出功能：1) 高清 PNG 封面 / 结果图
function exportPNG(withResultBanner = false) {
  const ratio = RATIOS[state.ratio] || RATIOS['3:4'];
  const off = document.createElement('canvas');
  off.width = ratio.width;
  off.height = ratio.height;
  const octx = off.getContext('2d');
  renderCard(octx, state, {
    rotation,
    pointerTilt: 0,
    highlightIndex: withResultBanner ? highlightIndex : -1,
    bgImage: loadedBgImage,
    resultBanner: withResultBanner && lastResult ? lastResult : null
  });
  const url = off.toDataURL('image/png');
  const suffix = withResultBanner ? 'result' : 'cover';
  triggerDownload(url, `xhs-wheelbot-${suffix}-${Date.now()}.png`);
  showToast(withResultBanner ? '已导出结果卡片 PNG ✨' : '已导出 1080P 高清封面 PNG ✨');
}

// 导出功能：2) 旋转 GIF 动图（纯前端零依赖）
async function exportGIF() {
  if (exporting) return;
  exporting = true;
  const btn = $('#btnExportGif');
  const origText = btn ? btn.textContent : '';
  const ratio = RATIOS[state.ratio] || RATIOS['3:4'];
  // GIF 导出采用 540px 宽保证体积小、上传小红书快且清晰
  const gifW = 540;
  const gifH = Math.round((ratio.height / ratio.width) * gifW);

  const off = document.createElement('canvas');
  off.width = gifW;
  off.height = gifH;
  const octx = off.getContext('2d');

  const frameCount = 24; // 完整顺畅旋转一圈，循环无缝衔接
  const frames = [];
  const speedTps = Math.max(0.5, Math.min(6, Number(state.spinSpeed) || 2));
  // 速度越快，每帧停留越短（最小 20ms，最大 120ms），适合粉丝截图
  const delayCs = Math.max(2, Math.min(12, Math.round(10 / speedTps)));

  try {
    if (btn) {
      btn.disabled = true;
      btn.textContent = '渲染帧 0%…';
    }
    for (let i = 0; i < frameCount; i++) {
      const angle = (i / frameCount) * Math.PI * 2;
      renderCard(octx, state, {
        width: gifW,
        height: gifH,
        rotation: angle,
        pointerTilt: 0,
        bgImage: loadedBgImage
      });
      const imageData = octx.getImageData(0, 0, gifW, gifH);
      frames.push({ imageData, delayCs });
      if (btn) btn.textContent = `渲染帧 ${Math.round(((i + 1) / frameCount) * 50)}%…`;
      await new Promise((r) => setTimeout(r, 0));
    }

    const blob = await encodeGIF(frames, gifW, gifH, (p) => {
      if (btn) btn.textContent = `编码 GIF ${Math.round(50 + p * 50)}%…`;
    });

    const url = URL.createObjectURL(blob);
    triggerDownload(url, `xhs-wheelbot-${Date.now()}.gif`);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast(`GIF 动图已导出（${(blob.size / 1024).toFixed(0)} KB）🎉`);
  } catch (err) {
    console.error(err);
    showToast('GIF 导出失败，请尝试导出 WebM 视频');
  } finally {
    exporting = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }
}

// 导出功能：3) 高清动态视频 MP4（预烘焙图层 + 多编码器防0字节自动回退）
async function exportMp4() {
  if (exporting) return;
  if (!canvas.captureStream || typeof MediaRecorder === 'undefined') {
    showToast('当前浏览器不支持视频录制，请使用新版 Chrome/Edge/Safari 或导出 GIF');
    return;
  }

  exporting = true;
  const btn = $('#btnExportMp4');
  const origText = btn ? btn.textContent : '';
  const ratio = RATIOS[state.ratio] || RATIOS['3:4'];
  const qKey = state.videoQuality;
  const rawFps = Number(state.videoFps);
  let fps = [30, 45, 60].includes(rawFps) ? rawFps : 30;
  if (qKey === '4k') fps = 30;
  else if (qKey === '3k' && fps > 45) fps = 45;
  const qualityMap = {
    '1080p': { label: '1080P', width: 1080, bitrate: Math.round(14000000 * (fps / 30)) },
    '2k': { label: '2K', width: 1440, bitrate: Math.round(20000000 * (fps / 30)) },
    '3k': { label: '3K', width: 1800, bitrate: Math.round(28000000 * (fps / 30)) },
    '4k': { label: '4K', width: 2160, bitrate: 36000000 }
  };
  const q = qualityMap[state.videoQuality] || qualityMap['2k'];
  const durationSec = Math.max(5, Math.min(15, Number(state.spinDuration) || 5));
  const speedTps = Math.max(0.5, Math.min(6, Number(state.spinSpeed) || 2));

  const off = document.createElement('canvas');
  const targetW = q.width;
  const targetH = Math.round((ratio.height / ratio.width) * targetW);
  off.width = targetW % 2 === 0 ? targetW : targetW - 1;
  off.height = targetH % 2 === 0 ? targetH : targetH - 1;
  const octx = off.getContext('2d', { alpha: false });
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';

  // 按兼容性和清晰度排序：60fps 优先 High Profile Level 5.2（唯一支持 4K 9:16 @ 60fps 的 H.264 级别）
  const allCandidates = [
    { mime: 'video/mp4;codecs=avc1.640034', ext: 'mp4', type: 'video/mp4' },
    { mime: 'video/mp4;codecs=avc1.640033', ext: 'mp4', type: 'video/mp4' },
    { mime: 'video/mp4;codecs=avc1.64002a', ext: 'mp4', type: 'video/mp4' },
    { mime: 'video/mp4;codecs=avc1', ext: 'mp4', type: 'video/mp4' },
    { mime: 'video/mp4', ext: 'mp4', type: 'video/mp4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm', type: 'video/webm' },
    { mime: 'video/webm;codecs=vp8', ext: 'webm', type: 'video/webm' },
    { mime: 'video/webm', ext: 'webm', type: 'video/webm' },
    { mime: '', ext: 'webm', type: 'video/webm' }
  ].filter((c) => !c.mime || MediaRecorder.isTypeSupported(c.mime));

  try {
    if (btn) {
      btn.disabled = true;
      btn.textContent = '准备中…';
    }

    const drawFrameFast = createVideoCompositor(state, off.width, off.height, loadedBgImage);
    const totalMs = durationSec * 1000;
    const totalAngle = durationSec * speedTps * Math.PI * 2;

    // 检测画布是否因外链背景图跨域而被污染（会被浏览器禁止导出视频）
    drawFrameFast(octx, 0);
    try {
      octx.getImageData(0, 0, 1, 1);
    } catch {
      showToast('外链背景图未开放跨域权限，请改用「上传本地图片」后再导出视频');
      return;
    }

    const recordOnce = async (candidate, useManualPush, labelPrefix = '') => {
      let stream;
      let manualTrack = null;
      try {
        drawFrameFast(octx, 0);
        stream = useManualPush ? off.captureStream(0) : off.captureStream(fps);
        const vTrack = stream.getVideoTracks && stream.getVideoTracks()[0];
        if (useManualPush && vTrack && typeof vTrack.requestFrame === 'function') {
          manualTrack = vTrack;
        } else if (vTrack && typeof vTrack.applyConstraints === 'function') {
          vTrack.applyConstraints({ frameRate: { ideal: fps, max: fps } }).catch(() => {});
        }
      } catch (e) {
        console.warn('captureStream failed:', e);
        return null;
      }

      const recOpts = { videoBitsPerSecond: q.bitrate };
      if (candidate.mime) recOpts.mimeType = candidate.mime;

      let recorder;
      try {
        recorder = new MediaRecorder(stream, recOpts);
      } catch (e) {
        console.warn('MediaRecorder init failed:', candidate.mime, e);
        stream.getTracks().forEach((tr) => tr.stop());
        return null;
      }

      const chunks = [];
      let hadError = false;
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.onerror = (e) => {
        console.warn('MediaRecorder error:', candidate.mime, e);
        hadError = true;
      };

      const done = new Promise((resolve) => {
        recorder.onstop = () => resolve();
      });

      try {
        recorder.start(500);
        if (manualTrack) manualTrack.requestFrame();
      } catch (e) {
        console.warn('MediaRecorder start failed:', candidate.mime, e);
        stream.getTracks().forEach((tr) => tr.stop());
        return null;
      }

      const startTime = performance.now();
      const frameStepMs = 1000 / fps;
      const totalTargetFrames = Math.round(durationSec * fps);
      let frameCount = 0;
      let nextFrameAt = startTime + frameStepMs;
      let lastUiUpdate = 0;

      // 优先使用 captureStream(0) + requestFrame() 精确逐帧推送，确保 60fps 真正写满每一帧
      await new Promise((resolve) => {
        const channel = new MessageChannel();
        const pump = () => {
          if (hadError || recorder.state !== 'recording') {
            channel.port1.close();
            channel.port2.close();
            resolve();
            return;
          }
          const now = performance.now();
          if (now >= nextFrameAt) {
            frameCount++;
            const t = Math.min(1, frameCount / totalTargetFrames);
            drawFrameFast(octx, t * totalAngle);
            if (manualTrack) manualTrack.requestFrame();
            nextFrameAt = startTime + (frameCount + 1) * frameStepMs;

            if (now - lastUiUpdate > 160 || t >= 1) {
              lastUiUpdate = now;
              if (btn) btn.textContent = `${labelPrefix}录制中 ${Math.round(t * 100)}%…`;
            }

            if (frameCount >= totalTargetFrames) {
              channel.port1.close();
              channel.port2.close();
              resolve();
              return;
            }
          }
          const remain = nextFrameAt - performance.now();
          if (remain > 4) {
            setTimeout(() => channel.port2.postMessage(null), Math.floor(remain - 2));
          } else {
            channel.port2.postMessage(null);
          }
        };
        channel.port1.onmessage = pump;
        channel.port2.postMessage(null);
      });

      const actualElapsedSec = Math.max(0.1, (performance.now() - startTime) / 1000);
      const actualFps = Math.min(fps, Math.round(frameCount / actualElapsedSec));

      if (recorder.state === 'recording') {
        try {
          recorder.stop();
        } catch (e) {
          console.warn('MediaRecorder stop failed:', e);
        }
      }
      await done;
      stream.getTracks().forEach((tr) => tr.stop());

      if (hadError || chunks.length === 0) return null;
      const blob = new Blob(chunks, { type: candidate.type });
      if (blob.size < 1024) return null;
      return { blob, ext: candidate.ext, actualFps };
    };

    // 先用精确逐帧推送（保证真实 60fps），若不支持或无输出再自动回退自动流模式
    let result = null;
    for (let i = 0; i < allCandidates.length; i++) {
      const prefix = i === 0 ? '' : '兼容重试 ';
      result = await recordOnce(allCandidates[i], true, prefix);
      if (result) break;
      result = await recordOnce(allCandidates[i], false, '兼容重试 ');
      if (result) break;
    }

    if (!result) {
      showToast('导出失败（编码器未输出有效数据），请切换 1080P/2K 或先使用 GIF 导出');
      return;
    }

    const url = URL.createObjectURL(result.blob);
    triggerDownload(url, `xhs-wheelbot-${Date.now()}.${result.ext}`);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    if (result.ext === 'mp4') {
      showToast(`${q.label} MP4 已导出（${off.width}×${off.height} · 约${result.actualFps}fps · ${(result.blob.size / 1024 / 1024).toFixed(2)} MB）🎬`);
    } else {
      showToast(`MP4 编码器不可用，已自动导出 ${q.label} WebM（约${result.actualFps}fps · ${(result.blob.size / 1024 / 1024).toFixed(2)} MB）`);
    }
  } catch (err) {
    console.error(err);
    showToast(`视频导出失败：${err?.name || err?.message || '未知错误'}`);
  } finally {
    exporting = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }
}

function triggerDownload(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// 渲染预设模板列表
function renderPresets() {
  const box = $('#presetList');
  if (!box) return;
  box.innerHTML = PRESETS.map(
    (p) => `<button type="button" class="chip-btn" data-preset="${p.id}">${p.name}</button>`
  ).join('');
  box.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = PRESETS.find((x) => x.id === btn.dataset.preset);
      if (!p) return;
      state = clonePreset(p);
      rotation = 0;
      highlightIndex = -1;
      lastResult = null;
      hideResultModal();
      syncAllUI();
      saveCurrentState();
      showToast(`已套用「${p.name}」模板`);
    });
  });
}

// 渲染主题配色卡片
function renderThemes() {
  const box = $('#themeList');
  if (!box) return;
  box.innerHTML = Object.values(THEMES)
    .map((t) => {
      const active = state.theme === t.id ? 'active' : '';
      const swatches = t.sliceColors.slice(0, 4).map((c) => `<span style="background:${c}"></span>`).join('');
      return `
        <button type="button" class="theme-card ${active}" data-theme="${t.id}">
          <div class="theme-swatches">${swatches}</div>
          <div class="theme-name">${t.name}</div>
        </button>
      `;
    })
    .join('');

  box.querySelectorAll('[data-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.theme = btn.dataset.theme;
      renderThemes();
      syncRimColorInputs();
      drawFrame();
      saveCurrentState();
    });
  });
}

// 渲染画幅比例按钮
function renderRatios() {
  const box = $('#ratioList');
  if (!box) return;
  box.innerHTML = Object.entries(RATIOS)
    .map(([key, r]) => {
      const active = state.ratio === key ? 'active' : '';
      return `
        <button type="button" class="ratio-btn ${active}" data-ratio="${key}">
          <strong>${r.label}</strong>
          <span>${r.desc}</span>
        </button>
      `;
    })
    .join('');

  box.querySelectorAll('[data-ratio]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.ratio = btn.dataset.ratio;
      renderRatios();
      drawFrame();
      saveCurrentState();
    });
  });
}

// 渲染选项编辑器
function renderItemsList() {
  const box = $('#itemsList');
  if (!box) return;
  box.innerHTML = state.items
    .map(
      (it, idx) => `
      <div class="item-row" data-idx="${idx}">
        <input type="text" class="item-emoji" value="${escapeHtml(it.emoji || '')}" placeholder="😀" maxlength="4" aria-label="Emoji" />
        <input type="text" class="item-label" value="${escapeHtml(it.label || '')}" placeholder="选项内容" aria-label="选项名称" />
        <input type="number" class="item-weight" value="${it.weight || 1}" min="0.5" max="20" step="0.5" title="权重（越大扇区越宽）" aria-label="权重" />
        <button type="button" class="icon-btn btn-del" title="删除选项">✕</button>
      </div>
    `
    )
    .join('');

  box.querySelectorAll('.item-row').forEach((row) => {
    const idx = Number(row.dataset.idx);
    row.querySelector('.item-emoji').addEventListener('input', (e) => {
      state.items[idx].emoji = e.target.value;
      drawFrame();
      renderCopyPanel();
      saveCurrentState();
    });
    row.querySelector('.item-label').addEventListener('input', (e) => {
      state.items[idx].label = e.target.value;
      drawFrame();
      renderCopyPanel();
      saveCurrentState();
    });
    row.querySelector('.item-weight').addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      state.items[idx].weight = Number.isFinite(val) && val > 0 ? val : 1;
      drawFrame();
      saveCurrentState();
    });
    row.querySelector('.btn-del').addEventListener('click', () => {
      if (state.items.length <= 2) {
        showToast('转盘至少保留 2 个选项哦～');
        return;
      }
      state.items.splice(idx, 1);
      highlightIndex = -1;
      renderItemsList();
      drawFrame();
      renderCopyPanel();
      saveCurrentState();
    });
  });

  const countEl = $('#itemCount');
  if (countEl) countEl.textContent = `${state.items.length} 个选项`;
  const countInput = $('#inputItemCount');
  if (countInput && document.activeElement !== countInput) {
    countInput.value = state.items.length;
  }
}

// 渲染文案生成面板
function renderCopyPanel() {
  const variants = generateCopyVariants(state, lastResult);
  const tabsBox = $('#copyStyleTabs');
  if (tabsBox) {
    tabsBox.innerHTML = variants
      .map(
        (v) =>
          `<button type="button" class="chip-btn ${activeCopyStyle === v.id ? 'active' : ''}" data-copy-style="${v.id}">${v.name}</button>`
      )
      .join('');
    tabsBox.querySelectorAll('[data-copy-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCopyStyle = btn.dataset.copyStyle;
        renderCopyPanel();
      });
    });
  }

  const current = variants.find((v) => v.id === activeCopyStyle) || variants[0];
  const titleEl = $('#copyTitle');
  const bodyEl = $('#copyBody');
  const pinnedEl = $('#copyPinned');
  if (titleEl) titleEl.value = current.title;
  if (bodyEl) bodyEl.value = current.body;
  if (pinnedEl) pinnedEl.value = current.pinnedComment;
}

// 草稿库管理
function getDrafts() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY_DRAFTS) || '[]');
  } catch {
    return [];
  }
}

function saveDrafts(list) {
  localStorage.setItem(STORAGE_KEY_DRAFTS, JSON.stringify(list));
}

function renderDrafts() {
  const box = $('#draftsList');
  if (!box) return;
  const list = getDrafts();
  if (list.length === 0) {
    box.innerHTML = `<div class="empty-tip">还没有保存的草稿，点击上方「保存当前为草稿」即可随时复用～</div>`;
    return;
  }
  box.innerHTML = list
    .map(
      (d) => `
      <div class="draft-card">
        <div class="draft-info">
          <strong>${escapeHtml(d.title || '未命名转盘')}</strong>
          <span>${d.items.length} 个选项 · ${new Date(d.savedAt).toLocaleString()}</span>
        </div>
        <div class="draft-actions">
          <button type="button" class="mini-btn" data-load-draft="${d.id}">加载</button>
          <button type="button" class="mini-btn danger" data-del-draft="${d.id}">删除</button>
        </div>
      </div>
    `
    )
    .join('');

  box.querySelectorAll('[data-load-draft]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = getDrafts().find((x) => x.id === btn.dataset.loadDraft);
      if (!target) return;
      state = { ...target.data };
      rotation = 0;
      highlightIndex = -1;
      syncAllUI();
      saveCurrentState();
      showToast('已加载草稿');
    });
  });

  box.querySelectorAll('[data-del-draft]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = getDrafts().filter((x) => x.id !== btn.dataset.delDraft);
      saveDrafts(next);
      renderDrafts();
      showToast('已删除草稿');
    });
  });
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function syncTextInputs() {
  const map = {
    '#inputBotName': 'botName',
    '#inputTitle': 'title',
    '#inputSubtitle': 'subtitle',
    '#inputFooter': 'footer',
    '#inputTags': 'tags',
    '#inputHubText': 'hubText'
  };
  Object.entries(map).forEach(([sel, key]) => {
    const el = $(sel);
    if (el) el.value = state[key] || '';
  });
  const cbPattern = $('#checkPattern');
  const cbEmoji = $('#checkEmoji');
  const cbFooter = $('#checkFooter');
  const cbTopResult = $('#checkTopResult');
  const cbCardFrame = $('#checkCardFrame');
  const cbRimDots = $('#checkRimDots');
  if (cbPattern) cbPattern.checked = !!state.showPattern;
  if (cbEmoji) cbEmoji.checked = !!state.showEmoji;
  if (cbFooter) cbFooter.checked = !!state.showFooter;
  if (cbTopResult) cbTopResult.checked = state.showTopResult !== false;
  if (cbCardFrame) cbCardFrame.checked = state.showCardFrame !== false;
  if (cbRimDots) cbRimDots.checked = state.showRimDots !== false;

  const dur = Math.max(1, Math.min(15, Number(state.spinDuration) || 4));
  const spd = Math.max(0.5, Math.min(6, Number(state.spinSpeed) || 2));
  if ($('#inputSpinDuration')) $('#inputSpinDuration').value = dur;
  if ($('#inputSpinSpeed')) $('#inputSpinSpeed').value = spd;
  if ($('#spinDurationVal')) $('#spinDurationVal').textContent = `${dur} 秒`;
  if ($('#spinSpeedVal')) $('#spinSpeedVal').textContent = `${spd.toFixed(1)} 圈/秒`;
  if ($('#spinSummary')) $('#spinSummary').textContent = `约 ${Math.max(1, Math.round(dur * spd))} 圈`;

  if (state.bgImage) {
    loadBgImage(state.bgImage, false);
  } else {
    loadedBgImage = null;
    loadedBgSrc = '';
    updateBgPreviewUI();
  }
}

function renderSlicePalette() {
  const grid = $('#slicePaletteGrid');
  const selectedBox = $('#selectedSliceColors');
  const hint = $('#sliceColorHint');
  if (!grid) return;
  const chosen = Array.isArray(state.customSliceColors) ? state.customSliceColors : [];

  grid.innerHTML = SLICE_PALETTE.map((hex) => {
    const isSel = chosen.some((c) => c.toLowerCase() === hex.toLowerCase());
    return `<button type="button" class="swatch-btn ${isSel ? 'selected' : ''}" data-swatch="${hex}" style="background:${hex}" title="${hex}"></button>`;
  }).join('');

  grid.querySelectorAll('[data-swatch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const hex = btn.dataset.swatch;
      if (!Array.isArray(state.customSliceColors)) state.customSliceColors = [];
      const idx = state.customSliceColors.findIndex((c) => c.toLowerCase() === hex.toLowerCase());
      if (idx >= 0) {
        state.customSliceColors.splice(idx, 1);
      } else {
        state.customSliceColors.push(hex);
      }
      renderSlicePalette();
      drawFrame();
      saveCurrentState();
    });
  });

  if (hint) {
    hint.textContent = chosen.length > 0 ? `已选 ${chosen.length} 色循环` : '默认跟随主题';
  }
  if (selectedBox) {
    selectedBox.innerHTML = chosen
      .map(
        (hex, idx) =>
          `<button type="button" class="selected-chip" data-remove-color="${idx}" title="点击移除"><span class="dot" style="background:${hex}"></span>${hex} ×</button>`
      )
      .join('');
    selectedBox.querySelectorAll('[data-remove-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.removeColor);
        state.customSliceColors.splice(i, 1);
        renderSlicePalette();
        drawFrame();
        saveCurrentState();
      });
    });
  }
}

function syncRimColorInputs() {
  const theme = THEMES[state.theme] || THEMES.peach;
  const setVal = (sel, val, fallback) => {
    const el = $(sel);
    if (el) el.value = /^#[0-9a-fA-F]{6}$/.test(val || '') ? val : (/^#[0-9a-fA-F]{6}$/.test(fallback || '') ? fallback : '#ffffff');
  };
  setVal('#inputRimColor', state.rimColor, theme.wheelRim);
  setVal('#inputRimStrokeColor', state.rimStrokeColor, theme.wheelRimStroke);
  setVal('#inputRimDotColor1', state.rimDotColor1, theme.pointerColor);
  setVal('#inputRimDotColor2', state.rimDotColor2, theme.hubBg);
  setVal('#inputHubBgColor', state.hubBgColor, theme.hubBg);
  setVal('#inputHubTextColor', state.hubTextColor, theme.hubText);
  setVal('#inputBadgeBgColor', state.badgeBgColor, theme.badgeBg);
  setVal('#inputBadgeTextColor', state.badgeTextColor, theme.badgeText);
  setVal('#inputPointerColor', state.pointerColor, theme.pointerColor);
}

function syncQualityUI() {
  const cur = ['1080p', '2k', '3k', '4k'].includes(state.videoQuality) ? state.videoQuality : '2k';
  $$('#videoQualityGroup .quality-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.quality === cur);
  });
  if (cur === '4k') {
    state.videoFps = 30;
  } else if (cur === '3k' && Number(state.videoFps) > 45) {
    state.videoFps = 45;
  }
  const rawFps = Number(state.videoFps);
  const curFps = [30, 45, 60].includes(rawFps) ? rawFps : 30;
  $$('#videoFpsGroup .quality-btn').forEach((btn) => {
    const val = Number(btn.dataset.fps);
    const locked = (cur === '4k' && val > 30) || (cur === '3k' && val > 45);
    btn.disabled = locked;
    btn.title = locked
      ? (cur === '4k' ? '4K 分辨率默认仅支持 30 帧导出' : '3K 分辨率默认最高支持 45 帧导出')
      : '';
    btn.classList.toggle('active', !locked && val === curFps);
  });
}

function syncAllUI() {
  syncTextInputs();
  syncRimColorInputs();
  syncQualityUI();
  renderThemes();
  renderSlicePalette();
  renderRatios();
  renderItemsList();
  renderCopyPanel();
  renderDrafts();
  drawFrame();
}

function bindEvents() {
  // Tab 切换
  $$('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab;
      $$('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      $$('.tab-pane').forEach((pane) => pane.classList.toggle('active', pane.id === `tab-${activeTab}`));
    });
  });

  // 文本实时绑定
  const bindInput = (sel, key) => {
    const el = $(sel);
    if (!el) return;
    el.addEventListener('input', (e) => {
      state[key] = e.target.value;
      drawFrame();
      renderCopyPanel();
      saveCurrentState();
    });
  };
  bindInput('#inputBotName', 'botName');
  bindInput('#inputTitle', 'title');
  bindInput('#inputSubtitle', 'subtitle');
  bindInput('#inputFooter', 'footer');
  bindInput('#inputTags', 'tags');
  bindInput('#inputHubText', 'hubText');

  const bindCheck = (sel, key) => {
    const el = $(sel);
    if (!el) return;
    el.addEventListener('change', (e) => {
      state[key] = e.target.checked;
      drawFrame();
      saveCurrentState();
    });
  };
  bindCheck('#checkPattern', 'showPattern');
  bindCheck('#checkEmoji', 'showEmoji');
  bindCheck('#checkFooter', 'showFooter');
  bindCheck('#checkTopResult', 'showTopResult');
  bindCheck('#checkCardFrame', 'showCardFrame');
  bindCheck('#checkRimDots', 'showRimDots');

  // 外圈圆环与圆点自定义颜色
  const bindColor = (sel, key) => {
    const el = $(sel);
    if (!el) return;
    el.addEventListener('input', (e) => {
      state[key] = e.target.value;
      drawFrame();
      saveCurrentState();
    });
  };
  bindColor('#inputRimColor', 'rimColor');
  bindColor('#inputRimStrokeColor', 'rimStrokeColor');
  bindColor('#inputRimDotColor1', 'rimDotColor1');
  bindColor('#inputRimDotColor2', 'rimDotColor2');
  bindColor('#inputHubBgColor', 'hubBgColor');
  bindColor('#inputHubTextColor', 'hubTextColor');
  bindColor('#inputBadgeBgColor', 'badgeBgColor');
  bindColor('#inputBadgeTextColor', 'badgeTextColor');
  bindColor('#inputPointerColor', 'pointerColor');

  $('#btnResetRim')?.addEventListener('click', () => {
    state.rimColor = '';
    state.rimStrokeColor = '';
    state.rimDotColor1 = '';
    state.rimDotColor2 = '';
    state.hubBgColor = '';
    state.hubTextColor = '';
    state.badgeBgColor = '';
    state.badgeTextColor = '';
    state.pointerColor = '';
    syncRimColorInputs();
    drawFrame();
    saveCurrentState();
    showToast('已恢复主题默认配色');
  });

  // 扇区自定义色板：添加自定义色 / 清空
  $('#btnAddSliceColor')?.addEventListener('click', () => {
    const hex = $('#inputCustomSliceColor')?.value;
    if (!hex) return;
    if (!Array.isArray(state.customSliceColors)) state.customSliceColors = [];
    if (!state.customSliceColors.some((c) => c.toLowerCase() === hex.toLowerCase())) {
      state.customSliceColors.push(hex);
    }
    renderSlicePalette();
    drawFrame();
    saveCurrentState();
  });

  $('#btnClearSliceColors')?.addEventListener('click', () => {
    state.customSliceColors = [];
    renderSlicePalette();
    drawFrame();
    saveCurrentState();
    showToast('已恢复主题默认扇区配色');
  });

  // 转动时间与转动速度滑块绑定
  const updateSpinLabels = () => {
    const dur = Math.max(1, Math.min(15, Number(state.spinDuration) || 4));
    const spd = Math.max(0.5, Math.min(6, Number(state.spinSpeed) || 2));
    if ($('#spinDurationVal')) $('#spinDurationVal').textContent = `${dur} 秒`;
    if ($('#spinSpeedVal')) $('#spinSpeedVal').textContent = `${spd.toFixed(1)} 圈/秒`;
    if ($('#spinSummary')) $('#spinSummary').textContent = `约 ${Math.max(1, Math.round(dur * spd))} 圈`;
  };
  $('#inputSpinDuration')?.addEventListener('input', (e) => {
    state.spinDuration = parseFloat(e.target.value) || 4;
    updateSpinLabels();
    saveCurrentState();
  });
  $('#inputSpinSpeed')?.addEventListener('input', (e) => {
    state.spinSpeed = parseFloat(e.target.value) || 2;
    updateSpinLabels();
    saveCurrentState();
  });

  // 转盘卡片背景图：上传本地图片 / 粘贴 URL / 清除 / 透明度滑块
  $('#inputBgFile')?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('请选择图片文件');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state.bgImage = String(reader.result || '');
      loadBgImage(state.bgImage, true);
      saveCurrentState();
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  });

  const applyBgUrl = () => {
    const url = ($('#inputBgUrl')?.value || '').trim();
    if (!url) {
      showToast('请输入有效的图片链接');
      return;
    }
    state.bgImage = url;
    loadBgImage(url, true);
    saveCurrentState();
  };
  $('#btnApplyBgUrl')?.addEventListener('click', applyBgUrl);
  $('#inputBgUrl')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') applyBgUrl();
  });

  $('#btnClearBg')?.addEventListener('click', () => {
    state.bgImage = '';
    loadBgImage('', false);
    saveCurrentState();
    showToast('已清除转盘背景图');
  });

  $('#inputBgOpacity')?.addEventListener('input', (e) => {
    state.bgOpacity = parseFloat(e.target.value);
    if ($('#bgOpacityVal')) $('#bgOpacityVal').textContent = `${Math.round(state.bgOpacity * 100)}%`;
    drawFrame();
    saveCurrentState();
  });

  $('#inputCardOpacity')?.addEventListener('input', (e) => {
    state.cardOpacity = parseFloat(e.target.value);
    if ($('#cardOpacityVal')) $('#cardOpacityVal').textContent = `${Math.round(state.cardOpacity * 100)}%`;
    drawFrame();
    saveCurrentState();
  });

  // 手动输入调整选项个数（2 ~ 100）
  const applyItemCount = () => {
    const raw = parseInt($('#inputItemCount')?.value, 10);
    if (!Number.isFinite(raw)) {
      showToast('请输入有效的数字（2～100）');
      return;
    }
    const target = Math.max(2, Math.min(100, raw));
    if ($('#inputItemCount')) $('#inputItemCount').value = target;

    if (target > state.items.length) {
      const start = state.items.length;
      for (let i = start; i < target; i++) {
        state.items.push({
          id: `item_${Date.now()}_${i}`,
          label: `${i + 1}`,
          emoji: '',
          weight: 1,
          color: ''
        });
      }
    } else if (target < state.items.length) {
      state.items = state.items.slice(0, target);
    }

    highlightIndex = -1;
    lastResult = null;
    hideResultModal();
    renderItemsList();
    drawFrame();
    renderCopyPanel();
    saveCurrentState();
    showToast(`已调整为 ${target} 个选项`);
  };

  $('#btnApplyCount')?.addEventListener('click', applyItemCount);
  $('#inputItemCount')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') applyItemCount();
  });

  // 添加选项
  $('#btnAddItem')?.addEventListener('click', () => {
    state.items.push({
      id: `item_${Date.now()}`,
      label: `新选项 ${state.items.length + 1}`,
      emoji: '✨',
      weight: 1,
      color: ''
    });
    renderItemsList();
    drawFrame();
    renderCopyPanel();
    saveCurrentState();
  });

  // 打乱顺序
  $('#btnShuffle')?.addEventListener('click', () => {
    for (let i = state.items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [state.items[i], state.items[j]] = [state.items[j], state.items[i]];
    }
    highlightIndex = -1;
    renderItemsList();
    drawFrame();
    saveCurrentState();
    showToast('已随机打乱选项顺序');
  });

  // 批量粘贴导入
  $('#btnBulkApply')?.addEventListener('click', () => {
    const text = $('#bulkInput')?.value || '';
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      showToast('请至少输入 2 行选项（每行一个）');
      return;
    }
    state.items = lines.slice(0, 100).map((line, i) => {
      const m = line.match(/^(\p{Extended_Pictographic})\s*(.+)$/u);
      return {
        id: `bulk_${Date.now()}_${i}`,
        emoji: m ? m[1] : '',
        label: m ? m[2] : line,
        weight: 1,
        color: ''
      };
    });
    $('#bulkInput').value = '';
    highlightIndex = -1;
    renderItemsList();
    drawFrame();
    renderCopyPanel();
    saveCurrentState();
    showToast(`已导入 ${state.items.length} 个选项`);
  });

  // 旋转按钮、暂停按钮 & 点击画布直接旋转/暂停
  $('#btnSpin')?.addEventListener('click', spinWheel);
  $('#btnPause')?.addEventListener('click', togglePause);
  canvas.addEventListener('click', () => {
    if (isSpinning) {
      togglePause();
    } else {
      spinWheel();
    }
  });

  // 关闭结果条
  $('#btnCloseResult')?.addEventListener('click', hideResultModal);
  $('#btnResultExport')?.addEventListener('click', () => exportPNG(true));

  // 导出按钮
  $('#btnExportPng')?.addEventListener('click', () => exportPNG(false));
  $('#btnExportResultPng')?.addEventListener('click', () => exportPNG(true));
  $('#btnExportGif')?.addEventListener('click', exportGIF);
  $('#btnExportMp4')?.addEventListener('click', exportMp4);

  // 视频导出清晰度切换（1080P / 2K / 3K / 4K）
  $$('#videoQualityGroup .quality-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.videoQuality = btn.dataset.quality;
      if (state.videoQuality === '4k') {
        state.videoFps = 30;
      } else if (state.videoQuality === '3k' && Number(state.videoFps) > 45) {
        state.videoFps = 45;
      }
      syncQualityUI();
      saveCurrentState();
    });
  });

  // 视频导出帧率切换（30帧 / 45帧 / 60帧；3K 禁用 60帧，4K 禁用 45/60帧）
  $$('#videoFpsGroup .quality-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number(btn.dataset.fps);
      if (state.videoQuality === '4k' && val > 30) return;
      if (state.videoQuality === '3k' && val > 45) return;
      state.videoFps = [30, 45, 60].includes(val) ? val : 30;
      syncQualityUI();
      saveCurrentState();
    });
  });

  // 文案一键复制
  const copyText = async (val, label) => {
    try {
      await navigator.clipboard.writeText(val);
      showToast(`已复制${label} ✨`);
    } catch {
      showToast('复制失败，请手动选中复制');
    }
  };
  $('#btnCopyTitle')?.addEventListener('click', () => copyText($('#copyTitle').value, '笔记标题'));
  $('#btnCopyBody')?.addEventListener('click', () => copyText($('#copyBody').value, '正文与标签'));
  $('#btnCopyPinned')?.addEventListener('click', () => copyText($('#copyPinned').value, '置顶评论话术'));
  $('#btnCopyAll')?.addEventListener('click', () => {
    const full = `${$('#copyTitle').value}\n\n${$('#copyBody').value}`;
    copyText(full, '完整笔记文案');
  });

  // 保存草稿
  $('#btnSaveDraft')?.addEventListener('click', () => {
    const list = getDrafts();
    list.unshift({
      id: `draft_${Date.now()}`,
      title: state.title || '未命名转盘',
      savedAt: Date.now(),
      items: state.items,
      data: JSON.parse(JSON.stringify(state))
    });
    saveDrafts(list.slice(0, 20));
    renderDrafts();
    showToast('已保存到本地草稿库');
  });

  // 转盘纯享模式切换
  $('#btnTogglePlay')?.addEventListener('click', () => {
    isPlayOnlyMode = !isPlayOnlyMode;
    document.body.classList.toggle('play-only', isPlayOnlyMode);
    const btn = $('#btnTogglePlay');
    if (btn) btn.textContent = isPlayOnlyMode ? '返回编辑模式' : '转盘纯享模式';
  });
}

// 启动
renderPresets();
bindEvents();
syncAllUI();
if (isPlayOnlyMode) {
  document.body.classList.add('play-only');
  const btn = $('#btnTogglePlay');
  if (btn) btn.textContent = '返回编辑模式';
}
