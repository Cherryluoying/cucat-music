# 插件安装和热加载

插件版本目录位于 `plugins/installed/<id>/<version>`，活动指针保存在 `plugins/registry.json`。版本目录安装后不可原地覆盖。

## 安装顺序

1. 将上传内容解压到临时目录。
2. 读取并校验 `plugin.json`，不执行清单脚本。
3. 校验 ABI 版本、插件 ID、权限、入口和 Core 版本。
4. 校验所有声明文件的路径和 `sha256` 哈希。
5. 原子移动到版本目录。
6. 管理员选择启用后再更新活动指针。

`core/lifecycle/plugin-catalog.ts` 实现版本目录、路径检查、哈希检查和活动指针的原子写入。

Core 管理端的 `POST /internal/admin/plugins/install` 接收经过管理会话验证的 JSON 包，字段为 `manifest` 和 `files`。`files` 是相对插件根目录的文件名到标准 Base64 内容的映射，单包限制 50 MiB。该接口不接受压缩包，避免未经审查的解压路径和符号链接行为。

## 启用和升级

`PluginManager` 为同一插件串行处理状态变更。启用和升级都先启动候选版本并执行 `healthCheck`，健康检查成功后才切换句柄。候选失败时销毁候选句柄，保留旧版本。

后端入口可以由 `PluginProcess` 在独立子进程中运行。通信使用 JSON Lines RPC，支持 `initialize`、`health`、`invoke`、`cancel` 和 `shutdown` 这一组生命周期消息。子进程退出只标记插件失败，不会终止 Core 播放服务。

## 前端插件

前端产物必须是带版本或内容哈希的独立 URL。宿主先挂载到隔离容器，完成健康检查后再切换 UI。加载、挂载或更新失败时销毁容器、撤销注册和事件订阅，并显示 Core 默认主题。

同页可信 ESM 不能被浏览器可靠卸载。需要完全销毁运行时时使用独立 iframe，插件逻辑使用 Worker 或子进程。

## 状态

插件状态包括 `installed`、`validating`、`starting`、`active`、`stopping`、`disabled` 和 `failed`。失败信息只记录插件 ID、版本、阶段和可读错误，不把密钥、Cookie、内部路径或异常堆栈返回给插件。
