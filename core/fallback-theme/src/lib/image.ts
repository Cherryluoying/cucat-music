import { Vibrant } from 'node-vibrant/browser';

export async function imageData(file, maxSize = 1200) {
  if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('请选择 5 MB 以内的 JPG、PNG 或 WebP');
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', .88);
  } finally {
    bitmap.close();
  }
}

// Build once per cover rather than applying a live fullscreen blur on WebKit.
export async function blurredCover(url) {
  return new Promise(resolve => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => resolve('');
    image.onload = () => {
      try {
        const side = Math.min(image.naturalWidth, image.naturalHeight);
        const sx = (image.naturalWidth - side) / 2;
        const sy = (image.naturalHeight - side) / 2;

        // Multi-step bilinear downscale + upscale produces a smooth Gaussian-like
        // blur on every WebKit version (even where ctx.filter is unsupported).
        const tiny = document.createElement('canvas');
        tiny.width = tiny.height = 16;
        const tinyCtx = tiny.getContext('2d');
        tinyCtx.imageSmoothingEnabled = true;
        tinyCtx.drawImage(image, sx, sy, side, side, 0, 0, 16, 16);

        const mid = document.createElement('canvas');
        mid.width = mid.height = 48;
        const midCtx = mid.getContext('2d');
        midCtx.imageSmoothingEnabled = true;
        midCtx.drawImage(tiny, -4, -4, 24, 24);

        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 512;
        const context = canvas.getContext('2d');
        context.imageSmoothingEnabled = true;
        if ('filter' in context) {
          context.filter = 'blur(18px)';
        }
        context.drawImage(mid, -51, -51, 614, 614);
        resolve(canvas.toDataURL('image/jpeg', .88));
      } catch {
        resolve('');
      }
    };
    image.src = url;
  });
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > .5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return [h * 360, s * 100, l * 100];
}

function fallbackCoverColor() {
  const hue = 210;
  const saturation = 36;
  const lightness = 30;
  return { hue, saturation, lightness, css: `hsl(${hue} ${saturation}% ${lightness}%)` };
}

/**
 * 从封面提取主色调。
 * 按色相分桶统计封面像素，保留大面积低饱和背景并限制高饱和小区域的影响。
 * 若封面跨域无法读取像素，则使用 node-vibrant 提取主题色。
 * @param {string} url 封面地址
 * @returns {Promise<{hue:number,saturation:number,lightness:number,css:string}|null>}
 */
export async function coverAccentColor(url) {
  if (!url) return null;
  const sampled = await sampleCoverAccentColor(url);
  if (sampled) return sampled;
  try {
    const palette = await Vibrant.from(url).getPalette();
    const swatches = Object.values(palette)
      .filter(Boolean)
      .map((swatch) => ({ swatch, hsl: swatch.getHsl() }))
      .filter(({ hsl }) => hsl[1] >= 0.08 && hsl[2] >= 0.08 && hsl[2] <= 0.92)
      .sort((a, b) =>
        (b.swatch.population || 0) * (0.3 + Math.min(0.45, b.hsl[1])) -
        (a.swatch.population || 0) * (0.3 + Math.min(0.45, a.hsl[1]))
      );
    const selected = swatches[0];
    if (!selected) return fallbackCoverColor();
    const hue = Math.round(selected.hsl[0] * 360);
    const saturation = Math.round(Math.max(16, Math.min(36, selected.hsl[1] * 100)));
    const lightness = Math.round(Math.max(26, Math.min(46, selected.hsl[2] * 100)));
    return { hue, saturation, lightness, css: `hsl(${hue} ${saturation}% ${lightness}%)` };
  } catch {
    return fallbackCoverColor();
  }
}

async function sampleCoverAccentColor(url) {
  if (!url) return null;
  return new Promise(resolve => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => resolve(null);
    image.onload = () => {
      try {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        canvas.getContext('2d').drawImage(image, 0, 0, size, size);
        const { data } = canvas.getContext('2d').getImageData(0, 0, size, size);
        const buckets = new Map();
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
          if (l < 8 || l > 92 || s < 3) continue;
          // Treat gray walls and other broad neutral areas as one population.
          // Their RGB channels can produce an arbitrary hue from camera noise.
          const neutral = s < 18;
          const key = neutral ? "neutral" : `hue:${Math.round(h / 18)}`;
          const bucket = buckets.get(key);
          const weight = neutral ? 1 : 0.2 + Math.min(s, 70) / 100;
          if (bucket) {
            bucket.weight += weight;
            bucket.h += h * weight;
            bucket.s += s * weight;
            bucket.l += l * weight;
          } else {
            buckets.set(key, {
              neutral,
              weight,
              h: h * weight,
              s: s * weight,
              l: l * weight,
            });
          }
        }
        if (!buckets.size) return resolve(null);
        const best = [...buckets.values()].sort((a, b) => b.weight - a.weight)[0];
        const hue = best.neutral ? 210 : Math.round(best.h / best.weight);
        // 收束到适合做背景的区间：中等饱和度、偏暗亮度
        const saturation = best.neutral
          ? 22
          : Math.round(Math.max(18, Math.min(36, best.s / best.weight)));
        const lightness = Math.round(Math.max(26, Math.min(46, best.l / best.weight)));
        resolve({ hue, saturation, lightness, css: `hsl(${hue} ${saturation}% ${lightness}%)` });
      } catch {
        resolve(null);
      }
    };
    image.src = url;
  });
}
