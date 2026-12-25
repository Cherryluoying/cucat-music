export const appleMusicThemeConfig = {
  adjustableSettings: [
    {
      key: "enableSpring",
      label: "弹簧动画",
      type: "boolean",
      default: true,
      description: "启用物理弹簧算法实现歌词动画效果",
    },
    {
      key: "enableBlur",
      label: "模糊效果",
      type: "boolean",
      default: true,
      description: "启用歌词行的模糊效果",
    },
    {
      key: "wordFadeWidth",
      label: "渐变宽度",
      type: "number",
      default: 0.5,
      min: 0.1,
      max: 2,
      step: 0.1,
      description: "文字动画的渐变宽度（字体大小的倍数）",
    },
    {
      key: "backgroundFPS",
      label: "背景帧率",
      type: "number",
      default: 60,
      min: 15,
      max: 60,
      step: 5,
      description: "流体背景动画的帧率",
    },
    {
      key: "enableAudioAnalysis",
      label: "背景音频响应",
      type: "boolean",
      default: false,
      description: "开启后使用服务器流分析音频，让动态背景随音乐变化",
    },
  ],
  themeOverrides: {},
};

export default appleMusicThemeConfig;
