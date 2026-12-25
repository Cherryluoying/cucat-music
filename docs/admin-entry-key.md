# 管理端初始化和入口 key

应用配置不再从 `.env` 读取。首次访问 `/manage` 会在尚未初始化管理员时显示账户创建页。创建管理员密码后，运行设置、存储协议、插件 API key、可选入口 key 和密码更改都通过已登录的管理端完成。

Vite 开发模式下，`http://localhost:5173/manage` 不检查入口 key，即使后台已配置 key 也可直接进入本机开发登录页。生产模式下，入口 key 留空时可直接打开 `/manage`。配置 key 后，首次访问使用 `/manage?key=<entry-key>`，服务端将其换成 HttpOnly Cookie 并清除 URL 参数。管理员密码始终用于创建管理会话。

敏感配置用首次启动时生成的 `gateway-state/config-encryption.key` 加密保存。此文件必须与 `data` 一并备份并在 Docker 部署中持久化 `gateway-state`。遗失该文件会使已加密的管理员密码和连接凭据无法解密。
