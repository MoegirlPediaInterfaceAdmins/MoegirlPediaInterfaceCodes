# shared

此目录只存放浏览器端共享源码。通过根目录的 `#shared/…` 导入具体模块，由调用方打包并声明 ResourceLoader 依赖。模块不得反向导入具体小工具。

- `ooui/openWindow.ts` 为每个窗口创建独立的 WindowManager，关闭后清理并回调。
- `ooui/messageDialog.ts` 提供错误提示、普通重试和结果未知时的确认框。调用方提供日志名称和重试警示文案。
- `mediawiki/errors.ts` 解析 MediaWiki API 错误，调用方可以补充错误码及地区用语。

使用这些模块的包须提供相应的 OOUI、jQuery 和 site-lib（wgULS）依赖。不要添加 `scripts/`、`artifacts.yaml` 或 `package.json`。

## 使用方式

`src/gadgets/`、`src/global/`、`src/groups/` 和 `packages/` 均可使用带完整扩展名的静态导入。共享模块可以用 JavaScript（`.js`）或 TypeScript（`.ts`）编写。例如两个 MarkAsResolved 入口使用同一份窗口、版本校验及提交流程，分别传入用户组、状态、存档规则及监视列表设置。

```js
import { initMarkAsResolved } from "#shared/MarkAsResolved/index.js";
```

构建器沿 `src/` 中的静态导入和再导出查找共享模块，将每个入口打包为独立脚本。ResourceLoader 的 `require()` 仍在站内执行。无需登记打包清单，调用方仍须声明运行时依赖。

共享测试位于 [tests/shared](../tests/shared/)，运行 `npm run test:unit` 可执行测试，使用 `npm run test:unit -- tests/shared --coverage --coverage.provider=istanbul --coverage.include="shared/**/*.{js,ts}" --coverage.reportsDirectory=.cache/coverage/shared` 查看共享模块覆盖率。两个入口的行为测试见 [MarkAsResolved.test.js](../tests/gadgets/MarkAsResolved.test.js)。
