export const appearanceDefaults = Object.freeze({
  // 歌词外观
  fontSize: 28,
  otherFontSize: 20,
  currentWeight: 700,
  otherWeight: 400,
  letterSpacing: 0,
  lineSpacing: 24,
  translationSpacing: 6,
  translationSizePercent: 80,
  fullScreenPaddingPercent: 24,
  // 全屏（沉浸模式）单独的字号，退出全屏后回到上面的普通页字号
  immersiveFontSize: 28,
  immersiveOtherFontSize: 20,
  defaultFont: 'oppo',
  offset: 0,
});

/**
 * 主题级别配置
 * 不同主题可定义不同的默认值，用户可在主题选中后调整
 */
export const themeDefaults = Object.freeze({
  // 背景视觉
  backgroundBlur: 24,
  backgroundBrightness: 0.82,
  backgroundOpacity: 0.86,

  // 封面区域（胶片）配置
  albumFrameStyle: 'filmstrip', // 'filmstrip' | 'clean' | 'hidden'
  albumFrameSize: 1.0, // 0.5 ~ 1.5 缩放比例

  // 颜色
  albumAutoColor: true, // 从封面主色自动调整背景/主题颜色
});
export const appearanceFields = [
  ['fontSize', '当前歌词字号（px）', 12, 72, 1],
  ['otherFontSize', '其他歌词字号（px）', 12, 72, 1],
  ['immersiveFontSize', '全屏当前歌词字号（px）', 12, 120, 1],
  ['immersiveOtherFontSize', '全屏其他歌词字号（px）', 12, 120, 1],
  ['currentWeight', '当前句字重', 400, 800, 100],
  ['otherWeight', '其他句字重', 400, 800, 100],
  ['letterSpacing', '字间距（px）', 0, 8, .5],
  ['lineSpacing', '句间距（px）', 0, 64, 2],
  ['translationSpacing', '译文间距（px）', 0, 24, 1],
  ['translationSizePercent', '译文字号（%）', 60, 100, 5],
  ['fullScreenPaddingPercent', '全屏上下留白（%）', 5, 40, 1],
  ['offset', '歌词提前（秒）', -30, 30, .1],
];
export function validateAppearance(input) {
  const result = {
    ...appearanceDefaults
  };
  for (const [key, label, min, max] of appearanceFields) {
    const value = input[key] ?? result[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error(`${label}应为 ${min}–${max}`);
    if (key.endsWith('Weight') && ![400, 500, 600, 700, 800].includes(value)) throw new Error('字重应为 400、500、600、700 或 800');
    result[key] = value;
  }
  return result;
}