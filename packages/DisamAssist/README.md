# DisamAssist

在萌娘百科消歧义页上逐条处理入链。小工具的站点、页面类别和权限限制由根目录 `src/gadgets/DisamAssist/definition.yaml` 声明。Vue 和 Codex 由 ResourceLoader 加载。

## 使用与保存

从页面操作菜单启动。标题以「(消歧义页)」结尾时，可选择清理主题页或消歧义页的入链。页首显示来源页和待处理链接的维基文本。点击正文候选项旁的「链接至此处」，也可以手填目标、移除内链、跳过或复原。

「保存并关闭」将更改加入提交队列并关闭面板。「保存并重新整理」还会以相同目标开启新会话。**提交完成前请保持浏览器页面打开。** 队列独立于会话，排队中和提交中的页面不会重复处理。没有 `bot` 权限的用户两次提交至少间隔 20 秒。

个人 JS 可通过 `window.DisamAssistPreferences` 覆盖[默认偏好](src/preferences.ts)，例如 `window.DisamAssistPreferences = { radius: 1000, skipRedirects: false };`。`historySize` 默认保留最近 5 个有操作记录的页面，超出后自动提交最早的已检查页面。复原只影响尚未入队的记录。

## 维护

- `src/index.ts`、`app.ts` 和 `Panel.vue` 负责启动、会话切换、Codex 控件及后台进度。`markers.ts` 查找列表中的站内链接，供 Vue Teleport 挂载候选按钮。
- `src/session.ts` 管理预取、逐条处理与撤销。`wikitext.ts` 处理嵌套链接、显示文字和锚点。
- `src/api.ts` 负责入链分页、重定向、语言变体与带版本校验的读写。`queue.ts` 负责去重与限速。
- `scripts/build.js` 使用仓库共享的 Vue SFC 编译插件。样式放在 `src/index.css`，经仓库 PostCSS 链处理。

在仓库根目录依次运行 `npm run package:build`、`npm run package:test`。单独运行本包测试可用 `npx vitest run --root packages/DisamAssist`。完整生产构建使用 `npm run build`，生成的 `Gadget-DisamAssist.js` 和 `Gadget-DisamAssist.css` 不入库。
