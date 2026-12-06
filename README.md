# 自定义背景图片

为 MoonBeam 书架和阅读页分别设置本地背景图片，调整填充方式、位置、不透明度和图片缩放。

## 使用要求

- MoonBeam 1.0.5 或更高版本
- Windows、macOS 或 Linux 桌面版

## 安装

1. 从 [GitHub Releases](https://github.com/yelle233/moonbeam-custom-backgrounds/releases/latest) 下载插件 ZIP。
2. 在 MoonBeam 打开「设置 → 插件」，选择「本地安装 ZIP 插件」并打开 ZIP。
3. 启用插件后，前往插件条目的设置图标选择图片和调整参数。也可以从书架工具栏打开背景设置。

书架和阅读页的背景可以单独设置。位置可沿水平和垂直方向调整，缩放范围为 25%–300%。设置支持预览、保存和恢复未保存的修改。

## 权限与数据

插件声明 `ui:panel` 和 `ui:styles` 权限，用于显示设置面板和应用背景样式。图片及设置保存在 MoonBeam 的插件配置中。插件不申请网络访问权限。

## 支持

请在 [GitHub Issues](https://github.com/yelle233/moonbeam-custom-backgrounds/issues) 报告问题。
