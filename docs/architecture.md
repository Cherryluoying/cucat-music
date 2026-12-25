# 架构总览

## 分层

```text
core
 ├── base
 ├── model
 ├── data
 └── shared

plugins
 ├── 依赖 base
 ├── 依赖 model
 └── 依赖 shared

assets
 └── 由 core 和 plugins 读取
```

禁止出现以下依赖：

```text
base -> core
model -> core
data -> plugins
core -> 某个具体插件
```

推荐目录：

```text
core/
  server/                 # Core 服务和管理 API
  player/                 # 播放状态、队列和音频控制
  fallback-theme/         # 编译内置的默认主题和默认歌词页
  fallback-player/        # 编译内置的默认播放器和 MiniPlayer
  settings/               # Core 设置页、插件管理页和恢复入口
  lifecycle/              # 插件生命周期和故障回退

base/
  sdk/                    # 插件唯一依赖的稳定 ABI
  theme-api/
  player-api/
  lyric-api/
  audio-api/
  settings-api/

model/
  track/                  # TrackDto、曲目查询和来源引用
  lyric/                  # LyricDocument、时间轴和逐词数据
  playlist/
  playback/
  user/                   # 用户资料、角色、状态和认证会话 DTO
  community/              # 评论、回复目标和表情包 DTO
  storage/                # 可替换存储协议描述和能力 DTO
  plugin/                 # 清单、权限和事件 DTO

data/
  repositories/
  identity/               # Core 用户与会话仓储
  community/              # 评论和表情包仓储
  sqlite/
  migrations/
  cache/
  storage-adapters/

shared/
  audio/
  image/
  lyrics/
  validation/
  events/
  pixi/
  three/

assets/
  fonts/
  icons/
  images/
  fallback/

plugins/
  installed/              # 不可变版本目录
  builtin/                # 随发行版提供的可选扩展，不包含 Core 兜底 UI
  registry.json            # 当前活动版本指针
```

## Core 职责

Core 持有播放状态和队列的唯一权威副本，负责音频控制、歌词加载、默认主题、默认播放器、HTTP 服务、插件生命周期、权限和故障降级。

默认主题、默认歌词页、默认 MiniPlayer、播放控制、Core 设置页、插件管理页和恢复入口都编译在 Core 内。它们不通过 `plugins/installed` 加载，不依赖插件缓存，也不能被插件卸载。插件可以在健康检查通过后接管当前主题或播放器模式，但 Core 始终保留可以直接挂载的默认实现。

Core 启动时先创建播放状态和默认 UI，再异步发现插件。插件扫描失败、插件目录损坏、插件超时或插件 UI 抛错时，Core 继续播放并切回内置 UI。恢复入口必须在插件加载前可达，例如 `/manage/recovery`。

播放器入口由 `bootstrap/player-main.ts` 组合。它先引用 Core fallback，再尝试加载发行版内置可选主题注册表。注册表模块加载或初始化失败时，组合层注入 `core/player/theme-registry.ts` 并挂载默认主题。Core fallback 自身不导入 `plugins` 目录。

当前 `plugins/themes` 仍参与 Vite 发行构建，因此它们属于内置可选扩展。该隔离只处理浏览器运行时的模块加载失败，不能隔离构建期语法错误，也不等同于外部插件包的动态热加载。

## Base、Model 和 Data

`model` 只定义领域 DTO、枚举、版本和校验规则。它不持有数据库连接、Vue 实例、DOM 节点、音频元素、Pixi 对象、Three.js 对象或可变全局单例。

`base` 面向插件开发者，提供带权限检查的操作 API。插件通过 Base 请求播放、查询曲目、读取歌词、注册提供方、订阅事件或挂载 UI。插件不直接修改 Core 状态。

`data` 实现仓储、SQLite、迁移、缓存和存储适配器。Core 使用 Data 保存权威状态，插件只能使用带插件 ID 命名空间的存储门面。

存储协议扩展属于 Model/Base 边界。存储插件声明 `StorageProtocolDescriptor` 和能力，再通过 Base 注册适配器。Core 负责授权、选择默认 provider 和把结果映射成 Track/Album/Playlist DTO。插件不能把自己的数据库对象泄漏到 Model，也不能直接更换 Data 的 SQLite 连接。

用户身份与社区数据也是领域模型。Core 负责身份、会话、管理员授权和数据归属，插件可以按 ABI 提供认证 provider、第三方用户映射、评论 provider 或表情包 provider。管理员是用户角色和权限集合，不是另一套可被普通用户 UI 冒充的登录态。管理员后台和普通用户中心使用不同路由、权限校验与会话能力。

## 默认首页与服务插件

Core 配置中的默认 UI 目标是明确的路由引用，可指向 Core 曲库、Core 播放器、已安装主题插件，或声明为 AstrBot 服务的插件。根路由只读取受校验的目标 ID，不能执行任意 URL 重定向。插件目标不可用时由 Core 回到默认 UI，并保留错误状态供管理页查看。

AstrBot 集成为 `astrbot-service` 插件。它通过 Base 注册服务路由和能力，不再作为启动脚本或静态 Core 路由的一部分。服务插件的管理操作和主题插件相同，都由 Core 插件管理器串行执行。服务协议应使用有版本的 Model DTO，并声明网络、存储和用户权限。

## UI 边界

主题和播放器模式是可替换的用户界面。设置页根组件、恢复入口和 Core 错误页由 Core 控制，插件只能通过 schema 添加设置区块。

可信前端插件可以使用宿主共享的 Vue 运行时，通过 `HTMLElement` 挂载并返回卸载句柄。隔离前端插件使用独立来源的 iframe，通过 JSON DTO 和 `postMessage` 通信。Vue 错误捕获只能处理组件错误，不能把同页动态导入当成安全沙箱。

## 迁移顺序

1. 发布 Model DTO、JSON Schema 和 Base ABI v1。
2. 将播放状态和队列从现有页面状态抽到 Core。
3. 将默认歌词页和默认 MiniPlayer 放入 Core fallback 实现。
4. 将现有主题改成 Base 适配器，保持现有功能。
5. 把静态主题注册改成 manifest 注册。
6. 把数据库逻辑迁移到 Data repositories。
7. 接入插件宿主、RPC 和热加载事务。
8. 最后迁移音乐源、可视化、存储适配器和第三方客户端集成。

直接移动目录不能消除依赖。迁移必须先建立 API 边界，再逐步替换调用方。
