# CucatMusic Architecture Documentation

This directory documents the Core, Base, Model, Data, Shared, Assets, and Plugins boundaries, together with the plugin ABI, permissions, hot reload, recovery, and Three.js theme rules.

See the [Chinese documentation index](./README.cn.md) for the maintained documentation set.

Core always ships its default theme, default player, MiniPlayer, settings page, and recovery entry. Plugins access Core through Base APIs and serializable Model DTOs. Plugin failures return control to Core's built in UI.
