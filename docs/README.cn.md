# CucatMusic 架构文档

这里记录 Core、Base、Model、Data、Shared、Assets 和 Plugins 的边界，以及插件 ABI、权限、热加载、恢复入口和 Three.js 主题约束。

文档描述目标和当前实现时以[架构迁移状态](./implementation-status.md)为准。热加载、隔离与运行时 API 文档中的部分流程仍是设计规范，尚未全部接入 Core。

## 文档索引

- [架构总览](./architecture.md)
- [运行时 API](./runtime-api.md)
- [插件 API 参考](./api-reference.md)
- [插件 ABI](./plugin-abi.md)
- [插件安装和热加载](./plugin-runtime.md)
- [历史设计与扩展目标](./README.md)
- [信任和权限](./trust-and-permissions.md)
- [恢复入口](./recovery.md)
- [用户、管理员和社区协议](./users-and-community.md)
- [音频可视化、MiniPlayer 与全局主题](./player-ui.md)
- [Three.js 主题](./three-theme.md)
- [最小验证](./minimum-validation.md)
- [迁移状态](./implementation-status.md)

## 固定原则

Core 永远保留默认主题、默认播放器、MiniPlayer、设置页和恢复入口。插件只能通过 Base API 访问 Core，不能直接访问数据库、文件路径、音频元素或其他插件。插件失败时由 Core 撤销插件资源并回到内置实现。
