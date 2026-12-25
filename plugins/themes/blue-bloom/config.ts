/**
 * Blue-Bloom 主题可调配置
 * 蓝花回声视觉主题，强调玻璃质感和细线波形
 */
export const blueBlooomThemeConfig = {
  id: 'blue-bloom',
  name: '蓝花回声',
  version: '1.0.0',

  /**
   * Blue-Bloom 特定的可调配置项
   * 包括背景参数和封面显示选项
   */
  /** 
  adjustableSettings: [
    {
      key: 'backgroundBlur',
      label: '背景模糊度',
      type: 'slider',
      min: 0,
      max: 48,
      step: 1,
      default: 24,
      help: '调整背景图片的模糊程度。蓝花回声建议使用 20-28。',
    },
    {
      key: 'backgroundBrightness',
      label: '背景亮度',
      type: 'slider',
      min: 0.35,
      max: 1.2,
      step: 0.01,
      default: 0.82,
      help: '调整背景的亮度倍数，推荐 0.75-0.9 保持柔和。',
    },
    {
      key: 'backgroundOpacity',
      label: '背景透明度',
      type: 'slider',
      min: 0.15,
      max: 1,
      step: 0.01,
      default: 0.86,
      help: '调整背景层的透明度，较高值让播放器更沉浸。',
    },
    {
      key: 'albumFrameStyle',
      label: '胶片显示',
      type: 'radio',
      options: [
        {
          value: 'filmstrip',
          label: '完整胶片',
          description: '显示胶片式边框和上下打孔',
        },
        {
          value: 'clean',
          label: '仅显示封面',
          description: '隐藏胶片边框，突出专辑图像',
        },
        {
          value: 'hidden',
          label: '隐藏',
          description: '不显示任何图像',
        },
      ],
      default: 'filmstrip',
    },
    {
      key: 'albumFrameSize',
      label: '封面大小',
      type: 'slider',
      min: 0.5,
      max: 1.5,
      step: 0.1,
      default: 1.0,
      help: '调整右侧胶片/封面区域的尺寸。',
    },
    {
      key: 'albumAutoColor',
      label: '从封面自动取色',
      type: 'boolean',
      default: true,
      help: '每首歌都从封面中提取主色调，自动调整背景色调。',
    },
  ],
  */
  /**
   * Blue-Bloom 主题的默认主题级别配置
   * 偏向更柔和的视觉效果
   */
  themeOverrides: {
    backgroundBlur: 28,
    backgroundBrightness: 0.78,
    backgroundOpacity: 0.88,
    albumFrameStyle: 'filmstrip',
    albumFrameSize: 1.0,
    albumAutoColor: false,
  },
};

export default blueBlooomThemeConfig;
