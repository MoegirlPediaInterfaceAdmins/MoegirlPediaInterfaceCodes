# shared

此目录只存放浏览器端共享源码。通过根目录的 `#packages/shared/src/…` 导入具体模块，由调用方打包并声明 ResourceLoader 依赖。模块不得反向导入具体小工具。

- `ooui/openWindow.ts` 为每个窗口创建独立的 WindowManager，关闭后清理并回调。
- `ooui/messageDialog.ts` 提供错误提示、普通重试和结果未知时的确认框。调用方提供日志名称和重试警示文案。
- `mediawiki/errors.ts` 解析 MediaWiki API 错误，调用方可以补充错误码及地区用语。

使用这些模块的包须提供相应的 OOUI、jQuery 和 site-lib（wgULS）依赖。不要添加 `scripts/`、`artifacts.yaml` 或 `package.json`。在仓库根目录依次运行 `npm run package:build` 和 `npm run package:test`，后者会执行本目录的测试。
