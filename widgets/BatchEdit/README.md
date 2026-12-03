# BatchEdit（构建试点）

源码引自[萌娘百科 Widget:BatchEdit（修订 8770980）](https://zh.moegirl.org.cn/index.php?title=Widget%3ABatchEdit&oldid=8770980)；原页列出的贡献者为 SaoMikoto、星海子，完整署名见[页面历史](https://zh.moegirl.org.cn/index.php?title=Widget%3ABatchEdit&action=history)。本站文本默认采用 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)；本次只拆分文件，不改变源码行为。

- `widget.wikitext`：保留原有的 `noinclude`、`includeonly`、Smarty 条件和标签。
- `script.js`：原 Widget 的内联脚本，保留原有的 `mw.util.addCSS(codexStyles)` 调用。
- `script.css`：从 `codexStyles` 拆出的日间、夜间和响应式样式。构建时填回 `script.js` 的 `/* WIDGET:JS-CSS */` 模板字面量占位点，而不是改成单独的 `<style>` 标签。只有直接打包进 `<style>` 的 CSS 才命名为 `style.css`。
- `definition.yaml`：预览目标站和页名，不是部署配置。

运行 `npm run test:widgets` 和 `npm run build:widgets -- BatchEdit`（省略名称会组装全部 Widget）。预览输出到被 Git 忽略的 `.cache/widget-preview/zh/BatchEdit.wikitext`，不进入 `dist/`。脚本只做语法检查，不执行 Widget。此试点不接站内同步，也不改 `MediaWiki:BatchEdit` 入口。

首次拆分时，预览输出与从源代码编辑框读取的 wikitext 逐字节相同。其 SHA-256 为 `fcc7472c222818eb0657baea0fd739dfafa1124f3384652823e3efc7ebefc53e`。
