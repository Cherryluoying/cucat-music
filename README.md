# CucatMusic

CucatMusic 是从 `music_web_gateway` 迁移而来的新架构版本，使用 Vue 3、TypeScript 和 SCSS。Core 保留播放状态、默认主题、默认播放器、MiniPlayer、设置页和恢复入口，插件通过 Base SDK 与 Model DTO 扩展主题、播放器模式、歌词提供方和可视化。

> [!IMPORTANT]
> 当前版本处于持续迁移与开发阶段

## 开发

```powershell
npm install
npm run dev
```

服务端默认监听 `3210`，Vite 默认监听 `5173`。生产构建会把播放器和管理端分别输出到 `dist/player` 与 `dist/admin`。

开发模式下无需入口 key，直接访问 `http://localhost:5173/manage`。首次启动会进入管理员账户初始化页，创建密码后登录。服务设置和加密凭据统一保存在 `data/tracks.sqlite` 与 `gateway-state/config-encryption.key`，之后都从后台管理。应用不读取 `.env` 作为配置来源。Docker 只需持久化 `data` 和 `gateway-state` 两个卷。

## 管理音乐库

在 `/manage` 登录后，桌面端使用左侧导航，窄屏使用顶部下拉框。用户、歌曲、歌词、评论、文章、歌单、日推歌单、日推排期、轮播图和排行榜各有独立入口。操作说明和发布规则见[后台内容管理](./docs/management.md)。

## 目录

- `core` 内置服务、播放核心、默认 UI、设置页和生命周期管理
- `base` 插件稳定 ABI
- `model` 可序列化领域模型
- `data` SQLite、仓储、缓存和存储适配器
- `shared` 音频、Pixi、Three.js、校验和玻璃拟态样式
- `assets` 字体、图标和回退资源
- `plugins` 主题、播放器模式和插件版本目录

架构、ABI、权限、热加载和 Three.js 约束见 [`docs/README.cn.md`](./docs/README.cn.md)。

插件运行时仍在分阶段接入。当前完成项和未接通项见[`架构迁移状态`](./docs/implementation-status.md)。

默认主题使用 Interact.js 处理触摸滑动，默认 MiniPlayer 使用 SCSS 实现玻璃层。Three.js 是可选能力，主题初始化失败时回到 Core 内置主题。
