import { visualizationSetting } from "../../../base/ui-api/modes.ts";
/**
 * 默认主题可调配置
 * 定义了用户在选中该主题后可以调整的所有参数
 */
export const defaultThemeConfig = {
  id: 'default',
  name: '默认',
  version: '1.0.0',

  /**
   * 可调配置项列表
   * 每项定义：key、标签、类型、范围/选项、默认值
   */
  adjustableSettings: [
    {
      key: 'backgroundBlur',
      label: '背景模糊度',
      type: 'slider',
      min: 0,
      max: 48,
      step: 1,
      default: 24,
      help: '调整背景图片的模糊程度，单位为像素。',
    },
    {
      key: 'backgroundBrightness',
      label: '背景亮度',
      type: 'slider',
      min: 0.35,
      max: 1.2,
      step: 0.01,
      default: 0.82,
      help: '调整背景的亮度倍数，0.35 最暗，1.2 最亮。',
    },
    {
      key: 'backgroundOpacity',
      label: '背景不透明度',
      type: 'slider',
      min: 0.15,
      max: 1,
      step: 0.01,
      default: 0.86,
      help: '调整背景层的不透明度，0 为完全透明，1 为完全不透明。',
    },
    {
      key: 'backgroundColor',
      label: '背景颜色',
      type: 'color',
      default: '#0b1727',
      help: '背景的底色。开启“从封面自动取色”时，这个颜色会被自动替换。',
    },
    {
      key: 'albumFrameStyle',
      label: '封面区域',
      type: 'radio',
      options: [
        {
          value: 'filmstrip',
          label: '胶片效果',
          description: '显示胶片式边框和打孔设计',
        },
        {
          value: 'clean',
          label: '仅显示封面',
          description: '隐藏胶片边框，只显示专辑封面',
        },
        {
          value: 'hidden',
          label: '隐藏封面',
          description: '不显示任何专辑封面',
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
      help: '调整专辑封面/胶片的显示尺寸，1.0 为标准大小。',
    },
    {
      key: 'lyricOffsetX',
      label: '歌词左右位置',
      type: 'slider',
      min: -35,
      max: 35,
      step: 1,
      default: 0,
      help: '调整歌词区域整体的左右偏移，负值向左，正值向右（相对宽度的百分比）。',
    },
    {
      key: 'coverOffsetX',
      label: '封面左右位置',
      type: 'slider',
      min: -35,
      max: 35,
      step: 1,
      default: 0,
      help: '调整封面区域的左右偏移。',
    },
    visualizationSetting,
    {
      key: 'albumAutoColor',
      label: '从封面自动取色',
      type: 'boolean',
      default: true,
      help: '为每首歌从封面中提取主色调，自动调整背景颜色，让每首歌的视觉独特。',
    },
    {
      key: 'experimentalLyricAnimation',
      label: '尝鲜设计：新版歌词动画',
      type: 'boolean',
      default: false,
      help: '启用逐字高亮和新版歌词切换动画。',
    },
    {
      key: 'lyricBlur',
      label: '歌词模糊效果',
      type: 'boolean',
      default: false,
      help: '启用 AMLL 对非当前歌词的模糊效果。',
    },
  ],

  /**
   * 主题应用时的默认主题级别配置
   * 覆盖 themeDefaults
   */
  themeOverrides: {
    backgroundBlur: 24,
    backgroundBrightness: 0.82,
    backgroundOpacity: 0.86,
    backgroundColor: '#0b1727',
    albumFrameStyle: 'filmstrip',
    albumFrameSize: 1.0,
    coverOffsetX: 0,
    lyricOffsetX: 0,
    visualizationType: 'none',
    albumAutoColor: true,
    experimentalLyricAnimation: true,
    lyricBlur: false,
  },
};

export default defaultThemeConfig;
