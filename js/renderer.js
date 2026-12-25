// 高精度 Canvas 2D 小红书转盘卡片渲染引擎
// 支持 3:4 / 1:1 / 9:16 比例、权重扇区、Emoji排版、指针抖动、彩带粒子与结果高亮卡

import { RATIOS, THEMES } from './presets.js';

const FONT_STACK = `"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function getSlicesWithAngles(items) {
  const safeItems = items.length > 0 ? items : [{ id: 'empty', label: '请添加选项', emoji: '✨', weight: 1, color: '' }];
  const totalWeight = safeItems.reduce((sum, it) => sum + Math.max(0.1, Number(it.weight) || 1), 0);
  let cursor = 0;
  return safeItems.map((it, idx) => {
    const w = Math.max(0.1, Number(it.weight) || 1);
    const arc = (w / totalWeight) * Math.PI * 2;
    const startAngle = cursor;
    const endAngle = cursor + arc;
    const midAngle = startAngle + arc / 2;
    cursor = endAngle;
    return { item: it, index: idx, startAngle, endAngle, midAngle, arc, weight: w };
  });
}

/**
 * 给定转盘旋转角 rotation（弧度），计算正上方指针（-PI/2）命中的扇区索引
 */
export function getWinningSlice(items, rotation) {
  const slices = getSlicesWithAngles(items);
  // 指针固定在正上方 -PI/2，转盘顺时针旋转 rotation
  const pointerAngle = (-Math.PI / 2 - rotation) % (Math.PI * 2);
  const normalized = (pointerAngle + Math.PI * 2) % (Math.PI * 2);
  for (const s of slices) {
    if (normalized >= s.startAngle && normalized < s.endAngle) {
      return s;
    }
  }
  return slices[0];
}

function drawBackgroundPattern(ctx, width, height, theme) {
  if (!theme.pattern || theme.pattern === 'none') return;
  ctx.save();
  if (theme.pattern === 'dots') {
    ctx.fillStyle = theme.patternColor;
    const gap = 42;
    for (let y = gap / 2; y < height; y += gap) {
      for (let x = gap / 2; x < width; x += gap) {
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (theme.pattern === 'grid') {
    ctx.strokeStyle = theme.patternColor;
    ctx.lineWidth = 2;
    const gap = 54;
    ctx.beginPath();
    for (let x = 0; x <= width; x += gap) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y <= height; y += gap) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
  if (!text) return 0;
  const chars = Array.from(text);
  const lines = [];
  let current = '';

  for (const ch of chars) {
    if (ch === '\n') {
      lines.push(current);
      current = '';
      continue;
    }
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
      if (lines.length >= maxLines) break;
    } else {
      current = test;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);

  lines.forEach((line, i) => {
    ctx.fillText(line, x, y + i * lineHeight);
  });
  return lines.length;
}

function truncateToWidth(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > maxWidth) {
    chars.pop();
  }
  return chars.join('') + '…';
}

function drawImageCover(ctx, img, w, h) {
  const imgRatio = img.naturalWidth / img.naturalHeight;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
}

function applyAlphaToColor(color, alpha) {
  if (!color) return color;
  const a = Math.max(0, Math.min(1, alpha));
  if (color.startsWith('#')) {
    const clean = color.slice(1);
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  const rgbaMatch = color.match(/^rgba?\(([^)]+)\)$/);
  if (rgbaMatch) {
    const parts = rgbaMatch[1].split(',').map((s) => s.trim());
    return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${a})`;
  }
  return color;
}

function splitIntoTwoLines(ctx, text, maxWidth) {
  if (!text) return [''];
  if (ctx.measureText(text).width <= maxWidth) return [text];

  const chars = Array.from(text);
  // 先按自然最大宽度切分第一行
  let line1 = '';
  let idx = 0;
  while (idx < chars.length) {
    const next = line1 + chars[idx];
    if (ctx.measureText(next).width > maxWidth && line1.length > 0) break;
    line1 = next;
    idx++;
  }
  const rest = chars.slice(idx).join('');
  // 若剩余部分放进第二行绰绰有余，尝试在接近一半的位置做更美观的折行
  if (ctx.measureText(rest).width <= maxWidth) {
    const mid = Math.ceil(chars.length / 2);
    const bal1 = chars.slice(0, mid).join('');
    const bal2 = chars.slice(mid).join('');
    if (ctx.measureText(bal1).width <= maxWidth && ctx.measureText(bal2).width <= maxWidth) {
      return [bal1, bal2];
    }
    return [line1, rest];
  }
  return [line1, truncateToWidth(ctx, rest, maxWidth)];
}

