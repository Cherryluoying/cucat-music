# CucatMusic 运行时 API

## 分层边界

| 层 | 责任 | 可以依赖 |
| --- | --- | --- |
| Core | 播放状态、队列、歌词调度、默认 UI、HTTP、插件生命周期和回退 | Base、Model、Data、Shared、Assets |
| Base | 插件稳定 ABI、权限门面、主题和播放器注册接口 | Model、Shared |
| Model | 可序列化 DTO、枚举、错误和事件合同 | 无运行时依赖 |
| Data | SQLite、仓储、缓存、迁移和外部存储 | Model、Shared |
| Shared | 音频、Pixi、Three.js、校验和通用样式 | 无 Core 依赖 |
| Plugins | 可选主题、播放器模式、歌词和音乐源 | Base、Model、Shared、Assets |

插件不能导入 `core`、`data`、其他插件源码或应用内部路径。Model 不保存 Vue、DOM、数据库、Pixi 或 Three.js 实例。

## ABI v1

插件入口导出一个 `PluginDefinition`。

```ts
export default {
  manifest,
  async activate(api, context) {
    const registration = api.lyrics.registerProvider(provider)
    return {
      async healthCheck() {},
      async deactivate() { registration.dispose() },
    }
  },
}
```

`PluginApi` 提供播放、队列、曲目、歌词、音乐源、事件、设置、存储、UI、网络、音频和日志门面。插件必须通过这些门面修改状态，不能直接写数据库或访问 Core 私有对象。

RPC 只传 JSON DTO。请求包含 `apiVersion`、`requestId`、`method` 和 `payload`。响应必须带同一个 `requestId`。消息大小、权限、超时和取消由宿主校验。

## 歌词提供方

Core 的 `LyricsService` 会按优先级调用多个提供方，执行搜索、匹配和获取。某个提供方失败只会移除当前候选，不会中断播放。返回结果必须通过时间轴校验，行时间和逐词时间都必须单调递增，结束时间不能早于开始时间。

## 音频和 3D

音频帧通过 `base/audio-api` 传递，主题不得直接持有 Core 的 `AudioContext`。Three.js 主题使用 `shared/three/runtime.ts`，初始化时优先 WebGL2。上下文不支持或创建失败时由宿主卸载主题并回到 Core 默认主题。
