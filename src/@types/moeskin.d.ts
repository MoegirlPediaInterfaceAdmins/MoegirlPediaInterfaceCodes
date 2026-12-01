/*
 * MoeSkin 皮肤提供的运行时类型。皮肤未随 ResourceLoader 模块发布类型声明，
 * 这里按仓库内既有调用的形态补充。本文件是全局脚本声明（不带 import/export）。
 */

/**
 * MoeSkin 皮肤 `moeskin.pagetools` 钩子的载荷：皮肤提供的页面工具列扩展点。
 * 仓库内 report / shortlink / InPageEdit-v2 等 gadget 均经 addPageToolsButton 挂按钮。
 * 类型名同时登记在根 eslint.config.js 的 globals 中（no-undef 识别不了 ambient 类型）。
 */
interface MoeSkinPageTools {
    /**
     * @param content 按钮内容（图标 HTML 字符串或 jQuery 节点）
     * @param title 按钮提示文案
     * @param section 工具列分组，既有调用均传 "extra"
     * @returns 按钮的 jQuery 节点
     */
    addPageToolsButton: (content: string | JQuery, title: string, section?: string) => JQuery;
}
