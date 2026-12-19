# libIframePlayer

[萌娘百科](https://zh.moegirl.org.cn/) 库类小工具 `ext.gadget.libIframePlayer` 的源码包：为站内视频与音频播放微件提供统一的 iframe 播放器框架（全局暴露 `window.iframePlayer`），涵盖 CSS 长度校验、懒加载观察、加载层生命周期、深色模式 `color-scheme` 传递、`preload` 前置钩子、展开切换与宽屏尺寸重算。

源码为 TypeScript 与 CSS（`src/`），经仓库根目录的 **Rolldown** 打包为单文件脚本与样式产物写入构建链暂存区 `dist/_generated/gadgets/libIframePlayer/`（不进入仓库），产物文件名在 [`artifacts.yaml`](./artifacts.yaml) 登记，由部署链（`npm run build`）编入 `dist/`。对应小工具定义位于 [`src/gadgets/libIframePlayer/definition.yaml`](../../src/gadgets/libIframePlayer/definition.yaml)（`rights: [hidden]`，只在被依赖时按需加载，匿名用户同样可用）。

> [!NOTE]
> **产物由源码编译生成。** 修改请在 `src/` 内进行，本地在仓库根目录执行 `npm run package:build` 重新生成并验证。

## 公开接口（`window.iframePlayer`）

- `iframePlayer.validateLength(length, defaultValue)`：校验带合法 CSS 长度单位的正数，纯数字自动补 `px`，非法或空值回退到默认值，返回 `{ valid, value }`。
- `iframePlayer.mount(root, options)`：在容器内创建 `iframe`（`.iframe-player-iframe`）与加载层（`.iframe-player-loading`），返回 `player` 实例（省略 `mount` 或显式传入根节点时，会在内部创建 `.iframe-player-stage` 包装层以隔离折叠状态与根内控制按钮，并在缺少 `IntersectionObserver` / `isIntersecting` 能力时直接加载）：
  - `player.preload.add(handler)` / `remove(handler)`：在当前微任务收集异步前置处理器，全部完成后再展开（若开启 `autoExpand` 且期间未被用户手动切换）并进入视口观察；处理器可通过 `player.src` 改写待加载地址，单个处理器抛出异常时会回滚地址并继续执行其余处理器。
  - `player.iframe` / `player.overlay` / `player.container`：暴露创建的 DOM 节点与实际播放器容器，便于微件按需调整比例或类名。
  - `player.expand()` / `player.collapse()` / `player.toggle()` / `player.enterWidescreen()` / `player.exitWidescreen()`：手动控制展开与宽屏状态；可通过 `showText` / `hideText` 自定义切换按钮文案。

## 目录结构

```text
src/
├── index.ts              # 入口：引入样式并将运行时实例挂到 window.iframePlayer
├── index.css             # 公共 iframe 与加载层样式（含深色模式 color-scheme）
├── runtime.ts            # 组装懒加载控制器、宽屏注册表与播放器 API
├── player.ts             # mount() 主流程：创建节点、preload 调度、展开与宽屏控制
├── validateLength.ts     # CSS 长度校验纯函数
├── observer.ts           # 共享 IntersectionObserver 懒加载调度
├── widescreen.ts         # 共享 window resize 监听与宽屏尺寸计算
└── types.ts              # 公开 API 与配置项类型定义（全局声明见 src/@types/libIframePlayer.d.ts）
tests/                    # vitest（jsdom + istanbul 覆盖率）
scripts/
└── build.js              # Rolldown 构建、产物完整性检查与 --check-idempotent 幂等校验
```

## 构建与测试

依赖统一由仓库根目录管理，本包不设独立 `package.json`：

```bash
npm run package:build                                  # 构建全部源码包到 dist/_generated/gadgets/
node packages/libIframePlayer/scripts/build.js         # 只构建本包
node packages/libIframePlayer/scripts/build.js --check-idempotent
npx vue-tsc -p packages/tsconfig.json --noEmit
npx vitest run --coverage --root packages/libIframePlayer
npm run package:test                                   # 全包构建幂等检查 + 单元测试与覆盖率
```
