# AGENTS.md

## 项目概览

* **定位**：萌娘百科（MediaWiki 1.43.3，忽略旧注释中“未升级”的历史说法）的界面代码库，管理站内小工具、用户组脚本与全站脚本（支持 `zh`、`commons`）。

* **构建与部署**：合并至 `master` 后由部署机器人执行 `npm ci && npm run build` 同步 `dist/` 至对应 `MediaWiki:*` 页面；生产 JS 编译目标为 `ES2020`。

* **依赖管理**：`.npmrc` 已固定官方 npm 源，安装依赖统一使用 `npm ci`。

## 目录结构与修改边界

| 路径 | 职责与修改规则 | 
| ----- | ----- | 
| `src/gadgets/<name>/` | 手写小工具源码与配置。文件名须与 MediaWiki 页面名一致（如 `Gadget-Example.js`）；必须包含 `definition.yaml`（站点差异用 `definition.<site>.yaml` 覆盖）；新增小工具须在 `src/gadgets/Gadgets-definition-list.yaml` 登记章节位置（若未登记，`postCommit` 会按 `_section` 追加到章节末尾）；自动导入第三方代码请登记至 `scripts/browserify/targets.yaml` 或 `scripts/vendor/targets.yaml`，勿手动粘贴压缩包 | 
| `scripts/browserify/`、`scripts/vendor/` | 从 npm 包生成第三方库产物。改动这两个目录的 `targets.yaml`（增删条目或改字段）时，须同步更新同目录 `README.md` 的「当前配置」表格（README 记录当前全部条目）；新增步骤与 `definition.yaml` 的 `_files` 核对规则也见同目录 `README.md` | 
| `src/global/<site>/`、`src/groups/<site>/<group>/` | 全站与用户组级脚本/样式，按站点（`zh`/`commons`）与用户组分目录，文件名与 MediaWiki 页面名一致 | 
| `src/@types/` | 站内公共库与站点 API 的全局类型声明 | 
| `shared/` | 供 `src/` 和 `packages/` 通过静态 `#shared/*` 导入的浏览器端共享源码。修改前读包内 `README.md`。禁止声明 `artifacts.yaml`、添加 `scripts/` 或反向依赖具体小工具。共享代码随调用方打包，运行时依赖由调用方声明，测试放在 `tests/shared/`，通过 `npm run test:unit` 运行 |
| `packages/<name>/` | 以 monorepo 管理的源码包（TS / TSX / Vue SFC）。修改前先读包内 `README.md` 与 `artifacts.yaml`，只改包内源码、测试及包内配置/构建脚本；禁止在子包内新建 `package.json` 或单独装依赖（依赖与 lint 统一由根目录管理）；构建产物不入库 |
| `scripts/` | 构建、校验与 CI 自动化脚本 | 
| `dist/` | 构建输出目录（含中间目录 `dist/_generated`、`dist/_compiled`），**严禁手工修改或提交到 Git** | 

## 命令、验证与环境

> `npm ci`（60s+）、`npm test`（30–60s）、`npm run build`（20–40s）耗时较长，执行时预留 ≥ 120s 超时。

```bash
npm ci                  # 安装依赖
npm test                # 并行快速检查（eslint + stylelint + v8r + tsc/vue-tsc + mailmap + unit）
npm run format          # 自动修复 ESLint / Stylelint 问题
npm run lint:scripts    # 校验 scripts/、根目录配置、.husky/*.mjs 及 packages/ 构建测试配置
npm run package:build   # 构建 packages/ 源码包（产物写至 dist/_generated/gadgets）
npm run package:test    # packages/ 构建幂等检查 + 部署链门禁 + 单元测试（需先存在 dist/_generated/gadgets）
npm run test:unit       # 单独运行 Vitest 单元测试
npm run build           # 完整生产构建（clean -> build:artifacts -> build:css & build:js + 压缩注入与清理中间目录）
```

