# 安装与升级

适用于 Obsidian 桌面版 1.13.7 及以上版本。表格行号和悬浮新建笔记可独立使用。Vault Watch 需要 Windows、Windows PowerShell 5.1 和 .NET Framework。

## 安装

1. 从 [Releases](https://github.com/tori-RR/rr_obsd/releases) 下载插件 ZIP 并解压，或按[开发指南](DEVELOPMENT.md)从源码构建。
2. 将完整的 `rr_obsd` 文件夹复制到仓库的 `.obsidian/plugins/`。使用自定义配置目录时，放到该目录下的 `plugins/`。
3. 在 Obsidian 的「设置 → 第三方插件」启用 **RR Obsd Toolbox**，再按[使用指南](USAGE.md)选择功能。

确认以下文件位于同一个插件目录中，避免解压后出现两层 `rr_obsd/`。

```text
.obsidian/plugins/rr_obsd/
├── main.js
├── manifest.json
├── styles.css
└── native/
    ├── inventory.ps1
    └── watch.ps1
```

Vault Watch 通过 `native/watch.ps1` 接收 Windows 文件通知。缺少该文件时，原生监听无法启动。`native/inventory.ps1` 用于批量读取目录，缺失时回退到逐项读取。

## 从独立插件迁移

停用旧版 `table-row-number` 和 `floating-new-note`，保留原目录。首次启用工具箱且尚无工具箱配置时，插件会尝试读取这两个插件的设置。确认设置正确后再处理旧安装。

## 升级与回滚

升级前停用插件，将整个插件目录备份到插件目录之外。用新版发行文件更新安装，保留原有的 `data.json`，再启用插件。

如需回滚，停用插件后恢复备份目录，重新启用并核对设置。首次使用网络仓库时，建议先在独立测试仓库验证[外部刷新](VAULT-WATCH.md)。
