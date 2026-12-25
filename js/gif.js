// 纯前端零依赖 GIF89a 动图编码器（简化高效调色板 + LZW 压缩）
// 用于直接导出小红书可发布的旋转转盘 GIF 动图，无需后端或外部 WASM

function quantizeFrame(rgba, maxColors = 128) {
  // 对像素颜色做 5-5-5 位降采样统计高频色，生成帧调色板（速度极快且对扁平插画/UI转盘色彩保真极高）
  const colorCounts = new Map();
  const totalPixels = rgba.length / 4;
  // 自适应采样步长，平衡速度与颜色覆盖
  const step = totalPixels > 250000 ? 4 : totalPixels > 100000 ? 2 : 1;

  for (let i = 0; i < rgba.length; i += 4 * step) {
    const r = rgba[i] & 0xf8;
    const g = rgba[i + 1] & 0xf8;
    const b = rgba[i + 2] & 0xf8;
    const key = (r << 16) | (g << 8) | b;
    colorCounts.set(key, (colorCounts.get(key) || 0) + 1);
  }

  const sorted = Array.from(colorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxColors);

  const palette = new Uint8Array(256 * 3);
  const actualCount = Math.max(2, sorted.length);
  const palList = [];

  for (let i = 0; i < sorted.length; i++) {
    const key = sorted[i][0];
    const r = (key >> 16) & 0xff;
    const g = (key >> 8) & 0xff;
    const b = key & 0xff;
    palette[i * 3] = r;
    palette[i * 3 + 1] = g;
    palette[i * 3 + 2] = b;
    palList.push([r, g, b]);
  }

  // 如果只有 1 种颜色，补一个占位色
  if (sorted.length < 2) {
    palList.push([255, 255, 255]);
    palette[3] = 255;
    palette[4] = 255;
    palette[5] = 255;
  }

  // 缓存最近邻映射，加速平面色块查找
  const cache = new Map();
  const indices = new Uint8Array(totalPixels);
  for (let p = 0; p < totalPixels; p++) {
    const i = p * 4;
    const r = rgba[i] & 0xf8;
    const g = rgba[i + 1] & 0xf8;
    const b = rgba[i + 2] & 0xf8;
    const key = (r << 16) | (g << 8) | b;
    let idx = cache.get(key);
    if (idx === undefined) {
      let bestDist = Infinity;
      let bestIdx = 0;
      for (let j = 0; j < palList.length; j++) {
        const pr = palList[j][0];
        const pg = palList[j][1];
        const pb = palList[j][2];
        const dr = r - pr;
        const dg = g - pg;
        const db = b - pb;
        const dist = dr * dr + dg * dg + db * db;
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = j;
          if (dist === 0) break;
        }
      }
      idx = bestIdx;
      cache.set(key, idx);
    }
    indices[p] = idx;
  }

  return { palette, indices, count: actualCount };
}

function lzwEncode(indices, minCodeSize = 8) {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  const maxCode = 4096;

  const out = [];
  let bitBuf = 0;
  let bitCount = 0;

  const writeBits = (code, size) => {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      out.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  const table = new Map();

  const resetTable = () => {
    table.clear();
    codeSize = minCodeSize + 1;
    nextCode = endCode + 1;
  };

  writeBits(clearCode, codeSize);
  let prefix = indices[0];

  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const hit = table.get(key);
    if (hit !== undefined) {
      prefix = hit;
    } else {
      writeBits(prefix, codeSize);
      if (nextCode < maxCode) {
        table.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) {
          codeSize++;
        }
      } else {
        writeBits(clearCode, codeSize);
        resetTable();
      }
      prefix = k;
    }
  }

  writeBits(prefix, codeSize);
  writeBits(endCode, codeSize);
  if (bitCount > 0) {
    out.push(bitBuf & 0xff);
  }
  return out;
}

class ByteWriter {
  constructor() {
    this.chunks = [];
  }
  byte(v) {
    this.chunks.push(v & 0xff);
  }
  bytes(arr) {
    for (let i = 0; i < arr.length; i++) {
      this.chunks.push(arr[i] & 0xff);
    }
  }
  short(v) {
    this.chunks.push(v & 0xff, (v >> 8) & 0xff);
  }
  str(s) {
    for (let i = 0; i < s.length; i++) {
      this.chunks.push(s.charCodeAt(i) & 0xff);
    }
  }
  subBlocks(data) {
    for (let i = 0; i < data.length; i += 255) {
      const len = Math.min(255, data.length - i);
      this.byte(len);
      for (let j = 0; j < len; j++) {
        this.byte(data[i + j]);
      }
    }
    this.byte(0); // block terminator
  }
  toBlob() {
    return new Blob([new Uint8Array(this.chunks)], { type: 'image/gif' });
  }
}

/**
 * 将一组 Canvas 帧编码为循环播放的 GIF Blob
 * @param {Array<{imageData: ImageData, delayCs: number}>} frames delayCs 单位为 10ms（百分之一秒）
 * @param {number} width
 * @param {number} height
 * @param {function} onProgress 可选进度回调 (0..1)
 */
export async function encodeGIF(frames, width, height, onProgress) {
  const writer = new ByteWriter();

  // Header
  writer.str('GIF89a');
  // Logical Screen Descriptor
  writer.short(width);
  writer.short(height);
  writer.byte(0x70); // 无全局调色板，使用每帧局部调色板
  writer.byte(0x00); // background color index
  writer.byte(0x00); // pixel aspect ratio

  // Netscape 2.0 Application Extension (无限循环)
  writer.bytes([0x21, 0xff, 0x0b]);
  writer.str('NETSCAPE2.0');
  writer.bytes([0x03, 0x01, 0x00, 0x00, 0x00]);

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const { palette, indices } = quantizeFrame(frame.imageData.data, 128);

    // Graphic Control Extension
    writer.bytes([0x21, 0xf9, 0x04, 0x04]); // disposal method = 1 (do not dispose)
    writer.short(Math.max(2, frame.delayCs)); // 延迟（单位 10ms）
    writer.byte(0x00); // transparent color index
    writer.byte(0x00);

    // Image Descriptor
    writer.byte(0x2c);
    writer.short(0);
    writer.short(0);
    writer.short(width);
    writer.short(height);
    writer.byte(0x87); // Local Color Table Flag = 1, Size = 2^(7+1) = 256

    // Local Color Table (256 * 3 bytes)
    writer.bytes(palette);

    // Image Data (LZW)
    const minCodeSize = 8;
    writer.byte(minCodeSize);
    const compressed = lzwEncode(indices, minCodeSize);
    writer.subBlocks(compressed);

    if (onProgress) onProgress((i + 1) / frames.length);
    // 让出主线程，避免界面卡死
    await new Promise((r) => setTimeout(r, 0));
  }

  // Trailer
  writer.byte(0x3b);
  return writer.toBlob();
}
