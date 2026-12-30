# MoegirlPediaInterfaceCodes

萌娘百科界面代码库

[![post commit CI](https://github.com/MoegirlPediaInterfaceAdmins/MoegirlPediaInterfaceCodes/actions/workflows/postCommit.yaml/badge.svg)](https://github.com/MoegirlPediaInterfaceAdmins/MoegirlPediaInterfaceCodes/actions/workflows/postCommit.yaml) [![MoegirlPediaInterfaceAdmins Project](https://img.shields.io/badge/MoegirlPediaInterfaceAdmins-Project-blue?style=flat&logo=github&labelColor=343B42)](https://github.com/orgs/MoegirlPediaInterfaceAdmins/projects/1/views/1)

欢迎来到萌娘百科界面代码库，本仓库由[萌娘百科界面管理员](https://zh.moegirl.org.cn/_?curid=489391)以及[其他技术用户](.mailmap)所组成的[团队](https://github.com/MoegirlPediaInterfaceAdmins)维护，旨在以自动化的方式减轻维护界面代码的复杂度。

目前只有[萌娘百科的界面管理员](https://zh.moegirl.org.cn/Special:Listusers/interface-admin)可以拥有本仓库的写入权限。如果你是萌娘百科的界面管理员但没有权限，你可以向 U:AnnAngela 获取本仓库的写入权限；不过如果你尚不是界面管理员，我们也欢迎你以[其他方式](#参与维护)参与到本仓库的维护工作中来。

## 仓库架构

### 仓库文件架构

本仓库包含多组文件用以实现不同用途，详情见下。

<details><summary>仓库架构详情</summary>

- [`.github`](.github) 文件夹用以保存 GitHub Dependabot 和 GitHub Actions 所需配置文件，其中：
  - [`.github/workflows/postCommit.yaml`](.github/workflows/postCommit.yaml) 用以保存自动化流程，包含自动配置 Conventional Commits（约定式提交）所需 scope（作用域）信息、自动导入来自 npm 和指定页面的代码、自动补全小工具列表；
  - [`.github/workflows/auto_assign.yaml`](.github/workflows/auto_assign.yaml) 仅当 PR 尚无 GitHub 原生 CODEOWNERS 评审请求时，匹配 GitHub 原生 suggestedReviewers 与 maintainers.yaml 中的 admins、writers 名单，补派所有符合条件的 reviewer，无有效推荐则请求 admins；CI 告警 Issue 同样仅 @ 通知 admins，不设置负责人。
- [`.vscode/settings.json`](.vscode/settings.json) 用来保存 Conventional Commits（约定式提交）所需 scope（作用域）信息；
- [`scripts`](scripts) 文件夹用以保存流程所需代码，其中：
  - [`scripts/postCommit/prepareGit.js`](scripts/postCommit/prepareGit.js) 用来准备 Github Actions 上的 git 环境，自动生成 author 和 committer 的相关信息；
  - [`scripts/browserify/index.js`](scripts/browserify/index.js) 用来通过 [browserify](https://browserify.org/) 库导入来自 npm 的代码，其目标在 [`scripts/browserify/targets.yaml`](scripts/browserify/targets.yaml) 中定义，字段说明与当前目标列表见 [`scripts/browserify/README.md`](scripts/browserify/README.md)；
  - [`scripts/vendor/index.js`](scripts/vendor/index.js) 用来把 npm 包里的发行文件原样复制为构建产物，其目标在 [`scripts/vendor/targets.yaml`](scripts/vendor/targets.yaml) 中定义，字段说明与当前条目列表见 [`scripts/vendor/README.md`](scripts/vendor/README.md)；
  - [`scripts/generateGadgetsDefinition/index.js`](scripts/generateGadgetsDefinition/index.js) 用来自动补全小工具列表，当发现新增小工具时，该代码会自动将对应小工具插入到 [`src/gadgets/Gadgets-definition-list.yaml`](src/gadgets/Gadgets-definition-list.yaml) 的响应列表的末尾；
  - [`scripts/generateConventionalCommitsScopes/index.js`](scripts/generateConventionalCommitsScopes/index.js) 用来自动配置 Conventional Commits（约定式提交）所需 scope（作用域）信息；
  - [`scripts/postCommit/linguist-generated.js`](scripts/postCommit/linguist-generated.js) 用来自动生成 [`.gitattributes`](.gitattributes) 以告知 Github 如何区分代码是否自动生成；
  - [`scripts/postCommit/push.js`](scripts/postCommit/push.js) 用来推送由 Github Actions 做出的更改；
  - [`scripts/emailmapChecker/index.js`](scripts/emailmapChecker/index.js) 用来检查相关用户是否将其萌娘百科用户名和邮箱地址添加到 [`.mailmap`](.mailmap)，若当前环境为本地则检测 git 配置文件里的邮箱地址，若当前环境为 Github Actions 则检查相关 commits 的邮箱地址；
  - [`scripts/minification/terser.js`](scripts/minification/terser.js) 用来使用 [Terser](https://) 对编译后的 JavaScript 代码进行压缩和优化，生成的文件会被放置在 `dist/` 文件夹下；
  - [`scripts/buildWidgets/index.js`](scripts/buildWidgets/index.js) 用来将 [`widgets`](widgets) 下的微件源码打包并生成站内页面到 `dist/widgets/`（页面组装与说明校验分别由 [`assemble.js`](scripts/buildWidgets/assemble.js) 和 [`readme.js`](scripts/buildWidgets/readme.js) 处理）。
- 自动化工具的配置文件：
  - [`eslint.config.js`](eslint.config.js) 配置 eslint，由于所有 Javascript 代码都需经过编译，故其 `parserOptions.ecmaVersion` 被指定为 `latest` 以便充分利用最新标准；
  - [`tsconfig.json`](tsconfig.json) 配置 ts，用于编辑器；
  - [`tsconfig.production.json`](tsconfig.production.json) 配置 tsc，用于编译代码；
  - [`tsconfig.widgets.json`](tsconfig.widgets.json) 配置 tsc，用于微件的类型检查；
  - [`.stylelintrc.yaml`](.stylelintrc.yaml) 配置 stylelint；
  - [`.postcssrc.yaml`](.postcssrc.yaml) 配置 postcss；
  - [`.npmrc`](.npmrc) 把 npm 的 registry 指定为官方源 `https://registry.npmjs.org/`，安装依赖时不再切换镜像源；
  - [`.browserslistrc`](.browserslistrc) 配置 [autoprefixer](https://github.com/postcss/autoprefixer) 和 [browserify](https://browserify.org/) 所使用的 [browserslist](https://github.com/browserslist/browserslist)，目前暂定锚定为 [`baseline newly available`](https://web.dev/series/baseline-newly-available?hl=zh-cn) 的基础上添加 `last 3 Firefox versions` 和 `Chrome 132`，并排除移动端以适应萌百编辑群体。
- [`packages`](packages) 保存以 monorepo 形式管理的部分小工具源码（TypeScript / Vue SFC），构建产物不进入仓库：部署机器人执行 `npm run build` 时构建到 `dist/`，相关约定见 [CONTRIBUTING.md](CONTRIBUTING.md#packages-目录下的本地构建小工具)；
- 代码部分：
  - [`src/gadgets`](src/gadgets) 以文件夹形式保存小工具，每一个文件夹都是一个小工具，里面包含以下内容：
    - `definition.yaml` 保存小工具配置，包括依赖项、所需权限等，以 `_` 开头的键值对是其他配置，如小工具所在的章节等；
    - `definition.{站点代号}.yaml` （可选）保存小工具的站点配置，包括依赖项、所需权限等，在处理对应站点的配置文件时，将会在以覆盖方式合并到上述配置后生成配置文件，如 [`src/gadgets/HotCat/definition.commons.yaml`](src/gadgets/HotCat/definition.commons.yaml)；
    - `*.js` 和 `*.css` 为小工具代码，文件名为萌娘百科上对应页面的页面名；
  - [`src/groups`](src/groups) 以文件夹形式保存用户组级别代码，每一个文件夹都对应一个子站点，每一个站点文件夹的子文件夹对应一个用户组，里面包含 `*.js` 和 `*.css` 等代码，文件名为萌娘百科上对应页面的页面名；
  - [`src/global`](src/global) 保存全站代码，每一个文件夹都对应一个站点，里面包含 `*.js` 和 `*.css` 等代码，文件名为萌娘百科上对应页面的页面名；
  - [`widgets`](widgets) 保存微件源码，按站点分子目录（`widgets/zh`、`widgets/commons`），每个微件为一个文件夹，包含说明文件 `readme.wiki`，以及可选的样式 `style.css`、脚本入口 `script.js` 或 `script.mjs` 和注入样式 `script.css` / `script.<名称>.css`。共享站直接复用中文站微件时，通过相对目录符号链接指向 `../zh/<名称>`。

</details>

本仓库支持同时管理多个子站点的代码：

- [小工具部分](src/gadgets)：通过 `definition.yaml` 的 `_sites` 属性指定站点；
  - 小工具的站点设置：通过文件名指定站点，参见上述架构详情的 `definition.{站点代号}.yaml` 部分；
- [用户组代码](src/groups)、[全站代码](src/global) 和 [微件代码](widgets)：通过文件夹名指定站点。

### 仓库 npm 脚本

本仓库包含下列脚本：

- `npm run test` 并行执行下列本地检查，任一失败即整体失败：
  - `npm run test:eslint` 用 [ESLint](https://eslint.org/) 检查 [`src`](src) 和 [`widgets`](widgets) 下的 JavaScript、[`packages`](packages) 下的 TypeScript/TSX 与 Vue SFC；
  - `npm run test:stylelint` 用 [stylelint](https://stylelint.io/) 检查 [`src`](src)、[`packages`](packages) 和 [`widgets`](widgets) 下的 CSS / SCSS；
  - `npm run test:v8r` 用 [v8r](https://github.com/chrishrb/v8r) 校验各小工具 `definition.yaml` 是否符合 [JSON Schema](.vscode/json-schemas)；
  - `npm run test:tsc` 用 `tsc` 与 `vue-tsc` 做类型检查，覆盖根目录 [`tsconfig.json`](tsconfig.json) 与 [`packages/tsconfig.json`](packages/tsconfig.json)（后者包含 [`packages`](packages) 下各包的 TypeScript/TSX 源码、Vue SFC 与测试）；
  - `npm run test:mailmap` 检查本地 git 配置中的邮箱是否已登记在 [`.mailmap`](.mailmap)。
- `npm run lint:scripts` 用 [ESLint](https://eslint.org/) 检查 `npm run test:eslint` 未覆盖的 Node 侧代码（[`scripts`](scripts)、根目录配置文件与 [`.husky`](.husky) 下的 `.mjs`）；检查范围由 [`scripts/modules/lintTargets.js`](scripts/modules/lintTargets.js) 定义，与 [`eslint.config.js`](eslint.config.js) 共用同一份
- `npm run lint:commit-message` / `npm run lint:pr-title` 用 [commitlint](https://commitlint.js.org/) 校验当前 CI 事件中的提交信息 / PR 标题（规则见 [`commitlint.config.mjs`](commitlint.config.mjs)），供 CI 使用；两者均需在 GitHub Actions 中运行，本地直接执行会因缺少事件载荷而直接退出。本地提交信息检查由 Husky（见下方[「提交前检查」](#提交前检查)）完成。其中 `npm run lint:commit-message` 在 PR（`pull_request`）检查中允许仅含 `type` / `type(scope)` 的空 subject 提交（因 PR 最终以标题 squash 合并），而 PR 标题（`lint:pr-title`）与 push 提交仍严格要求包含 subject
- `npm run format` 可修正可被自动修正的错误
- `npm ci` 按 [`package-lock.json`](package-lock.json) 安装依赖，registry 由 [`.npmrc`](.npmrc) 固定为官方源
- `npm run build:widgets` 打包 [`widgets/`](widgets) 下的 Widget，产物写入 Git 忽略的 `dist/widgets/`。整库 `npm run build` 也会执行这一步。
  - `widgets/<站点>/<名称>/readme.wiki` 只写 Widget 页面上的说明。构建器将说明放入 `<noinclude>`，在 `<includeonly>` 中只输出带去重条件的脚本和样式。需要在调用处显示的 HTML 写在调用 Widget 的模板中。目录名决定 `Widget:<名称>` 的页名。
  - 说明先写 `Purpose:`（允许多行），再写一段 `For:` 或 `Only for:` 的 wikitext 列表，每项一行。之后可留空行接用法、作者和许可。
  - `For:` 列调用方的 `Template:` 或 `MediaWiki:` 链接，不限制模板被嵌入的最终页面。其他直接调用用 `Only for:`，例如 `* [[页面名]]`，按本站规范化后的页面标题精确匹配，不依赖页面 ID，也不跟随重定向。子页面也须逐条列出，不支持前缀匹配。
  - 构建会检查格式并给 `Only for:` 产物生成实际页面检查，命中任一页面才执行脚本或注入样式。部署范围由各站点的部署目录决定，不在运行时检查域名。这不是编辑权限检查。
  - 尚未按规则拆分的原始页面放在 `widgets/legacy/`，不参与构建。
  - 页面样式入口为 `style.css`。脚本入口使用 `script.js` 或 `script.mjs`，二选一。入口均可省略，`.mjs` 会生成模块脚本标签。
  - 如需兼容旧调用并显式选择原生模式，可同时提供 `mode.native.js` 和 `mode.native.css`，并保留 `script.js` 作为旧入口。只有 Widget 调用传入 `mode=native` 时才输出原生资源；缺省或其他值继续使用旧入口。同一页两种模式独立去重。此模式入口不与 `Only for:` 混用。
  - 由脚本注入的 CSS 可以拆成多份。`script.css` 对应字符串或模板字面量中的 `/* WIDGET:JS-CSS */`，`script.dialog.css` 等具名文件对应 `/* WIDGET:JS-CSS:dialog */`。每份文件对应一个占位符，样式仍由原来的调用注入。
  - JavaScript 经过 Rolldown 打包为 ES2020，再用仓库的 Terser 配置压缩。普通 `<script>` 的打包入口有独立作用域。CSS 使用仓库的 PostCSS 配置。
  - Commons 原样复用 zh 时，用 Git 跟踪相对目录符号链接，例如 `widgets/commons/BatchEdit` 指向 `../zh/BatchEdit`。Git for Windows 以 `core.symlinks=false` 检出时，构建器也识别 Git 写出的链接目标文本。Commons 有自己的 `readme.wiki` 时，若目录没有 JS/CSS 且 zh 有同名 Widget，构建器会取得 zh 的 JS/CSS 并和 Commons 的说明组装。
  - `npm run test:tsc:widgets` 使用独立的 TypeScript 项目，只检查类型，`npm test` 也会执行这项检查。新 JS 可用 `// @ts-check` 启用类型检查。
- `npm run build` 手动编译全部（CSS、JS 和 Widget）源码
  - `npm run build:css` 手动编译所有 CSS 代码
  - `npm run build:js` 手动编译所有 JS 代码。对 `src/` 下静态导入 `#shared/` 的 JS 入口，[构建脚本](scripts/buildJs/index.js) 先用 Rolldown 打包为独立脚本，再用 TypeScript 按 `tsconfig.production.json` 降级到 ES2020，其他入口沿用 tsc
- `npm run package:build` 编译 [`packages`](packages) 下的源码包，产物写入 `dist/`（构建链暂存区，不进入仓库）
- `npm run package:test` 对源码包执行构建幂等检查与单元测试

`npm run test` 是提交前的快速检查，**不等价于 CI 的完整验证**：CI 还会额外执行 `npm run lint:scripts`、`npm run package:test` 与 [`scripts/postcss/index.js`](scripts/postcss/index.js)（PostCSS 警告）；其中 `.mailmap` 检查在本地只校验当前 git 配置的邮箱，而在 CI 会校验本次推送或 PR 中每个 commit 的作者与提交者邮箱。`npm run lint:scripts` 不做 TypeScript 类型检查。完整的编译流程不在 GitHub Actions 中执行，而是在提交合并后由机器人完成（见下方[「编译流程」](#编译流程)）。

上述本地构建与检查脚本（`npm run test`、`npm run format`、`npm run lint:scripts`、`npm run build`、`npm run clean`、`npm run package:build`、`npm run package:test`、`npm run test:unit` 与 `node scripts/postcss/index.js` 等）均已兼容原生 Windows（`cmd.exe` / PowerShell）以及 macOS / Linux / WSL；仅 `lint:commit-message`、`lint:pr-title` 依赖 GitHub Actions 事件载荷，以及自动生成提交历史的 CI 脚本依赖 `gpg`。

### 提交前检查

本仓库使用 [Husky](https://typicode.github.io/husky/) 管理本地 Git hooks，由 `npm install` / `npm ci` 触发的 `prepare` 脚本自动安装。提交时会**自动**执行：

- `commit-msg`：用 [commitlint](https://commitlint.js.org/) 校验提交信息符合 [Conventional Commits（约定式提交）](https://www.conventionalcommits.org/)（规则见 [`commitlint.config.mjs`](commitlint.config.mjs)）；
- `pre-commit`：检查本地 git 配置的邮箱是否已登记在 [`.mailmap`](.mailmap)；
- `post-merge` / `post-rewrite`：当你执行 `git pull`（包括 `pull --rebase`）且拉取结果修改了 [`package-lock.json`](package-lock.json) 时，自动执行一次 `npm ci` 以刷新依赖。

如需跳过检查，可用 `git commit --no-verify`，或临时设置 `HUSKY=0`（影响范围更大，会跳过全部 hooks）。请仅在确有必要时使用。

## 自动化流程

- 每天 00:15 UTC（但愿，Github Actions的 cron 延迟真的好高 \_(:з」∠)\_）会自动触发一次 postCommit CI；
- 每提交一次 commit（包括提交 pull request 和在 pull request 里提交新的 commit），postCommit CI 会触发；
- 当 postCommit CI 检测到新内容时，会自动触发一次 Linter test；
- 每次 push、以及 PR 创建/重开/更新标题时，commit lint CI 会校验提交信息与 PR 标题是否符合 Conventional Commits（约定式提交）（用于兜底 `git commit --no-verify` 等绕过本地钩子的情况，并保证 squash 合并进入历史的 PR 标题合规）。

## 编译流程

机器人通过以下流程编译代码，然后提交到萌百：

- 执行 `npm ci` 安装依赖；
- [`shared/`](shared/README.md) 存放浏览器端共享源码。QuickRequest 和 UserMessages 通过 `#shared/…` 导入窗口、消息框和 API 错误处理代码，Rolldown 将代码分别打入两个小工具。`shared` 没有 `artifacts.yaml` 和 `scripts/`，不生成独立产物。共享测试位于 `tests/shared/`，由 `npm run test:unit` 执行。
- 执行 `npm run build` 完成编译：其中 `build:artifacts` 先把三类产物（browserify 打包、vendor 从 `node_modules` 读取、packages/ 源码包构建）生成到中间目录 `dist/_generated`，随后分别编译手写 CSS、JavaScript 和 Widget。JS 链会压缩编译后的代码、处理产物 CSS 并清理中间目录。Widget 在打包和压缩资源后，输出完整的站内页面到 `dist/widgets/`；
- Widget 产物映射：`dist/widgets/<站点>/<名称>.wiki` 对应该站点的 `Widget:<名称>`；`zh` 为中文站，`commons` 为共享站。部署端应按这条规则整批扫描，不通过常规 JS/CSS 的页面映射。
- 根据模板生成 `MediaWiki:Gadgets-definition` 页面。

如需手动唤起机器人，请到 [`post commit CI` workflow](https://github.com/MoegirlPediaInterfaceAdmins/MoegirlPediaInterfaceCodes/actions/workflows/postCommit.yaml) 处，选择 `Branch` 为 `master`，手动执行该 workflow。

## 已知问题

运维为减少缓存体积，将请求归一化，这使得 `mw.config.get("wgUserLanguage")` 的值被统一为 `zh`，导致 `wgULS()` 完全失效。此属于预期行为，因此，目前暂时将其指向 `wgUVS()` 作为替代方案。但在特殊页面上不存在变体，`mw.config.get("wgUserVariant")` 的值为 `null`，故二者在此皆失效。

## 参与维护

众人拾柴火焰高，我们欢迎你参与到界面管理工作中来。

### 提出建议、意见

我们欢迎你在[萌娘百科技术实现讨论版](https://zh.moegirl.org.cn/_?curid=543139)提出建议、意见，我们会审慎考虑可行性和成本等因素后作出决定。

### 提交贡献

提交贡献的原因有很多，可能是发现了 typo，可能你写成了一个小工具，不论如何我们都欢迎你来提交贡献。

但首先，最重要的一点是：**务必阅读并遵守 [CONTRIBUTING.md](CONTRIBUTING.md)**，否则你的贡献有可能被拒绝。

我们建议你使用 [Visual Studio Code](https://code.visualstudio.com/)，本仓库专为 VSCode 配置。我们也建议你搭配以下 VSCode 扩展结合本仓库提供的配置以优化体验：

- [Conventional Commits（约定式提交）](https://www.conventionalcommits.org/)：[Conventional Commits](https://marketplace.visualstudio.com/items?itemName=vivaxy.vscode-conventional-commits) 扩展；
- [eslint](https://eslint.org/)：[ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) 扩展；
- [stylelint](https://stylelint.io/)：[Stylelint](https://marketplace.visualstudio.com/items?itemName=stylelint.vscode-stylelint) 扩展；
- [EditorConfig](https://editorconfig.org/)：[EditorConfig for VS Code](https://marketplace.visualstudio.com/items?itemName=EditorConfig.EditorConfig) 扩展；
- 远程开发：
  - 在 Linux on Windows with WSL 里：[Remote - WSL](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-wsl) 扩展；
  - 在运行 Linux 的本地 Docker 容器里：[Remote - Containers](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers) 扩展；
  - 在运行 Linux 的本地虚拟机或远程服务器里：[Remote - SSH](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-ssh) 扩展和 [Remote - SSH: Editing Configuration Files](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-ssh-edit) 扩展。