export function renderCard(ctx, state, options = {}) {
  const ratio = RATIOS[state.ratio] || RATIOS['3:4'];
  const width = options.width || ratio.width;
  const height = options.height || ratio.height;
  const scale = width / ratio.width;
  const theme = THEMES[state.theme] || THEMES.peach;
  const rotation = options.rotation || 0;
  const pointerTilt = options.pointerTilt || 0; // 弧度微抖
  const highlightIndex = options.highlightIndex ?? -1;
  const confetti = options.confetti || [];
  const showResultBanner = options.resultBanner || null;

  ctx.save();
  ctx.scale(scale, scale);

  const W = ratio.width;
  const H = ratio.height;
  const isSquare = state.ratio === '1:1';
  const isTall = state.ratio === '9:16';

  // 1. 背景（底色/渐变 + 自定义背景图）
  if (theme.bgType === 'gradient') {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, theme.bgStart);
    grad.addColorStop(1, theme.bgEnd);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = theme.bgStart;
  }
  ctx.fillRect(0, 0, W, H);

  if (options.bgImage && options.bgImage.complete && options.bgImage.naturalWidth > 0) {
    ctx.save();
    ctx.globalAlpha = state.bgOpacity !== undefined ? Math.max(0.05, Math.min(1, Number(state.bgOpacity))) : 1;
    drawImageCover(ctx, options.bgImage, W, H);
    ctx.restore();
  }

  if (state.showPattern) {
    drawBackgroundPattern(ctx, W, H, theme);
  }

  // 2. 外层柔和圆角卡片（可通过开关隐藏）
  const pad = isSquare ? 32 : 34;
  if (state.showCardFrame !== false) {
    roundRectPath(ctx, pad, pad, W - pad * 2, H - pad * 2, 48);
    const cardAlpha = options.bgImage
      ? (state.cardOpacity !== undefined ? Math.max(0, Math.min(1, Number(state.cardOpacity))) : 0.72)
      : null;
    ctx.fillStyle = cardAlpha !== null ? applyAlphaToColor(theme.cardBg, cardAlpha) : theme.cardBg;
    ctx.fill();
    ctx.lineWidth = theme.id === 'dopamine' || theme.id === 'memo' ? 5 : 3;
    ctx.strokeStyle = theme.cardBorder;
    ctx.stroke();
  }

  // 3. 顶部 Bot 徽章
  const cx = W / 2;
  const topY = isSquare ? 58 : isTall ? 130 : 72;
  const botText = (state.botName || '@转盘bot').trim();
  ctx.font = `700 ${isSquare ? 26 : 28}px ${FONT_STACK}`;
  const badgeW = Math.min(W - 180, Math.max(190, ctx.measureText(botText).width + 58));
  const badgeH = isSquare ? 50 : 56;
  roundRectPath(ctx, cx - badgeW / 2, topY, badgeW, badgeH, badgeH / 2);
  ctx.fillStyle = state.badgeBgColor || theme.badgeBg;
  ctx.fill();

  ctx.fillStyle = state.badgeTextColor || theme.badgeText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(botText, cx, topY + badgeH / 2 + 1);

  // 4. 主标题 & 副标题（主标题超长时自动均衡分成两行，避免第二行只剩一两个字）
  const titleFontSize = isSquare ? 46 : isTall ? 68 : 60;
  const titleY = topY + badgeH + (isSquare ? 38 : isTall ? 64 : 48);
  const titleText = state.title || '今天抽什么？';
  const titleMaxW = W - 120;
  const titleLineGap = isSquare ? 54 : 70;
  ctx.fillStyle = theme.textPrimary;
  ctx.font = `900 ${titleFontSize}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let titleLines = 1;
  if (ctx.measureText(titleText).width <= titleMaxW) {
    ctx.fillText(titleText, cx, titleY);
  } else {
    const tLines = splitIntoTwoLines(ctx, titleText, titleMaxW);
    titleLines = tLines.length;
    tLines.forEach((ln, i) => ctx.fillText(ln, cx, titleY + i * titleLineGap));
  }

  const subY = titleY + (titleLines - 1) * titleLineGap + (isSquare ? 52 : 66);
  ctx.fillStyle = theme.textSecondary;
  ctx.font = `600 ${isSquare ? 24 : 28}px ${FONT_STACK}`;
  const subLines = drawWrappedText(ctx, state.subtitle || '暂停或截图，抽到什么就去吃！', cx, subY, W - 140, 34, 2);

  // 5. 副标题下方、转盘正上方的「单独一行大字结果」（无气泡，字号接近主标题）
  const currentSlice = getWinningSlice(state.items, rotation);
  const activeItem = options.currentItem || (currentSlice && currentSlice.item) || null;
  const showTop = activeItem && state.showTopResult !== false;
  if (showTop) {
    const isFinal = highlightIndex >= 0;
    const resultText = `${state.showEmoji && activeItem.emoji ? activeItem.emoji + ' ' : ''}${activeItem.label || ''}`.trim();
    const baseResFontSize = isSquare ? 42 : isTall ? 62 : 54;
    const resY = subY + (subLines - 1) * 34 + (isSquare ? 46 : isTall ? 116 : 56);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isFinal
      ? (state.pointerColor || (theme.id === 'midnight' ? '#FDE047' : theme.pointerColor))
      : theme.textPrimary;

    ctx.font = `900 ${baseResFontSize}px ${FONT_STACK}`;
    const resMaxW = W - 120;
    if (ctx.measureText(resultText).width <= resMaxW) {
      ctx.fillText(resultText, cx, resY);
    } else {
      const twoLineSize = Math.round(baseResFontSize * 0.72);
      ctx.font = `900 ${twoLineSize}px ${FONT_STACK}`;
      const resLines = splitIntoTwoLines(ctx, resultText, resMaxW);
      const resLH = twoLineSize * 1.15;
      const startY = resY - ((resLines.length - 1) * resLH) / 2;
      resLines.forEach((ln, i) => ctx.fillText(ln, cx, startY + i * resLH));
    }
    ctx.restore();
  }

  // 6. 转盘中心与半径计算（几乎占满屏幕宽度，更震撼醒目）
  const wheelRadius = isSquare ? 338 : isTall ? 476 : 464;
  const wheelY = isSquare
    ? 646
    : isTall
      ? 1190
      : 878;

  // 转盘底部柔和阴影
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, wheelY + 14, wheelRadius + 24, 0, Math.PI * 2);
  ctx.fillStyle = theme.id === 'midnight' ? 'rgba(0,0,0,0.45)' : 'rgba(60, 35, 30, 0.12)';
  ctx.fill();
  ctx.restore();

  // 转盘外圈装饰（支持自定义颜色与描边）
  const rimWidth = 22;
  ctx.beginPath();
  ctx.arc(cx, wheelY, wheelRadius + rimWidth, 0, Math.PI * 2);
  ctx.fillStyle = state.rimColor || theme.wheelRim;
  ctx.fill();
  ctx.lineWidth = theme.id === 'dopamine' || theme.id === 'memo' ? 6 : 4;
  ctx.strokeStyle = state.rimStrokeColor || theme.wheelRimStroke;
  ctx.stroke();

  // 外圈小圆点彩灯（可开关、可改双色）
  if (state.showRimDots !== false) {
    const dotCount = 16;
    const dotColor1 = state.rimDotColor1 || theme.pointerColor;
    const dotColor2 = state.rimDotColor2 || theme.hubBg;
    for (let i = 0; i < dotCount; i++) {
      const a = (i / dotCount) * Math.PI * 2 + rotation * 0.15;
      const dx = cx + Math.cos(a) * (wheelRadius + rimWidth / 2);
      const dy = wheelY + Math.sin(a) * (wheelRadius + rimWidth / 2);
      ctx.beginPath();
      ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? dotColor1 : dotColor2;
      ctx.globalAlpha = 0.9;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // 6. 绘制旋转扇区
  const slices = getSlicesWithAngles(state.items);
  ctx.save();
  ctx.translate(cx, wheelY);
  ctx.rotate(rotation);

  const activePalette = Array.isArray(state.customSliceColors) && state.customSliceColors.length > 0
    ? state.customSliceColors
    : null;

  for (const s of slices) {
    const customColor = s.item.color && s.item.color.trim();
    const fillColor = customColor
      || (activePalette ? activePalette[s.index % activePalette.length] : theme.sliceColors[s.index % theme.sliceColors.length]);
    const textColor = (customColor || activePalette)
      ? getContrastColor(fillColor)
      : theme.sliceTextColors[s.index % theme.sliceTextColors.length];

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, wheelRadius, s.startAngle, s.endAngle);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();

    // 命中高亮叠层
    if (highlightIndex === s.index) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fill();
    }

    ctx.lineWidth = slices.length >= 60 ? 0.8 : slices.length >= 36 ? 1.2 : slices.length >= 20 ? 1.8 : (theme.id === 'dopamine' || theme.id === 'memo' ? 4 : 3.5);
    ctx.strokeStyle = theme.dividerColor;
    ctx.stroke();

    // 扇区内文字 + Emoji（自适应 2 ~ 100 个选项）
    ctx.save();
    ctx.rotate(s.midAngle);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = textColor;

    const count = slices.length;
    const baseFontSize =
      count <= 4 ? 36
        : count <= 6 ? 32
          : count <= 8 ? 28
            : count <= 10 ? 24
              : count <= 14 ? 21
                : count <= 20 ? 18
                  : count <= 28 ? 15
                    : count <= 40 ? 13
                      : count <= 60 ? 11
                        : count <= 80 ? 9.5
                          : 8.5;
    const scaledFontSize = isSquare ? Math.max(7.5, Math.round(baseFontSize * 0.82 * 10) / 10) : baseFontSize;
    const emojiPart = state.showEmoji && s.item.emoji && count <= 28 ? `${s.item.emoji} ` : '';
    const fullLabel = `${emojiPart}${s.item.label || ''}`.trim();
    const textMaxW = wheelRadius * (count >= 16 ? 0.72 : 0.68);
    const rightX = wheelRadius - (count >= 40 ? 12 : count >= 16 ? 18 : 28);

    ctx.font = `700 ${scaledFontSize}px ${FONT_STACK}`;
    if (ctx.measureText(fullLabel).width <= textMaxW || count > 24) {
      ctx.fillText(truncateToWidth(ctx, fullLabel, textMaxW), rightX, 0.5);
    } else {
      const wrapSize = Math.max(10, Math.round(scaledFontSize * 0.86 * 10) / 10);
      ctx.font = `700 ${wrapSize}px ${FONT_STACK}`;
      const lines = splitIntoTwoLines(ctx, fullLabel, textMaxW);
      const lineHeight = wrapSize * 1.18;
      if (lines.length === 2) {
        ctx.fillText(lines[0], rightX, -lineHeight / 2);
        ctx.fillText(lines[1], rightX, lineHeight / 2);
      } else {
        ctx.fillText(lines[0], rightX, 0.5);
      }
    }
    ctx.restore();
  }
  ctx.restore();

  // 7. 中心按钮 Hub
  const hubR = isSquare ? 60 : 72;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, wheelY + 6, hubR, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, wheelY, hubR, 0, Math.PI * 2);
  ctx.fillStyle = state.hubBgColor || theme.hubBg;
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = theme.hubStroke;
  ctx.stroke();

  ctx.fillStyle = state.hubTextColor || theme.hubText;
  ctx.font = `900 ${isSquare ? 26 : 30}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((state.hubText || '暂停').slice(0, 6), cx, wheelY + 1);
  ctx.restore();

  // 8. 正上方指针（带碰撞回弹倾斜）
  ctx.save();
  ctx.translate(cx, wheelY - wheelRadius - 10);
  ctx.rotate(pointerTilt);
  ctx.beginPath();
  ctx.moveTo(0, 48);
  ctx.lineTo(-26, -12);
  ctx.quadraticCurveTo(0, -28, 26, -12);
  ctx.closePath();
  ctx.fillStyle = state.pointerColor || theme.pointerColor;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, -4, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  // 9. 底部互动引导语（可选）
  if (state.showFooter && state.footer) {
    const footY = H - pad - (isSquare ? 18 : isTall ? 82 : 24);
    ctx.fillStyle = theme.textSecondary;
    ctx.font = `600 ${isSquare ? 22 : 26}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.footer, cx, footY);
  }

  // 10. 若处于结果展示模式，渲染悬浮结果条
  if (showResultBanner) {
    const bw = W - 180;
    const bh = 112;
    const bx = cx - bw / 2;
    const by = H - pad - bh - (state.showFooter ? 92 : 42);
    ctx.save();
    roundRectPath(ctx, bx, by, bw, bh, 32);
    ctx.fillStyle = theme.id === 'midnight' ? 'rgba(255,255,255,0.95)' : theme.badgeBg;
    ctx.fill();
    ctx.shadowColor = 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;

    ctx.shadowColor = 'transparent';
    ctx.fillStyle = theme.id === 'midnight' ? '#1E1B36' : theme.badgeText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 24px ${FONT_STACK}`;
    ctx.fillText('🎉 本次抽中结果', cx, by + 36);
    ctx.font = `900 38px ${FONT_STACK}`;
    const resText = `${showResultBanner.emoji ? showResultBanner.emoji + ' ' : ''}${showResultBanner.label}`;
    ctx.fillText(truncateToWidth(ctx, resText, bw - 60), cx, by + 76);
    ctx.restore();
  }

  // 11. 彩带粒子
  if (confetti.length > 0) {
    ctx.save();
    for (const p of confetti) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    ctx.restore();
  }

  ctx.restore();
}

