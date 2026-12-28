# 开发指南

使用 Node.js 22 或更新版本和 npm。运行时使用 JavaScript，构建工具为 esbuild。完整的原生监听测试和 ZIP 打包需要 Windows。

## 构建

在仓库根目录执行以下命令。

```powershell
npm ci --ignore-scripts
npm run check
npm run package
```

| 命令 | 作用 |
| --- | --- |
| `npm test` | 运行 `tests/` 下的测试。非 Windows 平台跳过真实 PowerShell 进程测试 |
| `node scripts/benchmark.cjs` | 测量模拟仓库中周期扫描和批量更新的调用次数、耗时中位数 |
| `npm run build` | 将插件和发行文件写入 `dist/rr_obsd/` |
| `npm run check` | 检查语法、版本和辅助脚本长度，运行测试并构建 |
| `npm run package` | 重新构建并生成 `dist/rr_obsd-<版本>.zip`，输出 SHA-256 |

同版本打包会替换同名 ZIP。需要保留旧包时先另行备份。构建目录仅用于生成发行文件，避免在其中存放插件设置或笔记。构建和打包不会自动安装插件。

## 代码导航

| 目录或文件 | 职责 |
| --- | --- |
| `src/main.js` | Obsidian 插件入口、模块装配和启停 |
| `src/settings.js` | 读取配置、迁移旧版设置和组织设置页 |
| `src/modules/<功能>/` | 各模块的入口、默认设置、设置界面和实现 |
| `native/watch.ps1` | Windows 文件监听辅助程序，随安装包分发 |
| `native/inventory.ps1` | 启动及定时核对用的只读批量枚举，随安装包分发 |
| `tests/` | 各模块测试、公共测试工具和集成测试 |
| `scripts/` | 检查、构建、打包和手动启动的界面验收 |

每个模块从 `index.js` 加载，在 `settings.js` 中定义默认设置和界面。构建时将悬浮按钮的静态样式和 `src/settings.css` 合并到安装目录的 `styles.css`。表格行号的样式由 `styles.js` 根据设置在各笔记窗口生成。

## 验证

自动化测试使用临时仓库或模拟宿主。真实 Obsidian 验收需要单独运行，范围与步骤见[验证记录](VALIDATION.md)。安装测试请使用完整的 [插件目录](INSTALLATION.md)。

[架构说明](ARCHITECTURE.md) · [历史插件来源](LEGACY-PLUGINS.md) · [更新记录](../CHANGELOG.md)
