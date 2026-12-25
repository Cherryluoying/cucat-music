# 播放器 UI 扩展

打开播放器右上角的设置，选择「主题」。全局主题控制曲库、队列、弹窗和播放器公共控件的配色。默认歌词页另有迷你播放器和音频可视化选项。三项偏好保存在当前浏览器。可视化初始值为「不显示」。Blue Bloom、情书和 Apple Music 保留各自的布局。控制台与恢复页没有这些注入项和样式。

## 在 Vue 主题中直接复用

以下相对路径以项目根目录为基准。组件接收宿主提供的分析帧，插件不需要自己创建 AudioContext 或接管音频元素。

```vue
<script setup lang="ts">
import AudioVisualizer from "./base/ui-api/AudioVisualizer.vue"
import { usePlayerUi } from "./base/ui-api/vue.ts"
import type { AudioVisualizationFrame, MiniPlayerContext } from "./base/sdk/index.ts"

defineProps<{ frame: AudioVisualizationFrame; state: MiniPlayerContext }>()
const emit = defineEmits<{ toggle: [], seek: [positionMs: number] }>()
const { MiniPlayer } = usePlayerUi()
</script>

<template>
  <AudioVisualizer mode="spectrum-dots" :values="frame.spectrum"
    :playing="frame.playing" :height="64" :bar-count="36" color="#69cdb0" />
  <MiniPlayer :current="state.track && {
      title: state.track.title, artist: state.track.artists.join(' / '),
      coverUrl: state.track.artwork?.url
    }"
    :queue="state.queue.entries" :playing="state.playback.status === 'playing'"
    :position="state.playback.positionMs / 1000" :duration="(state.playback.durationMs || 0) / 1000"
    @toggle="emit('toggle')" @seek="emit('seek', Math.round($event * 1000))" />
</template>
```

`usePlayerUi()` 在播放器 Vue 根组件的子树内调用。这里的 MiniPlayer 是 Core 视图。它还会发出 `previous`、`next`、`volume-change`、`queue-toggle`、`cycle-mode`、`open-track`、`favorite`、`immersive` 等事件。主题应把所需事件接回宿主。视图的时间单位为秒，Base 播放协议为毫秒。音量范围为 0 到 1。

## TypeScript 可视化

```ts
import { PixiAudioVisualizer, type AudioVisualizationFrame } from "./base/sdk/index.ts"

async function attach(host: HTMLElement, frame: AudioVisualizationFrame) {
  const view = await new PixiAudioVisualizer().create(host, {
    mode: "spectrum-bars", color: "#77ceef", barCount: 48
  })
  view.resize(host.clientWidth, host.clientHeight, window.devicePixelRatio)
  view.update(frame)
  return view
}
```

每个实例独立维护平滑数据。每次收到新帧调用 `update`，切换模式或颜色后调用 `configure?.(options)` 并送入下一帧。尺寸用 CSS 像素，宿主卸载时调用 `dispose()`。Vue 组件自动处理尺寸、配置变化和卸载。GPU 使用 PixiJS 8、WebGL2、GLSL ES 3.00 和单通道纹理。初始化失败或上下文丢失会切到 Canvas 2D，重新挂载时重试 WebGL2。

帧包含 `timestamp`（毫秒）、`playing`、`progress`（0 到 1）、`rms`、`spectrum` 以及可选的 `timeDomain`。两组数据均为 0 到 255 的 Float32Array，时域静音值为 128。示波器应传入 `timeDomain`。宿主复用采样缓冲区，跨帧保留数据时先复制。

| 模式 ID | 效果 |
| --- | --- |
| `wave-line`、`wave-packet`、`wave-pulse` | 示波器、细线波形、中线脉冲 |
| `spectrum-bars`、`spectrum-horizontal`、`spectrum-mirror` | 竖柱、横柱、镜像柱 |
| `spectrum-dots`、`spectrum-ring` | 点阵、环形 |
| `envelope-fill`、`envelope-upper`、`envelope-lower` | 对称填充、上沿填充、下沿填充 |
| `envelope-stroke`、`envelope-outline` | 单线轮廓、双线轮廓 |

## 注册扩展

`base/sdk` 导出 `AudioVisualizerBase`、`MiniPlayerBase` 和 `GlobalThemeBase`。已有 Vue 组件可以用 `VueMiniPlayer` 适配，它会收到 `state`、`api`、`plugin` 三个属性。自定义 MiniPlayer 根据 `state.playback`、`state.queue`、`state.track`、`state.compact` 和 `state.fullscreen` 更新，播放操作通过授权的 `api.playback` 调用。

```ts
import { GlobalThemeBase, type PluginApi, type PluginContext } from "./base/sdk/index.ts"
import { usePlayerUi, VueMiniPlayer } from "./base/ui-api/vue.ts"
import MyMini from "./MyMini.vue"

// 在受信任的播放器 Vue 组件 setup 中使用宿主传入的 API 和上下文
function register(api: PluginApi, context: PluginContext) {
  const ui = usePlayerUi().services(api, context)
  const theme = ui.registerGlobalTheme(new GlobalThemeBase("demo.mint", "薄荷", {
    colorScheme: "dark",
    variables: { "--cucat-accent": "#67ddc2", "--cucat-surface": "#142b2b" }
  }))
  const mini = ui.registerMiniPlayer(new VueMiniPlayer("demo.mini", "简洁播放器", MyMini))
  return () => { mini.dispose(); theme.dispose() }
}
```

自定义渲染器继承 `AudioVisualizerBase`，声明 `id`、`title`、`engine`、`modes`，通过 `ui.registerAudioVisualizer(instance)` 注册。实现 `create(host, options, api, context)` 并返回包含 `update`、`resize`、`dispose` 的对象。未实现 `configure` 时切换配置会重新挂载。渲染器不支持当前模式时使用 Core 渲染器。

注册权限见 [ABI](./plugin-abi.md)。注册返回的句柄可重复撤销，宿主取消 `context.signal` 也会撤销注册。内置 ID 为 `core.pixi-webgl2`、`core.glass`、`core.dock` 和 `cucat.default`、`cucat.pearl`、`cucat.ink`。重复 ID 会被拒绝。全局主题只映射播放器根节点上的 `--cucat-*` 变量，支持 `surface`、`surface-raised`、`text`、`text-muted`、`accent`、`radius`、`glass-blur`。

上述注册适用于同一浏览器运行时的可信代码。已有插件会话可以把这三个方法绑定到 `api.ui`。后台安装包的自动激活、隔离 iframe 和跨进程 UI 注册仍受 [迁移状态](./implementation-status.md) 中的限制。不要通过 RPC 传递 Vue 组件、DOM 或 WebGL 对象。

## 验证

运行 `npm run test:player-ui`。执行 `npm run build` 后可用 `npm run test:player-ui -- --built` 追加发布产物检查。测试默认使用无头 Edge 和 SwiftShader，可用 `PW_CHANNEL` 指定已安装的 Chromium 浏览器通道。测试使用模拟曲目与合成频谱，检查两种渲染路径的像素、设置恢复、撤销、MiniPlayer 回退、内置主题与控制台隔离。
## 目录

音频分析、采样、频谱算法、PixiJS WebGL2 渲染器以及 Vue 可视化组件位于 `shared/audio`。Core 只负责注册内置实现，默认主题通过共享组件调用。`core/fallback-theme` 不再持有音频可视化或音频分析私有副本。