function getContrastColor(hex) {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#222222';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#222222' : '#FFFFFF';
}

/**
 * 预烘焙静态背景层 + 旋转转盘层，用于 60fps 丝滑 MP4 视频录制（每帧仅需 <1ms）
 */
export function createVideoCompositor(state, width, height, bgImage) {
  const ratio = RATIOS[state.ratio] || RATIOS['3:4'];
  const W = ratio.width;
  const H = ratio.height;
  const scale = width / W;
  const theme = THEMES[state.theme] || THEMES.peach;
  const isSquare = state.ratio === '1:1';
  const isTall = state.ratio === '9:16';
  const cx = W / 2;
  const pad = isSquare ? 32 : 34;
  const topY = isSquare ? 58 : isTall ? 130 : 72;
  const badgeH = isSquare ? 50 : 56;
  const titleFontSize = isSquare ? 46 : isTall ? 68 : 60;
  const titleY = topY + badgeH + (isSquare ? 38 : isTall ? 64 : 48);
  const titleLineGap = isSquare ? 54 : 70;
  const wheelRadius = isSquare ? 338 : isTall ? 476 : 464;
  const wheelY = isSquare ? 646 : isTall ? 1190 : 878;
  const rimWidth = 22;
  const hubR = isSquare ? 60 : 72;

  // 1) 静态背景 + 卡片 + 徽章 + 标题 + 副标题 + 底部引导语 + 转盘外圈阴影
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = width;
  bgCanvas.height = height;
  const bctx = bgCanvas.getContext('2d');
  bctx.scale(scale, scale);

  if (theme.bgType === 'gradient') {
    const grad = bctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, theme.bgStart);
    grad.addColorStop(1, theme.bgEnd);
    bctx.fillStyle = grad;
  } else {
    bctx.fillStyle = theme.bgStart;
  }
  bctx.fillRect(0, 0, W, H);

  if (bgImage && bgImage.complete && bgImage.naturalWidth > 0) {
    bctx.save();
    bctx.globalAlpha = state.bgOpacity !== undefined ? Math.max(0.05, Math.min(1, Number(state.bgOpacity))) : 1;
    drawImageCover(bctx, bgImage, W, H);
    bctx.restore();
  }
  if (state.showPattern) drawBackgroundPattern(bctx, W, H, theme);

  if (state.showCardFrame !== false) {
    roundRectPath(bctx, pad, pad, W - pad * 2, H - pad * 2, 48);
    const cardAlpha = bgImage
      ? (state.cardOpacity !== undefined ? Math.max(0, Math.min(1, Number(state.cardOpacity))) : 0.72)
      : null;
    bctx.fillStyle = cardAlpha !== null ? applyAlphaToColor(theme.cardBg, cardAlpha) : theme.cardBg;
    bctx.fill();
    bctx.lineWidth = theme.id === 'dopamine' || theme.id === 'memo' ? 5 : 3;
    bctx.strokeStyle = theme.cardBorder;
    bctx.stroke();
  }

  const botText = (state.botName || '@转盘bot').trim();
  bctx.font = `700 ${isSquare ? 26 : 28}px ${FONT_STACK}`;
  const badgeW = Math.min(W - 180, Math.max(190, bctx.measureText(botText).width + 58));
  roundRectPath(bctx, cx - badgeW / 2, topY, badgeW, badgeH, badgeH / 2);
  bctx.fillStyle = state.badgeBgColor || theme.badgeBg;
  bctx.fill();
  bctx.fillStyle = state.badgeTextColor || theme.badgeText;
  bctx.textAlign = 'center';
  bctx.textBaseline = 'middle';
  bctx.fillText(botText, cx, topY + badgeH / 2 + 1);

  const titleText = state.title || '今天抽什么？';
  const titleMaxW = W - 120;
  bctx.fillStyle = theme.textPrimary;
  bctx.font = `900 ${titleFontSize}px ${FONT_STACK}`;
  let titleLines = 1;
  if (bctx.measureText(titleText).width <= titleMaxW) {
    bctx.fillText(titleText, cx, titleY);
  } else {
    const tLines = splitIntoTwoLines(bctx, titleText, titleMaxW);
    titleLines = tLines.length;
    tLines.forEach((ln, i) => bctx.fillText(ln, cx, titleY + i * titleLineGap));
  }

  const subY = titleY + (titleLines - 1) * titleLineGap + (isSquare ? 52 : 66);
  bctx.fillStyle = theme.textSecondary;
  bctx.font = `600 ${isSquare ? 24 : 28}px ${FONT_STACK}`;
  const subLines = drawWrappedText(bctx, state.subtitle || '暂停或截图，抽到什么就去吃！', cx, subY, W - 140, 34, 2);

  // 转盘底部阴影与固定外圈
  bctx.save();
  bctx.beginPath();
  bctx.arc(cx, wheelY + 14, wheelRadius + 24, 0, Math.PI * 2);
  bctx.fillStyle = theme.id === 'midnight' ? 'rgba(0,0,0,0.45)' : 'rgba(60, 35, 30, 0.12)';
  bctx.fill();
  bctx.restore();

  bctx.beginPath();
  bctx.arc(cx, wheelY, wheelRadius + rimWidth, 0, Math.PI * 2);
  bctx.fillStyle = state.rimColor || theme.wheelRim;
  bctx.fill();
  bctx.lineWidth = theme.id === 'dopamine' || theme.id === 'memo' ? 6 : 4;
  bctx.strokeStyle = state.rimStrokeColor || theme.wheelRimStroke;
  bctx.stroke();

  if (state.showFooter && state.footer) {
    const footY = H - pad - (isSquare ? 18 : isTall ? 82 : 24);
    bctx.fillStyle = theme.textSecondary;
    bctx.font = `600 ${isSquare ? 22 : 26}px ${FONT_STACK}`;
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    bctx.fillText(state.footer, cx, footY);
  }

  // 2) 预烘焙原生 1:1 2K 可旋转圆盘（直接对齐目标像素，避免超采样二次缩放发软）
  const discOversample = 1;
  const discSize = Math.ceil((wheelRadius + 8) * 2 * scale * discOversample);
  const discCanvas = document.createElement('canvas');
  discCanvas.width = discSize;
  discCanvas.height = discSize;
  const dctx = discCanvas.getContext('2d');
  dctx.translate(discSize / 2, discSize / 2);
  dctx.scale(scale * discOversample, scale * discOversample);

  const slices = getSlicesWithAngles(state.items);
  const activePalette = Array.isArray(state.customSliceColors) && state.customSliceColors.length > 0
    ? state.customSliceColors
    : null;
  const count = slices.length;

  for (const s of slices) {
    const customColor = s.item.color && s.item.color.trim();
    const fillColor = customColor
      || (activePalette ? activePalette[s.index % activePalette.length] : theme.sliceColors[s.index % theme.sliceColors.length]);
    const textColor = (customColor || activePalette)
      ? getContrastColor(fillColor)
      : theme.sliceTextColors[s.index % theme.sliceTextColors.length];

    dctx.beginPath();
    dctx.moveTo(0, 0);
    dctx.arc(0, 0, wheelRadius, s.startAngle, s.endAngle);
    dctx.closePath();
    dctx.fillStyle = fillColor;
    dctx.fill();
    dctx.lineWidth = count >= 60 ? 0.8 : count >= 36 ? 1.2 : count >= 20 ? 1.8 : (theme.id === 'dopamine' || theme.id === 'memo' ? 4 : 3.5);
    dctx.strokeStyle = theme.dividerColor;
    dctx.stroke();

    dctx.save();
    dctx.rotate(s.midAngle);
    dctx.textAlign = 'right';
    dctx.textBaseline = 'middle';
    dctx.fillStyle = textColor;

    const baseFontSize =
      count <= 4 ? 36 : count <= 6 ? 32 : count <= 8 ? 28 : count <= 10 ? 24 : count <= 14 ? 21 : count <= 20 ? 18 : count <= 28 ? 15 : count <= 40 ? 13 : count <= 60 ? 11 : count <= 80 ? 9.5 : 8.5;
    const scaledFontSize = isSquare ? Math.max(7.5, Math.round(baseFontSize * 0.82 * 10) / 10) : baseFontSize;
    const emojiPart = state.showEmoji && s.item.emoji && count <= 28 ? `${s.item.emoji} ` : '';
    const fullLabel = `${emojiPart}${s.item.label || ''}`.trim();
    const textMaxW = wheelRadius * (count >= 16 ? 0.72 : 0.68);
    const rightX = wheelRadius - (count >= 40 ? 12 : count >= 16 ? 18 : 28);

    dctx.font = `700 ${scaledFontSize}px ${FONT_STACK}`;
    if (dctx.measureText(fullLabel).width <= textMaxW || count > 24) {
      dctx.fillText(truncateToWidth(dctx, fullLabel, textMaxW), rightX, 0.5);
    } else {
      const wrapSize = Math.max(10, Math.round(scaledFontSize * 0.86 * 10) / 10);
      dctx.font = `700 ${wrapSize}px ${FONT_STACK}`;
      const lines = splitIntoTwoLines(dctx, fullLabel, textMaxW);
      const lineHeight = wrapSize * 1.18;
      if (lines.length === 2) {
        dctx.fillText(lines[0], rightX, -lineHeight / 2);
        dctx.fillText(lines[1], rightX, lineHeight / 2);
      } else {
        dctx.fillText(lines[0], rightX, 0.5);
      }
    }
    dctx.restore();
  }

  // 3) 预烘焙前景固定层（中心按钮 + 固定指针）
  const fgCanvas = document.createElement('canvas');
  fgCanvas.width = width;
  fgCanvas.height = height;
  const fctx = fgCanvas.getContext('2d');
  fctx.scale(scale, scale);

  fctx.beginPath();
  fctx.arc(cx, wheelY + 6, hubR, 0, Math.PI * 2);
  fctx.fillStyle = 'rgba(0,0,0,0.12)';
  fctx.fill();
  fctx.beginPath();
  fctx.arc(cx, wheelY, hubR, 0, Math.PI * 2);
  fctx.fillStyle = state.hubBgColor || theme.hubBg;
  fctx.fill();
  fctx.lineWidth = 8;
  fctx.strokeStyle = theme.hubStroke;
  fctx.stroke();
  fctx.fillStyle = state.hubTextColor || theme.hubText;
  fctx.font = `900 ${isSquare ? 26 : 30}px ${FONT_STACK}`;
  fctx.textAlign = 'center';
  fctx.textBaseline = 'middle';
  fctx.fillText((state.hubText || '暂停').slice(0, 6), cx, wheelY + 1);

  fctx.save();
  fctx.translate(cx, wheelY - wheelRadius - 10);
  fctx.beginPath();
  fctx.moveTo(0, 48);
  fctx.lineTo(-26, -12);
  fctx.quadraticCurveTo(0, -28, 26, -12);
  fctx.closePath();
  fctx.fillStyle = state.pointerColor || theme.pointerColor;
  fctx.fill();
  fctx.lineWidth = 5;
  fctx.strokeStyle = '#FFFFFF';
  fctx.stroke();
  fctx.beginPath();
  fctx.arc(0, -4, 7, 0, Math.PI * 2);
  fctx.fillStyle = '#FFFFFF';
  fctx.fill();
  fctx.restore();

  const resY = subY + (subLines - 1) * 34 + (isSquare ? 46 : isTall ? 116 : 56);
  const baseResFontSize = isSquare ? 42 : isTall ? 62 : 54;
  const dotColor1 = state.rimDotColor1 || theme.pointerColor;
  const dotColor2 = state.rimDotColor2 || theme.hubBg;
  const halfDiscDraw = Math.ceil((wheelRadius + 8) * 2 * scale) / 2;
  const wheelCx = cx * scale;
  const wheelCy = wheelY * scale;
  const wheelClearR = (wheelRadius + rimWidth + 8) * scale;
  const resClearX = 40 * scale;
  const resClearY = (resY - baseResFontSize * 1.1) * scale;
  const resClearW = (W - 80) * scale;
  const resClearH = baseResFontSize * 2.2 * scale;
  let initialized = false;

  return function drawVideoFrame(targetCtx, rotation) {
    // 首次绘制整张静态背景；后续帧仅局部重绘「转盘圆形区」与「顶部大字区」，大幅降低 4K 填充耗时
    if (!initialized) {
      targetCtx.drawImage(bgCanvas, 0, 0);
      initialized = true;
    } else {
      targetCtx.save();
      targetCtx.beginPath();
      targetCtx.arc(wheelCx, wheelCy, wheelClearR, 0, Math.PI * 2);
      targetCtx.rect(resClearX, resClearY, resClearW, resClearH);
      targetCtx.clip();
      targetCtx.drawImage(bgCanvas, 0, 0);
      targetCtx.restore();
    }

    // 旋转预烘焙圆盘位图
    targetCtx.save();
    targetCtx.translate(wheelCx, wheelCy);
    targetCtx.rotate(rotation);
    targetCtx.drawImage(discCanvas, -halfDiscDraw, -halfDiscDraw, halfDiscDraw * 2, halfDiscDraw * 2);
    targetCtx.restore();

    // 外圈小圆点随转动轻微旋转
    if (state.showRimDots !== false) {
      targetCtx.save();
      targetCtx.scale(scale, scale);
      const dotCount = 16;
      for (let i = 0; i < dotCount; i++) {
        const a = (i / dotCount) * Math.PI * 2 + rotation * 0.15;
        const dx = cx + Math.cos(a) * (wheelRadius + rimWidth / 2);
        const dy = wheelY + Math.sin(a) * (wheelRadius + rimWidth / 2);
        targetCtx.beginPath();
        targetCtx.arc(dx, dy, 4.5, 0, Math.PI * 2);
        targetCtx.fillStyle = i % 2 === 0 ? dotColor1 : dotColor2;
        targetCtx.globalAlpha = 0.9;
        targetCtx.fill();
      }
      targetCtx.restore();
    }

    // 仅局部绘制中心按钮与指针区域（避免整屏绘制 fgCanvas）
    targetCtx.save();
    const hubDrawR = (hubR + 18) * scale;
    targetCtx.drawImage(
      fgCanvas,
      wheelCx - hubDrawR, wheelCy - hubDrawR, hubDrawR * 2, hubDrawR * 2,
      wheelCx - hubDrawR, wheelCy - hubDrawR, hubDrawR * 2, hubDrawR * 2
    );
    const ptrX = (cx - 42) * scale;
    const ptrY = (wheelY - wheelRadius - 48) * scale;
    const ptrW = 84 * scale;
    const ptrH = 104 * scale;
    targetCtx.drawImage(fgCanvas, ptrX, ptrY, ptrW, ptrH, ptrX, ptrY, ptrW, ptrH);
    targetCtx.restore();

    // 顶部实时大字结果行
    if (state.showTopResult !== false) {
      const hit = getWinningSlice(state.items, rotation);
      const activeItem = hit && hit.item;
      if (activeItem) {
        const resultText = `${state.showEmoji && activeItem.emoji ? activeItem.emoji + ' ' : ''}${activeItem.label || ''}`.trim();
        targetCtx.save();
        targetCtx.scale(scale, scale);
        targetCtx.textAlign = 'center';
        targetCtx.textBaseline = 'middle';
        targetCtx.fillStyle = theme.textPrimary;
        targetCtx.font = `900 ${baseResFontSize}px ${FONT_STACK}`;
        const resMaxW = W - 140;
        if (targetCtx.measureText(resultText).width <= resMaxW) {
          targetCtx.fillText(resultText, cx, resY);
        } else {
          const twoLineSize = Math.round(baseResFontSize * 0.72);
          targetCtx.font = `900 ${twoLineSize}px ${FONT_STACK}`;
          const resLines = splitIntoTwoLines(targetCtx, resultText, resMaxW);
          const resLH = twoLineSize * 1.15;
          const startY = resY - ((resLines.length - 1) * resLH) / 2;
          resLines.forEach((ln, i) => targetCtx.fillText(ln, cx, startY + i * resLH));
        }
        targetCtx.restore();
      }
    }
  };
}
