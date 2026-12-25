# 插件 API 快速参考

## 播放和队列

```ts
await api.playback.play()
await api.playback.seek(positionMs)
await api.queue.select(entryId)
```

## 歌词提供方

```ts
api.lyrics.registerProvider({
  id: "example-lyrics",
  async search(query, context) { return [] },
  async match(track, candidates, context) { return [] },
  async fetch(candidate, context) { return document },
})
```

歌词文档使用 `LyricDocument`。原文、译文、罗马音和逐词时间都属于 Model 字段。插件只负责获取和转换，AMLL、默认主题和其他播放器不需要知道歌词来源。

## UI 注册

[播放器 UI 接口](./player-ui.md) 包含音频可视化、MiniPlayer、全局主题的 Vue 调用方式和生命周期。

```ts
api.ui.registerTheme({ id, title, entry, requires: [] })
api.ui.registerPlayerMode({ id, title, entry, requires: [] })
api.ui.registerSettingsSection({ id, title, schema })
```

UI 注册在健康检查完成前只进入暂存区。Core 提交后才切换当前主题或播放器模式。设置页根组件始终属于 Core，插件只能追加设置区块。

## 权限

权限由 `plugin.json` 声明，由宿主在每次 API 调用前检查。常用权限包括 `playback.control`、`tracks.write`、`lyrics.provide`、`audio.analyze`、`graphics.webgl`、`storage.read`、`storage.write` 和 `network:<origin>`。