* **本地与 CI 差异**：`npm test` 不等价于完整 CI——改动 `scripts/`、根目录配置、`.husky/` 或 `packages/*/scripts/`、`rolldown.config.js`、`vitest.config.ts` 须补跑 `npm run lint:scripts`；改动 `packages/` 须先运行 `npm run package:build`（或 `npm run build:artifacts`）再运行 `npm run package:test`（不能在清除了 `dist/_generated` 的 `npm run build` 后直接跑 `package:test`）；改动 CSS 或构建链须补跑 `npm run build`（CI 还会额外运行 `node scripts/postcss/index.js` 检查 PostCSS 告警，且本地 `test:mailmap` 仅查 Git 配置邮箱而 CI 查每个提交的作者与提交者邮箱）；改动 `.github/workflows/` 须注意 `verifyLockfile.yaml` 对 `actions.lock` 的校验。`npm run lint:commit-message` 与 `npm run lint:pr-title` 依赖 GitHub Actions 事件载荷，本地不可直接运行。

* **真实验证站点**：需要在真实页面验证脚本或界面效果时，优先使用 `mzh.moegirl.org.cn`。

* **Windows 兼容性**：原生 Windows 环境下仍需注意——勿手动将 npm `script-shell` 设为不支持 `&&` 的 Windows PowerShell 5.1，依赖 `gpg` 等系统工具的 CI 脚本（如 `generateCommitsHistory`）仍需 WSL / Linux；编写新脚本或测试时，禁止使用 Unix 专用 shell 语法（`rm -rdf`、内联环境变量 `VAR=val`）、`package.json` 单引号 glob、直接 `spawn`/`execFile` `.cmd`（改用 `process.execPath` 执行 JS 入口或 `spawnAsync`），以及在测试中硬编码 POSIX `/` 路径分隔符。

## 代码与平台约定

* **ESLint**：使用 ESLint v10 Flat Config（`eslint.config.js`），**不要**新建 `.eslintrc.*`；`mw`、`OO`、`$` 等全局变量已在配置与 `src/@types/` 中声明，勿重复声明或滥用 `any`。

* **JS / TS 风格**：`src/` 与 `scripts/` 常见简写类型转换（`+val`、`!!val`、`` `${val}` ``）；但在 `packages/` 的严格 TS ESLint（`strict-type-checked` / `restrict-template-expressions`）下禁止在模板字符串中插值 `unknown`、`boolean`、可空值或对象，应使用 `String(val)`、`Boolean(val)` 等显式转换。修改已有代码时保留原有中文注释，新增注释推荐使用中文。

* **不过度防御**

* **CSS / SCSS**：不要手写浏览器厂商前缀（PostCSS 按 `.browserslistrc` 自动处理）；默认情况下，样式需同时兼容 **MoeSkin** 与 **Vector-2022**，同时兼容**浅色 / 深色模式**。新增或修改模板、Widget 或小工具样式时，须核对 Vector 2022 和 MoeSkin 的浅色、深色及「跟随系统」模式；配色优先复用 `skin-variable-bridge` 的 `--moe-*` 语义变量，已有合适的 Codex UI 组件时优先使用，避免写死颜色或重复实现控件。

* **面向用户的界面文案与简繁适配**：各简繁变体文案完全一致时，界面文案可以直接写，不强制使用 `wgULS()`；字形或地区用语不同时使用 `wgULS()`（切勿直接读取 `mw.config.get("wgUserLanguage")` 做简繁判断——运维已将其归一化为 `"zh"`，目前 `wgULS()` 已临时指向 `wgUVS()` 按 `wgUserVariant` 生效）。

* **Widget 的实现边界**：Widget 中尽可能只保留必须通过 Widget 才能实现的代码。渲染结构、参数处理、默认状态等优先放到站内模板或 Lua Module；能由 TemplateStyles 实现的样式放到站内 TemplateStyles。原生交互能等价实现的，不用 Widget 重做；迁移时保留现有功能与外观，不把逻辑转移到全站脚本来规避 Widget。

