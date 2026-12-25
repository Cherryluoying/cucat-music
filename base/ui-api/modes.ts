import type { AudioVisualizationModeId } from "./index.ts";

export const visualizationSetting = {
  key: 'visualizationType',
  label: '音频可视化',
  type: 'radio',
  options: [
    { value: 'none', label: '不显示', description: '隐藏音频可视化' },
    { value: 'pulse', label: '简化抖动', description: '贴中线快速抖动，信息量最小' },
    { value: 'wave', label: '细线波形', description: '轻盈的包络波形，随低频起伏' },
    { value: 'mirror', label: '镜像频谱', description: '围绕中线显示对称频谱柱' },
    { value: 'spectrum', label: '柱状频谱', description: '底栏柱状条，直观呈现频段能量' },
    { value: 'envelope', label: '频谱包络', description: '用平滑曲线显示整体频段能量' },
    { value: 'envelope-upper', label: '上沿填充', description: '频谱能量填充在可视化区域上半部' },
    { value: 'envelope-lower', label: '下沿填充', description: '频谱能量填充在可视化区域下半部' },
    { value: 'wave-line', label: '示波器', description: '显示实时音频采样波形' },
    { value: 'spectrum-horizontal', label: '横向频谱', description: '各频段从左向右展开' },
    { value: 'spectrum-dots', label: '点阵频谱', description: '用点阵显示频段能量' },
    { value: 'spectrum-ring', label: '环形频谱', description: '沿圆周排列频谱柱' },
    { value: 'envelope-fill', label: '双向包络', description: '围绕中线对称填充' },
    { value: 'envelope-outline', label: '双线包络', description: '只显示上下两条轮廓线' },
  ],
  default: 'none',
};

const legacy: Record<string,AudioVisualizationModeId> = {
  wave: "wave-packet", line: "wave-line", pulse: "wave-pulse", mirror: "spectrum-mirror",
  spectrum: "spectrum-bars", envelope: "envelope-stroke",
};
export function visualizationMode(value: string): AudioVisualizationModeId {
  if (Object.hasOwn(legacy,value)) return legacy[value];
  return value as AudioVisualizationModeId;
}
