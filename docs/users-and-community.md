# 用户、管理员和社区协议

## 账户与会话边界

Core 是身份和授权的最终决策者。普通账户只能拥有 `member` 角色。管理员账户通过 Core 管理面板管理并拥有单独的管理会话，插件不能给自己或用户授予管理员角色。

用户协议由 `model` 定义，认证 provider 由 Base ABI 注册。初期可以接入 Core 本地账户 provider，后续可以安装网易云等第三方身份 provider。provider 的外部身份需要映射到 Core 的稳定 `userId`，第三方凭据留在 provider 自己的受限 secret namespace。

建议流程如下。

```text
注册或第三方授权
  -> Core 校验请求与 provider 权限
  -> provider 返回身份声明
  -> Core 创建或映射本地 UserProfile
  -> Core 创建 HttpOnly 会话
  -> UI 只收到用户 DTO 和能力摘要
```

插件不得保存明文密码。Core 本地密码使用经过审查的密码哈希算法和独立盐保存。会话使用 HttpOnly、SameSite Cookie，状态变更请求校验来源和 CSRF token，并支持过期、主动撤销和管理员全局撤销。

## 后台设置页

首次访问管理端时由管理员在 `/manage` 创建管理员密码。开发模式不要求入口 key。入口 key 可在登录后从管理设置启用，生产环境新入口需携带 `/manage?key=<entry-key>`。密码和入口 key 使用应用自动生成的本地加密密钥保存，所有后续修改均在管理端完成。

后台设置页由 Core 提供，规划分为总览、站点入口与鉴权、存储协议、默认 UI、账户与管理员、插件管理、社区管理、日志与恢复。插件只能贡献 schema 设置项，不能替换后台根界面或删除恢复入口。

默认 UI 设置存一个目标 DTO/ID，不接受任意 URL。目标类型包括 `core-library`、`core-player`、`astrbot-service` 和 `theme-plugin`。保存目标不代表插件已经运行。Core 在目标未安装、未启用或健康检查失败时回退到内置 UI。

## 曲目评论

评论属于独立社区 provider，目标使用 `CommentTarget`，作者始终由 Core 会话确认。创建接口不能接受调用方给出的作者 ID、角色或时间戳。删除允许作者删除自己的内容，管理员可按管理策略隐藏或删除内容，并留操作日志。

评论 API 使用分页 cursor，限制正文长度、请求速率和单用户频率。客户端文本默认按纯文本渲染。若后续支持 Markdown，必须使用维护中的 sanitizer 并禁止任意 HTML、脚本 URL 和未授权远程嵌入。

## 表情包

`EmojiPackDto` 只描述 pack 元数据和受 Core 允许的资源引用。安装时校验文件数、单文件和总大小、MIME、路径和哈希。渲染优先使用图片或静态 SVG。动态 SVG 和任意 HTML 不作为可信内容直接挂载。评论 reaction 以 emoji ID 和 user ID 建唯一键，避免重复计数。

## 存储协议

`StorageProtocolDescriptor` 声明 list/read/write/delete/search/artwork/lyrics 能力。Core 根据管理员选择的 provider 执行曲库查询，并把 provider 对象归一化为 Model DTO。切换默认存储 provider 不删除旧 provider 数据，也不自动迁移用户凭据。

外部 provider 不获得 Data repository 或 SQLite 句柄。敏感连接凭据走 Core secret vault，安装包不能在清单里内嵌凭据。provider 的网络访问仍按域名权限检查。

## 社区与插件管理的隔离

用户中心只展示普通用户资料、会话、偏好、评论和反应。管理员后台展示账户状态、角色、站点默认 UI、存储 provider、AstrBot 集成、插件版本、权限和日志。两者不能共用前端路由守卫作为授权来源，所有管理 API 由 Core 服务端会话校验。

当前已接入 SQLite 本地账号、注册登录、昵称编辑、文章发布、评论和管理端审核。现有接口按 offset 分页，每页 30 条，普通用户会话最长 7 天，写请求沿用曲库请求头校验。作者自助删除评论、游标分页、表情包管理、权限页面和 provider 运行时注册仍处于规划阶段。实际入口和行为见[后台内容管理](./management.md)。