* **Widget 的页面范围**：不要在 Widget 源码里通过 `wgPageName` 手写页面白名单。确实只应在指定页面运行时，在 `readme.wiki` 的 `Only for:` 下逐条列出准确的页面链接，由构建器生成标题判断，仅在命中时执行脚本或注入样式。模板调用使用 `For:` 登记调用方，它不限制最终嵌入的页面。详见 [README 的 Widget 构建说明](README.md#仓库-npm-脚本)。

* **组件依赖注册**：使用站内公共库、MediaWiki 核心模块（如 `mediawiki.api`、`oojs-ui`、`vue`、`@wikimedia/codex` 等）或其他小工具（如使用 `wgULS()` 须依赖 `ext.gadget.site-lib`，因其默认不加载）时，务必在对应小工具的 `definition.yaml`（`dependencies`；纯样式小工具的 CSS 同伴用 `peers`）中注册依赖，或通过 `mw.loader.using()` 按需加载，切勿假定模块已全局就绪。

* **界面脚本加载**：不要在会部署到 `MediaWiki:` 的小工具、全站或用户组 JavaScript 中新增 `$.getScript` 或 `jQuery.getScript` 调用。ResourceLoader 模块优先声明依赖，确需按需加载时用 `mw.loader.using()`；确需加载外部脚本时，复用仓库中适用的加载工具。

* **仓库内的模块导入**：跨目录引用仓库内的模块时使用根 `package.json` 的 `imports` 说明符，不写 `../`——`scripts/modules/` 下的模块写作 `#modules/<文件>`，`scripts/` 下的其他脚本写作 `#scripts/<路径>`，`shared/` 下的文件写作 `#shared/<路径>`，`packages/<包名>/` 下的文件写作 `#packages/<包名>/<路径>`。说明符要写完整的扩展名（模式键不推断扩展名）。除根 `package.json` 与 `src/package.json`（标记 CommonJS）外不要再添加嵌套的 `package.json`：`imports` 只在最近的 `package.json` 作用域内生效。`packages/*/src` 内部保留相对导入（Navigation_popups 与 HotCat 按上游逐句移植，需要与上游对照）。`tests/imports/noParentRelativeImports.test.js` 会检查仓库内没有 `../` 导入。

## Git 与 CI 约束

* **Conventional Commits**：`<type>(<scope>): <subject>`（header ≤ 140 字符，`subject-case` 不限；**`<subject>` 推荐使用中文描述**，可混排英文专有名词）。

  * 允许的 `type`：`feat`、`fix`、`refactor`、`perf`、`style`、`docs`、`test`、`build`、`ci`、`chore`、`revert`（`npm`、`gha`、`auto` 仅供机器人使用）。

  * `scope` 优先选用 `.vscode/settings.json` 的 `conventionalCommits.scopes`；新建小工具或源码包等尚未被 `postCommit` 自动收录时，直接沿用 `Gadget/<name>`、`Package/<name>`、`Global/<name>`（仅剥离 `.js` 后缀、保留 `.css`/`.json`，如 `Global/Common`、`Global/Common.css`）、`Group/<name>`、`@type/<file>` 命名规则即可（`commitlint` 不强制校验 `scope-enum`）。

* **Husky 钩子**：`commit-msg`（commitlint）、`pre-commit`（`.mailmap` 邮箱校验）、`post-merge`/`post-rewrite`（`package-lock.json` 变动时自动 `npm ci`）。不要默认使用 `--no-verify`，也不要擅自修改 `.mailmap`。

* **postCommit CI 托管文件**：`.github/workflows/postCommit.yaml` 会自动更新 `.vscode/settings.json`（`conventionalCommits.scopes`）、`.vscode/json-schemas/user-rights-definition.json`、`src/global/zh/GHIAHistory.json`、`src/gadgets/Gadgets-definition-list.yaml` 与各小工具 `definition.yaml` 的 `_files` 字段、`.gitattributes`（围栏托管段）、`.stylelintrc.yaml`（`ignoreFiles`）、`.github/codeql-config.yaml`（`paths-ignore`）并回推提交，勿手改自动生成字段。
