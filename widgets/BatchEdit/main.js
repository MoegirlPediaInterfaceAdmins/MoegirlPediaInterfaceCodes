
"use strict";

(window.RLQ ||= []).push([
    ["jquery", "mediawiki.api", "mediawiki.base", "mediawiki.util", "mediawiki.Title", "mediawiki.user"],
    async () => {
        const pageName = mw.config.get("wgPageName");
        if (pageName !== "MediaWiki:BatchEdit") {
            return;
        }

        await $.ready;

        if (mw.config.get("skin") === "moeskin") {
            $(".latest-contributors").remove();
        }

        // 兼容不同皮肤（Vector 2022 / MoeSkin 等）的内容容器查找
        const $container = (() => {
            const $parserOutput = $("#mw-content-text > .mw-parser-output").first();
            if ($parserOutput.length > 0) {
                return $parserOutput;
            }
            const $anyParserOutput = $("#mw-content-text .mw-parser-output").first();
            if ($anyParserOutput.length > 0) {
                return $anyParserOutput;
            }
            const $contentText = $("#mw-content-text");
            if ($contentText.length > 0) {
                return $contentText;
            }
            return $("#moe-body-content, #bodyContent, .mw-body-content, main").first();
        })();

        // 彻底隐藏旧版占位元素
        $("#loading").removeAttr("class").addClass("be-legacy-hidden").hide();
        $("#progress").hide();
        const $legacyCurrent = $("#step");
        const $legacyTotal = $("#total");
        $("#ellipsis").hide();

        const api = new mw.Api();
        const userGroups = mw.config.get("wgUserGroups") || [];
        const userName = mw.config.get("wgUserName") || "";

        // 权限判定：仅限自确可用
        const isAutoconfirmedGroup = [
            "autoconfirmed",
            "confirmed",
            "patroller",
            "sysop",
            "staff",
            "bot",
            "flood",
        ].some((group) => userGroups.includes(group));

        const userRights = await (async () => {
            try {
                if (mw.user && typeof mw.user.getRights === "function") {
                    return await mw.user.getRights();
                }
            } catch {}
            return [];
        })();

        const canUseBatchEdit = isAutoconfirmedGroup || userRights.includes("autoconfirmed");
        const isSysopOrStaff = userGroups.includes("sysop") || userGroups.includes("staff");
        const initialBotRight =
            userRights.includes("bot") ||
            userGroups.includes("bot") ||
            userGroups.includes("flood");
        const initialCanExtractPrefixOrCat =
            ["patroller", "sysop", "staff", "bot", "flood"].some((g) => userGroups.includes(g)) ||
            userRights.includes("bot") ||
            userRights.includes("patrol");

        // 加载差异样式与可选站点语言库
        mw.loader.load(`${mw.config.get("wgScriptPath")}/load.php?modules=mediawiki.diff.styles&only=styles`, "text/css");
        if (mw.loader.getState("ext.gadget.site-lib") !== null) {
            await mw.loader.using(["ext.gadget.site-lib"]).catch(() => {});
        }

        // 尝试加载 MediaWiki 原生 Vue + Codex
        let Vue = null;
        let Codex = null;
        if (mw.loader.getState("vue") !== null && mw.loader.getState("@wikimedia/codex") !== null) {
            try {
                const loaded = await new Promise((resolve, reject) => {
                    mw.loader.using(
                        ["vue", "@wikimedia/codex"],
                        (require) => {
                            try {
                                resolve({
                                    Vue: require("vue"),
                                    Codex: require("@wikimedia/codex"),
                                });
                            } catch (e) {
                                reject(e);
                            }
                        },
                        reject,
                    );
                });
                if (loaded?.Vue && typeof loaded.Vue.createMwApp === "function" && loaded?.Codex) {
                    Vue = loaded.Vue;
                    Codex = loaded.Codex;
                }
            } catch (err) {
                console.warn("BatchEdit: @wikimedia/codex 加载失败，将使用 Codex 样式兜底界面。", err);
            }
        }

        const uls = (hans, hant, cn, tw, hk) => {
            if (typeof window.wgULS === "function") {
                return window.wgULS(hans, hant, cn, tw, hk);
            }
            const lang = (mw.config.get("wgUserVariant") || mw.config.get("wgUserLanguage") || "zh-hans").toLowerCase();
            if (lang.includes("tw")) return tw || hant || hans;
            if (lang.includes("hk") || lang.includes("mo")) return hk || tw || hant || hans;
            if (lang.includes("hant")) return hant || tw || hk || hans;
            return cn || hans;
        };

        const escapeHTML = (str) => mw.html.escape(String(str ?? ""));
        const toolName = uls("批量编辑工具", "批量編輯工具");

        const normalizeTitleText = (rawText) => {
            if (!rawText) return "";
            const clean = String(rawText).replace(/^\[\[:?|\]\]$/g, "").trim();
            if (!clean) return "";
            try {
                const t = mw.Title.newFromText(clean);
                if (t) return t.getPrefixedText();
            } catch {}
            return clean;
        };

        const copyToClipboard = async (text, hostEl = null) => {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
                try {
                    await navigator.clipboard.writeText(text);
                    return true;
                } catch {}
            }
            try {
                const mountTarget = hostEl || document.body;
                const el = document.createElement("textarea");
                el.value = text;
                el.setAttribute("readonly", "");
                el.style.position = "fixed";
                el.style.left = "-9999px";
                el.style.top = "0";
                mountTarget.appendChild(el);
                el.focus();
                el.select();
                const ok = document.execCommand("copy");
                mountTarget.removeChild(el);
                return ok;
            } catch {
                return false;
            }
        };

        const regexHelpItems = [
            {
                code: `/\\[\\[(?:Category|Cat|分[类類]):分类名(\\|[^\\[]*)?\\]\\]/gi`,
                desc: uls("匹配分类", "匹配分類"),
            },
            {
                code: `/\\{\\{(?:Template:|T:|[模样樣]板:)?模板名/gi`,
                desc: uls("匹配模板（不含内容）", "匹配模板（不含內容）"),
            },
            {
                code: `/^.*$/gs`,
                desc: uls("匹配全文", "匹配全文"),
            },
        ];

        const searchHelpItems = [
            {
                code: uls('linksto:"页面名" insource:"页面名"', 'linksto:"頁面名" insource:"頁面名"'),
                desc: uls("查找链入", "查找鏈入"),
            },
            {
                code: uls('hastemplate:"页面名" insource:"不含命名空间的页面名"', 'hastemplate:"頁面名" insource:"不含命名空間的頁面名"'),
                desc: uls("查找嵌入", "查找嵌入"),
            },
        ];

        // 注入基于 Codex Design Tokens 的响应式对齐样式（完整适配日间 / 夜间模式）
        const codexStyles = `
#loading.be-legacy-hidden {
    display: none !important;
}
.be-app {
    --be-bg: var(--background-color-base, #ffffff);
    --be-bg-subtle: var(--background-color-neutral-subtle, #f8f9fa);
    --be-bg-hover: var(--background-color-interactive-subtle, #eaecf0);
    --be-bg-progressive-soft: var(--background-color-progressive-subtle, #eaf3ff);
    --be-bg-success-soft: var(--background-color-success-subtle, #d5fdf4);
    --be-bg-warn-soft: var(--background-color-warning-subtle, #fef6e7);
    --be-bg-error-soft: var(--background-color-error-subtle, #ffe9e5);
    --be-text: var(--color-base, #202122);
    --be-text-emphasized: var(--color-emphasized, #101418);
    --be-text-subtle: var(--color-subtle, #54595d);
    --be-progressive: var(--color-progressive, #3366cc);
    --be-progressive-hover: var(--color-progressive--hover, #447ff5);
    --be-success: var(--color-success, #177860);
    --be-warn: var(--color-warning, #ab7f2a);
    --be-danger: var(--color-destructive, #d73333);
    --be-border: var(--border-color-subtle, #c8ccd1);
    --be-border-strong: var(--border-color-base, #a2a9b1);
    --be-border-progressive: var(--border-color-progressive, #3366cc);
    --be-radius: var(--border-radius-base, 2px);
    width: 100%;
    max-width: 100%;
    color: var(--be-text);
    line-height: 1.6;
    margin: 12px 0 28px;
}
html.skin-theme-clientpref-night .be-app,
html.skin-theme-clientpref-night .be-dialog-backdrop,
html.dark .be-app,
html.dark .be-dialog-backdrop,
html.dark #mw-teleport-target,
body.theme-dark .be-app,
body.theme-dark .be-dialog-backdrop,
body.theme-dark #mw-teleport-target,
html.theme-dark .be-app,
html.theme-dark .be-dialog-backdrop,
html.theme-dark #mw-teleport-target {
    color-scheme: dark;
    --background-color-base: #101418;
    --background-color-neutral: #27292d;
    --background-color-neutral-subtle: #202122;
    --background-color-interactive: #27292d;
    --background-color-interactive-subtle: #202122;
    --background-color-disabled: #27292d;
    --background-color-interactive-subtle--hover: #2d3036;
    --background-color-interactive-subtle--active: #363a42;
    --background-color-disabled-subtle: #202122;
    --background-color-input-binary--checked: #6ea8fe;
    --color-disabled-emphasized: #72777d;
    --border-color-input-binary: #54595d;
    --border-color-input-binary--hover: #8bb9fe;
    --border-color-input-binary--checked: #6ea8fe;
    --border-color-input-binary--disabled: #3a3f45;
    --background-color-progressive: #6ea8fe;
    --background-color-progressive--hover: #8bb9fe;
    --background-color-progressive--active: #5694f1;
    --background-color-progressive-subtle: rgba(110, 168, 254, 0.16);
    --background-color-destructive: #ff6b6b;
    --background-color-destructive--hover: #ff8787;
    --background-color-destructive--active: #fa5252;
    --background-color-destructive-subtle: rgba(255, 107, 107, 0.16);
    --background-color-error-subtle: rgba(255, 87, 87, 0.16);
    --background-color-warning-subtle: rgba(240, 173, 78, 0.16);
    --background-color-success-subtle: rgba(44, 169, 130, 0.16);
    --color-base: #eaecf0;
    --color-emphasized: #f8f9fa;
    --color-subtle: #a2a9b1;
    --color-placeholder: #72777d;
    --color-disabled: #72777d;
    --color-inverted: #101418;
    --color-progressive: #6ea8fe;
    --color-progressive--hover: #8bb9fe;
    --color-destructive: #ff6b6b;
    --color-error: #ff6b6b;
    --color-warning: #f5b942;
    --color-success: #4fd1a5;
    --border-color-base: #54595d;
    --border-color-subtle: #3a3f45;
    --border-color-interactive: #54595d;
    --border-color-disabled: #3a3f45;
    --border-color-progressive: #6ea8fe;
    --box-shadow-color-progressive--focus: #6ea8fe;
    --be-bg: var(--background-color-base, #101418);
    --be-bg-subtle: var(--background-color-neutral-subtle, #202122);
    --be-bg-hover: var(--background-color-interactive-subtle, #27292d);
    --be-bg-progressive-soft: var(--background-color-progressive-subtle, rgba(110, 168, 254, 0.16));
    --be-bg-success-soft: var(--background-color-success-subtle, rgba(44, 169, 130, 0.16));
    --be-bg-warn-soft: var(--background-color-warning-subtle, rgba(240, 173, 78, 0.16));
    --be-bg-error-soft: var(--background-color-error-subtle, rgba(255, 87, 87, 0.16));
    --be-text: var(--color-base, #eaecf0);
    --be-text-emphasized: var(--color-emphasized, #f8f9fa);
    --be-text-subtle: var(--color-subtle, #a2a9b1);
    --be-progressive: var(--color-progressive, #6ea8fe);
    --be-progressive-hover: var(--color-progressive--hover, #8bb9fe);
    --be-success: var(--color-success, #4fd1a5);
    --be-warn: var(--color-warning, #f5b942);
    --be-danger: var(--color-destructive, #ff6b6b);
    --be-border: var(--border-color-subtle, #3a3f45);
    --be-border-strong: var(--border-color-base, #54595d);
    --be-border-progressive: var(--border-color-progressive, #6ea8fe);
}

html.dark .be-app .cdx-select-vue__handle[disabled],
html.dark .be-app .cdx-select-vue--disabled .cdx-select-vue__handle,
html.dark .be-app .cdx-text-input__input:disabled,
html.dark .be-app .cdx-text-area__textarea:disabled,
html.dark .be-app select:disabled,
html.dark .be-app input:disabled,
html.dark .be-app textarea:disabled {
    background-color: #202122 !important;
    color: #72777d !important;
    border-color: #3a3f45 !important;
    -webkit-text-fill-color: #72777d !important;
}
html.dark .be-app .cdx-checkbox__input:not(:checked) + .cdx-checkbox__icon,
html.dark .be-app .cdx-radio__input:not(:checked) + .cdx-radio__icon {
    background-color: #101418 !important;
    border-color: #54595d !important;
}
html.dark .be-app .cdx-checkbox__input:disabled + .cdx-checkbox__icon,
html.dark .be-app .cdx-radio__input:disabled + .cdx-radio__icon {
    background-color: #202122 !important;
    border-color: #3a3f45 !important;
}
html.dark #mw-teleport-target .cdx-menu,
html.dark .be-app .cdx-menu {
    background-color: #101418;
    border-color: #54595d;
    color: #eaecf0;
}
@media (prefers-color-scheme: dark) {
    html.skin-theme-clientpref-os .be-app,
    html.skin-theme-clientpref-os .be-dialog-backdrop {
        --be-bg: var(--background-color-base, #101418);
        --be-bg-subtle: var(--background-color-neutral-subtle, #202122);
        --be-bg-hover: var(--background-color-interactive-subtle, #27292d);
        --be-bg-progressive-soft: var(--background-color-progressive-subtle, rgba(110, 168, 254, 0.16));
        --be-bg-success-soft: var(--background-color-success-subtle, rgba(44, 169, 130, 0.16));
        --be-bg-warn-soft: var(--background-color-warning-subtle, rgba(240, 173, 78, 0.16));
        --be-bg-error-soft: var(--background-color-error-subtle, rgba(255, 87, 87, 0.16));
        --be-text: var(--color-base, #eaecf0);
        --be-text-emphasized: var(--color-emphasized, #f8f9fa);
        --be-text-subtle: var(--color-subtle, #a2a9b1);
        --be-progressive: var(--color-progressive, #6ea8fe);
        --be-progressive-hover: var(--color-progressive--hover, #8bb9fe);
        --be-success: var(--color-success, #4fd1a5);
        --be-warn: var(--color-warning, #f5b942);
        --be-danger: var(--color-destructive, #ff6b6b);
        --be-border: var(--border-color-subtle, #3a3f45);
        --be-border-strong: var(--border-color-base, #54595d);
        --be-border-progressive: var(--border-color-progressive, #6ea8fe);
    }
}
.be-app *, .be-app *::before, .be-app *::after {
    box-sizing: border-box;
}
/* 修复 Codex 默认 min-width: 256px（含 __handle / __input）导致窄容器或 Grid 错位/溢出的问题 */
.be-app .cdx-text-input,
.be-app .cdx-text-input__input,
.be-app .cdx-select-vue,
.be-app .cdx-select-vue__handle,
.be-app .cdx-text-area,
.be-app .cdx-text-area__textarea {
    min-width: 0 !important;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
}
.be-app .cdx-field {
    display: flex;
    flex-direction: column;
    min-width: 0;
    max-width: 100%;
    margin-top: 0 !important;
}
.be-app .cdx-label__label {
    width: 100%;
}
.be-nav {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 16px;
    padding: 12px 16px;
    background-color: var(--be-bg-subtle);
    border: 1px solid var(--be-border);
    border-radius: var(--be-radius);
    align-items: center;
    justify-content: space-between;
}
.be-nav-links {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
}
.be-nav-label {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--be-text-subtle);
}
.be-nav-link {
    display: inline-flex;
    align-items: center;
    padding: 4px 10px;
    font-size: 0.8125rem;
    border-radius: var(--be-radius);
    background-color: var(--be-bg);
    border: 1px solid var(--be-border);
    color: var(--be-progressive);
    text-decoration: none;
    transition: background-color 0.15s ease, border-color 0.15s ease;
}
.be-nav-link:hover {
    background-color: var(--be-bg-progressive-soft);
    border-color: var(--be-border-progressive);
    text-decoration: none;
}
.be-role-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
}
.be-chip {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    font-size: 0.75rem;
    font-weight: 600;
    border-radius: 999px;
    border: 1px solid var(--be-border);
    background-color: var(--be-bg-subtle);
    color: var(--be-text);
    white-space: nowrap;
}
.be-chip--notice { background-color: var(--be-bg-progressive-soft); border-color: var(--be-border-progressive); color: var(--be-progressive); }
.be-chip--success { background-color: var(--be-bg-success-soft); border-color: var(--be-success); color: var(--be-success); }
.be-chip--warning { background-color: var(--be-bg-warn-soft); border-color: var(--be-warn); color: var(--be-warn); }
.be-chip--error { background-color: var(--be-bg-error-soft); border-color: var(--be-danger); color: var(--be-danger); }
.be-card {
    background-color: var(--be-bg);
    border: 1px solid var(--be-border);
    border-radius: var(--be-radius);
    padding: 18px;
    margin-bottom: 16px;
}
.be-form-grid {
    display: flex;
    flex-direction: column;
    gap: 16px;
}
.be-two-cols {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
    gap: 16px;
    align-items: start;
}
.be-two-cols > * {
    min-width: 0;
    max-width: 100%;
}
.be-field-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    width: 100%;
}
.be-field-controls {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
}
.be-code-textarea,
.be-code-textarea textarea {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 0.875rem;
}
.be-extract-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    height: 100%;
}
.be-extract-toolbar {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 8px;
    padding: 10px 12px;
    background-color: var(--be-bg-subtle);
    border: 1px solid var(--be-border);
    border-radius: var(--be-radius);
}
.be-extract-selects {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
    gap: 10px 12px;
    align-items: end;
}
.be-multiselect {
    position: relative;
    width: 100%;
    min-width: 0;
}
.be-multiselect-trigger {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
    min-height: 32px;
    padding: 4px 10px;
    font-size: 0.875rem;
    line-height: 1.4;
    color: var(--be-text);
    background-color: var(--be-bg);
    border: 1px solid var(--be-border-strong);
    border-radius: var(--be-radius);
    cursor: pointer;
    text-align: left;
    font-family: inherit;
}
.be-multiselect-trigger:hover:not(:disabled) {
    border-color: var(--be-border-progressive);
}
.be-multiselect-trigger:focus {
    outline: none;
    border-color: var(--be-border-progressive);
    box-shadow: inset 0 0 0 1px var(--be-border-progressive);
}
.be-multiselect-trigger:disabled {
    opacity: 0.55;
    cursor: not-allowed;
    background-color: var(--be-bg-subtle);
}
.be-multiselect-text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.be-multiselect-arrow {
    flex-shrink: 0;
    font-size: 0.75rem;
    color: var(--be-text-subtle);
}
.be-multiselect-menu {
    position: absolute;
    top: calc(100% + 2px);
    left: 0;
    right: 0;
    z-index: 60;
    background-color: var(--be-bg);
    border: 1px solid var(--be-border-strong);
    border-radius: var(--be-radius);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.14);
    padding: 4px 0;
}
.be-multiselect-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    font-size: 0.875rem;
    color: var(--be-text);
    cursor: pointer;
    user-select: none;
}
.be-multiselect-item:hover {
    background-color: var(--be-bg-hover);
}

.be-limit-combo {
    display: flex;
    gap: 6px;
    align-items: center;
}
.be-limit-combo > :first-child {
    flex: 1 1 auto;
    min-width: 0;
}
.be-app .be-limit-custom-input.cdx-text-input,
.be-app .be-limit-custom-input .cdx-text-input__input,
.be-limit-custom-input {
    width: 82px !important;
    min-width: 82px !important;
    flex: 0 0 82px;
}
.be-extract-btns {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
}
.be-options-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
    gap: 14px;
    align-items: end;
}
.be-options-row > * {
    min-width: 0;
    max-width: 100%;
}
@media (max-width: 680px) {
    .be-card {
        padding: 14px;
    }
}
.be-retry-box {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 8px;
    min-height: 32px;
    white-space: nowrap;
}
.be-app .be-retry-input.cdx-text-input,
.be-app .be-retry-input .cdx-text-input__input,
.be-retry-input {
    width: 68px !important;
    min-width: 68px !important;
    flex: 0 0 68px;
}
.be-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
}
.be-label {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--be-text);
}
.be-hint {
    font-size: 0.75rem;
    color: var(--be-text-subtle);
}
.be-native-input,
.be-native-textarea,
.be-native-select {
    width: 100%;
    padding: 6px 8px;
    font-size: 0.875rem;
    line-height: 1.5;
    color: var(--be-text);
    background-color: var(--be-bg);
    border: 1px solid var(--be-border-strong);
    border-radius: var(--be-radius);
    font-family: inherit;
}
.be-native-input:focus,
.be-native-textarea:focus,
.be-native-select:focus {
    outline: none;
    border-color: var(--be-border-progressive);
    box-shadow: inset 0 0 0 1px var(--be-border-progressive);
}
.be-native-input:disabled,
.be-native-textarea:disabled,
.be-native-select:disabled {
    opacity: 0.6;
    cursor: not-allowed;
    background-color: var(--be-bg-subtle);
}
.be-native-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 5px 12px;
    min-height: 32px;
    font-size: 0.875rem;
    font-weight: 700;
    border-radius: var(--be-radius);
    border: 1px solid var(--be-border-strong);
    background-color: var(--be-bg-subtle);
    color: var(--be-text);
    cursor: pointer;
}
.be-native-btn:hover:not(:disabled) { background-color: var(--be-bg-hover); }
.be-native-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.be-native-btn--progressive { background-color: var(--be-progressive); border-color: var(--be-progressive); color: #ffffff; }
.be-native-btn--progressive:hover:not(:disabled) { background-color: var(--be-progressive-hover); }
.be-native-btn--destructive { background-color: var(--be-danger); border-color: var(--be-danger); color: #ffffff; }
.be-native-btn--sm { min-height: 26px; padding: 3px 8px; font-size: 0.75rem; }
.be-notes {
    margin: 4px 0 0;
    padding-left: 20px;
    font-size: 0.8125rem;
    color: var(--be-text-subtle);
    line-height: 1.65;
}
.be-notes code {
    background-color: var(--be-bg-hover);
    color: var(--be-text);
    padding: 1px 5px;
    border-radius: 2px;
}
.be-actions-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--be-border);
}
.be-btn-group {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
}
.be-policy-hint {
    font-size: 0.8125rem;
    color: var(--be-text-subtle);
}
.be-progress-card {
    margin-bottom: 16px;
    padding: 14px 18px;
    background-color: var(--be-bg-progressive-soft);
    border: 1px solid var(--be-border-progressive);
    border-radius: var(--be-radius);
}
.be-progress-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--be-progressive);
    margin-bottom: 8px;
}
.be-progress-track {
    width: 100%;
    height: 8px;
    background-color: var(--be-bg);
    border: 1px solid var(--be-border);
    border-radius: 999px;
    overflow: hidden;
    margin-bottom: 6px;
}
.be-progress-fill {
    height: 100%;
    background-color: var(--be-progressive);
    transition: width 0.25s ease;
}
.be-card-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 14px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--be-border);
}
.be-card-title {
    font-size: 1rem;
    font-weight: 700;
    margin: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--be-text-emphasized);
}
.be-kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 10px;
    margin-bottom: 16px;
}
.be-kpi {
    padding: 10px 14px;
    background-color: var(--be-bg-subtle);
    border: 1px solid var(--be-border);
    border-radius: var(--be-radius);
}
.be-kpi-label { font-size: 0.75rem; color: var(--be-text-subtle); }
.be-kpi-val { font-size: 1.25rem; font-weight: 700; color: var(--be-text); margin-top: 2px; }
.be-kpi-val--success { color: var(--be-success); }
.be-kpi-val--subtle { color: var(--be-text-subtle); }
.be-kpi-val--error { color: var(--be-danger); }
.be-table-wrap { width: 100%; overflow-x: auto; }
.be-table { width: 100%; border-collapse: collapse; font-size: 0.875rem; background-color: var(--be-bg); }
.be-table th, .be-table td { padding: 8px 12px; border: 1px solid var(--be-border); text-align: left; vertical-align: middle; }
.be-table th { background-color: var(--be-bg-subtle); font-weight: 700; color: var(--be-text); white-space: nowrap; }
.be-table tr:hover td { background-color: var(--be-bg-hover); }
.be-row-actions {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
}
.be-row-remove-btn {
    min-width: 26px;
    min-height: 26px;
    padding: 0 6px;
    line-height: 1;
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--be-text-subtle);
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--be-radius);
    cursor: pointer;
}
.be-row-remove-btn:hover:not(:disabled) {
    color: var(--be-danger);
    border-color: var(--be-danger);
    background-color: var(--be-bg-error-soft);
}
.be-row-remove-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}
.be-empty-state {
    padding: 24px;
    text-align: center;
    color: var(--be-text-subtle);
    font-size: 0.875rem;
    background-color: var(--be-bg-subtle);
    border: 1px dashed var(--be-border-strong);
    border-radius: var(--be-radius);
}
.be-status-wrap { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.be-return-msg { font-size: 0.8125rem; color: var(--be-text-subtle); word-break: break-word; }
.be-return-msg--error { color: var(--be-danger); }
.be-dialog-wide { max-width: min(92vw, 960px) !important; width: 100% !important; }
.be-dialog-text { white-space: pre-wrap; word-break: break-word; line-height: 1.65; margin: 0; }
.be-dialog-html { line-height: 1.65; }
.be-diff-container {
    max-height: 65vh;
    overflow: auto;
    border: 1px solid var(--be-border);
    border-radius: var(--be-radius);
    padding: 8px;
    background-color: var(--be-bg);
}
.be-dialog-html ul { margin: 0; padding-left: 20px; line-height: 1.8; }
.be-dialog-html code { background-color: var(--be-bg-hover); color: var(--be-text); padding: 1px 5px; border-radius: 2px; }
.be-regex-list {
    list-style: none !important;
    margin: 0 !important;
    padding: 0 !important;
    display: flex;
    flex-direction: column;
    gap: 8px;
}
.be-regex-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    background-color: var(--be-bg-subtle);
    border: 1px solid var(--be-border);
    border-radius: var(--be-radius);
}
.be-regex-item-main {
    word-break: break-all;
    line-height: 1.5;
}
.be-regex-item-main code {
    background-color: var(--be-bg-hover);
    color: var(--be-text);
    padding: 1px 5px;
    border-radius: 2px;
}
.be-copy-regex-btn {
    flex-shrink: 0;
}
.be-help-more {
    margin: 12px 0 0;
    font-size: 0.875rem;
    color: var(--be-text-subtle);
}
.be-msg-error {
    padding: 14px 18px;
    border-radius: var(--be-radius);
    border: 1px solid var(--be-danger);
    background-color: var(--be-bg-error-soft);
    color: var(--be-danger);
    margin: 12px 0;
}
.be-dialog-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9999;
    background: rgba(0, 0, 0, 0.55);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
}
.be-dialog-box {
    width: 100%;
    max-width: 560px;
    background-color: var(--be-bg);
    color: var(--be-text);
    border: 1px solid var(--be-border);
    border-radius: var(--be-radius);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.25);
    overflow: hidden;
}
.be-dialog-box--wide { max-width: min(92vw, 960px); }
.be-dialog-header { display: flex; justify-content: space-between; align-items: center; padding: 14px 18px; border-bottom: 1px solid var(--be-border); font-weight: 700; font-size: 1rem; }
.be-dialog-body { padding: 16px 18px; max-height: 70vh; overflow: auto; }
.be-dialog-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--be-border); }
`;
        mw.util.addCSS(codexStyles);

        // 1. 无权限拦截
        if (!canUseBatchEdit) {
            try {
                await api.loadMessagesIfMissing([
                    "Permissionserrors",
                    "Permissionserrorstext-withaction",
                    "Badaccess-groups",
                    "Group-autoconfirmed",
                ]);
            } catch {}
            const permTitle = mw.message("Permissionserrors").exists() ? mw.msg("Permissionserrors") : "权限错误";
            $("#firstHeading").text(permTitle);
            document.title = permTitle;
            $("#siteSub, #contentSub").remove();

            $container.html(
                `<div class="be-app"><div class="be-msg-error">` +
                `<p style="margin:0 0 6px;font-weight:700;">${escapeHTML(uls("您尚未成为自动确认用户，无权使用批量编辑工具！", "您尚未成為自動確認用戶，無權使用批量編輯工具！"))}</p>` +
                `<p style="margin:0;">${escapeHTML(uls("本工具仅限自动确认用户（autoconfirmed）及以上群组使用。", "本工具僅限自動確認用戶（autoconfirmed）及以上群組使用。"))}</p>` +
                `</div></div>`,
            );
            return;
        }

        const navigationLinks = [
            {
                href: mw.util.getUrl("Special:最近更改"),
                title: "Special:最近更改",
                text: uls("Special:最近更改", "Special:最近更改"),
            },
            ...(isSysopOrStaff
                ? [
                      {
                          href: mw.util.getUrl("Special:替换文本"),
                          title: "Special:替换文本",
                          text: uls("Special:替换文本", "Special:替換文本"),
                      },
                      {
                          href: mw.util.getUrl("Special:批量正则编辑"),
                          title: "Special:批量正则编辑",
                          text: uls("Special:批量正则编辑", "Special:批量正則編輯"),
                      },
                  ]
                : []),
        ];

        $("#firstHeading").text(uls("批量编辑页面", "批量編輯頁面"));
        document.title = `${uls("批量编辑页面", "批量編輯頁面")} - 萌娘百科 万物皆可萌的百科全书`;
        $("#siteSub, #contentSub").remove();

        // 构建命名空间选项列表
        const namespaceMenuItems = (() => {
            const items = [{ label: uls("全部命名空间", "全部命名空間"), value: "*" }];
            const formattedNs = mw.config.get("wgFormattedNamespaces") || {};
            const nsIds = Object.keys(formattedNs)
                .map((k) => Number(k))
                .filter((n) => Number.isInteger(n) && n >= 0)
                .sort((a, b) => a - b);
            for (const id of nsIds) {
                const name = formattedNs[String(id)];
                items.push({
                    label: id === 0 ? uls("（主命名空间）", "（主命名空間）") : `${name} (${id})`,
                    value: String(id),
                });
            }
            return items;
        })();

        // 根据重定向设置筛选页面列表（用于分类提取与高级搜索）
        const filterTitlesByRedirect = async (titles, redirectMode) => {
            if (redirectMode === "all" || titles.length === 0) return titles;
            const filtered = [];
            const chunkSize = 50;
            for (let i = 0; i < titles.length; i += chunkSize) {
                const chunk = titles.slice(i, i + chunkSize);
                const res = await api.post({
                    action: "query",
                    titles: chunk.join("|"),
                    prop: "info",
                    formatversion: "2",
                });
                const pages = res?.query?.pages || [];
                const redirectMap = new Map();
                for (const p of pages) {
                    if (p && p.title) {
                        redirectMap.set(p.title, Boolean(p.redirect));
                    }
                }
                for (const t of chunk) {
                    const isRedir = redirectMap.get(t) || false;
                    if (redirectMode === "nonredirects" && !isRedir) {
                        filtered.push(t);
                    } else if (redirectMode === "redirects" && isRedir) {
                        filtered.push(t);
                    }
                }
            }
            return filtered;
        };

        const resolveCustomLimit = (limitMode, customLimitVal) => {
            if (limitMode !== "custom") return null;
            const n = parseInt(customLimitVal, 10);
            return Number.isFinite(n) && n > 0 ? n : 100;
        };

        // 提取前缀页面
        const fetchPrefixPages = async (rawPrefix, redirectMode = "all", limitMode = "max", customLimitVal = "", nsFilter = "*") => {
            const clean = String(rawPrefix || "").replace(/^\[\[:?|\]\]$/g, "").trim();
            if (!clean) return { displayPrefix: "", members: [] };

            let ns = nsFilter !== "*" ? Number(nsFilter) : 0;
            let prefixKey = clean;
            const idx = clean.indexOf(":");
            if (idx !== -1) {
                const maybeNsText = clean.slice(0, idx).trim();
                const rest = clean.slice(idx + 1);
                try {
                    const testTitle = mw.Title.newFromText(`${maybeNsText}:A`);
                    if (testTitle && testTitle.getNamespaceId() !== 0) {
                        ns = testTitle.getNamespaceId();
                        prefixKey = rest;
                    } else if (/^(?:main|主|条目|條目)$/i.test(maybeNsText)) {
                        ns = 0;
                        prefixKey = rest;
                    }
                } catch {}
            }

            const members = [];
            let apcontinue = undefined;
            const customLimit = resolveCustomLimit(limitMode, customLimitVal);
            const loopAll = limitMode === "unlimited" || customLimit !== null;

            do {
                const remaining = customLimit !== null ? customLimit - members.length : null;
                if (remaining !== null && remaining <= 0) break;

                const params = {
                    action: "query",
                    list: "allpages",
                    apnamespace: ns,
                    apprefix: prefixKey,
                    apfilterredir: redirectMode,
                    aplimit: remaining !== null && remaining <= 500 ? String(remaining) : "max",
                    formatversion: "2",
                };
                if (apcontinue) params.apcontinue = apcontinue;
                const res = await api.post(params);
                const list = res?.query?.allpages || [];
                for (const item of list) {
                    if (item.title) members.push(item.title);
                    if (customLimit !== null && members.length >= customLimit) break;
                }
                if (customLimit !== null && members.length >= customLimit) break;
                apcontinue = loopAll ? res?.continue?.apcontinue : undefined;
            } while (apcontinue);

            return { displayPrefix: clean, members };
        };

        // 提取分类下页面
        const fetchCategoryMembers = async (categoryTitle, redirectMode = "all", limitMode = "max", customLimitVal = "", nsFilter = "*") => {
            let normCat = normalizeTitleText(categoryTitle);
            if (!/^(?:Category|Cat|分类|分類):/i.test(normCat)) {
                normCat = `Category:${normCat}`;
            } else {
                normCat = normCat.replace(/^(?:Cat|分类|分類):/i, "Category:");
            }

            const rawMembers = [];
            let cmcontinue = undefined;
            const customLimit = resolveCustomLimit(limitMode, customLimitVal);
            const loopAll = limitMode === "unlimited" || customLimit !== null;

            do {
                const remaining = customLimit !== null ? customLimit - rawMembers.length : null;
                if (remaining !== null && remaining <= 0) break;

                const params = {
                    action: "query",
                    list: "categorymembers",
                    cmtitle: normCat,
                    cmlimit: remaining !== null && remaining <= 500 ? String(remaining) : "max",
                    formatversion: "2",
                };
                if (nsFilter !== "*") params.cmnamespace = nsFilter;
                if (cmcontinue) params.cmcontinue = cmcontinue;
                const res = await api.post(params);
                const list = res?.query?.categorymembers || [];
                for (const item of list) {
                    if (item.title) rawMembers.push(item.title);
                    if (customLimit !== null && rawMembers.length >= customLimit) break;
                }
                if (customLimit !== null && rawMembers.length >= customLimit) break;
                cmcontinue = loopAll ? res?.continue?.cmcontinue : undefined;
            } while (cmcontinue);

            const members = await filterTitlesByRedirect(rawMembers, redirectMode);
            return { normCat, members };
        };

        // 高级搜索页面列表
        const fetchSearchPages = async (rawQuery, redirectMode = "all", limitMode = "max", customLimitVal = "", nsFilter = "*") => {
            const cleanQuery = String(rawQuery || "").trim();
            if (!cleanQuery) return { query: "", members: [] };

            const rawMembers = [];
            let sroffset = undefined;
            const customLimit = resolveCustomLimit(limitMode, customLimitVal);
            const loopAll = limitMode === "unlimited" || customLimit !== null;

            do {
                const remaining = customLimit !== null ? customLimit - rawMembers.length : null;
                if (remaining !== null && remaining <= 0) break;

                const params = {
                    action: "query",
                    list: "search",
                    srsearch: cleanQuery,
                    srnamespace: nsFilter || "*",
                    srprop: "",
                    srlimit: remaining !== null && remaining <= 500 ? String(remaining) : "max",
                    formatversion: "2",
                };
                if (sroffset !== undefined) params.sroffset = sroffset;
                const res = await api.post(params);
                const list = res?.query?.search || [];
                for (const item of list) {
                    if (item.title) rawMembers.push(item.title);
                    if (customLimit !== null && rawMembers.length >= customLimit) break;
                }
                if (customLimit !== null && rawMembers.length >= customLimit) break;
                sroffset = loopAll ? res?.continue?.sroffset : undefined;
            } while (sroffset !== undefined);

            const members = await filterTitlesByRedirect(rawMembers, redirectMode);
            return { query: cleanQuery, members };
        };

        // 查找链入页面（支持隐藏链入、隐藏嵌入、隐藏重定向与命名空间过滤）
        const fetchWhatLinksHere = async (
            rawTarget,
            {
                redirectMode = "all",
                limitMode = "max",
                customLimitVal = "",
                nsFilter = "*",
                hideLinks = false,
                hideTransclusions = false,
                hideRedirects = false,
            } = {},
        ) => {
            const normTitle = normalizeTitleText(rawTarget);
            if (!normTitle) return { target: "", members: [] };
            if (hideLinks && hideTransclusions) return { target: normTitle, members: [] };
            if (hideRedirects && redirectMode === "redirects") return { target: normTitle, members: [] };

            const effectiveRedir = hideRedirects ? "nonredirects" : redirectMode;
            const customLimit = resolveCustomLimit(limitMode, customLimitVal);
            const loopAll = limitMode === "unlimited" || customLimit !== null;
            const resultSet = new Set();

            const queryList = async (listName, titleParam, continueParam, nsParam, limitParam, filterRedirParam) => {
                let cont = undefined;
                do {
                    const remaining = customLimit !== null ? customLimit - resultSet.size : null;
                    if (remaining !== null && remaining <= 0) break;
                    const params = {
                        action: "query",
                        list: listName,
                        [titleParam]: normTitle,
                        [filterRedirParam]: effectiveRedir,
                        [limitParam]: remaining !== null && remaining <= 500 ? String(remaining) : "max",
                        formatversion: "2",
                    };
                    if (nsFilter !== "*") params[nsParam] = nsFilter;
                    if (cont) params[continueParam] = cont;
                    const res = await api.post(params);
                    const list = res?.query?.[listName] || [];
                    for (const item of list) {
                        if (item.title) resultSet.add(item.title);
                        if (customLimit !== null && resultSet.size >= customLimit) break;
                    }
                    if (customLimit !== null && resultSet.size >= customLimit) break;
                    cont = loopAll ? res?.continue?.[continueParam] : undefined;
                } while (cont);
            };

            if (!hideLinks) {
                await queryList("backlinks", "bltitle", "blcontinue", "blnamespace", "bllimit", "blfilterredir");
            }
            if (!hideTransclusions && (customLimit === null || resultSet.size < customLimit)) {
                await queryList("embeddedin", "eititle", "eicontinue", "einamespace", "eilimit", "eifilterredir");
            }

            return { target: normTitle, members: [...resultSet] };
        };

        const fetchPageSource = async (title) => {
            const res = await api.post({
                action: "query",
                prop: "revisions",
                titles: title,
                rvprop: "content",
                rvslots: "main",
                formatversion: "2",
            });
            const page = res?.query?.pages?.[0];
            if (!page || page.missing || page.invalid) throw "missingtitle";
            const content = page?.revisions?.[0]?.slots?.main?.content;
            if (typeof content !== "string") throw "missingtitle";
            return content;
        };

        const fetchDiffHTML = async (fromText, toText) => {
            const res = await api.post({
                action: "compare",
                fromslots: "main",
                "fromtext-main": fromText,
                toslots: "main",
                "totext-main": toText,
                formatversion: "2",
            });
            const body = res?.compare?.body;
            if (!body) {
                return `<div style="padding:12px;color:var(--be-text-subtle);">${escapeHTML(uls("前后的内容完全一致，无差异。", "前後的內容完全一致，無差異。"))}</div>`;
            }
            return (
                `<div class="be-diff-container">` +
                `<table class="diff diff-contentalign-left" style="width:100%;">` +
                `<colgroup><col class="diff-marker"><col class="diff-content"><col class="diff-marker"><col class="diff-content"></colgroup>` +
                `<tbody>${body}</tbody>` +
                `</table>` +
                `</div>`
            );
        };

        const postWithCsrf = (payload) =>
            new Promise((resolve) => {
                api.postWithToken("csrf", payload).then(
                    (data) => resolve({ ok: true, data }),
                    (code, obj) => resolve({ ok: false, code, obj }),
                );
            });

        // 优先挂载原生 Codex Vue 应用
        let mountedCodexVue = false;
        if (Vue && Codex) {
            try {
                const mountEl = document.createElement("div");
                $container.prepend(mountEl);

                const FallbackInfoChip = {
                    props: { status: { type: String, default: "notice" } },
                    template: `<span class="be-chip" :class="'be-chip--' + status"><slot /></span>`,
                };
                const FallbackProgressBar = { template: `<div></div>` };

                const app = Vue.createMwApp({
                    data() {
                        return {
                            userGroups,
                            userName,
                            isSysopOrStaff,
                            hasBotRight: initialBotRight,
                            selfFloodActive: false,

                            editFrom: "",
                            changeTo: "",
                            useRegex: false,
                            pageList: "",
                            extractInput: "",
                            namespaceFilter: "*",
                            redirectFilter: "all",
                            searchLimitMode: "max",
                            customSearchLimit: "100",
                            hideLinks: false,
                            hideTransclusions: false,
                            hideRedirects: false,
                            whatlinksMenuOpen: false,
                            namespaceMenuItems,
                            extraSummary: "",
                            intervalInput: initialBotRight ? "0" : "20",
                            watchlist: "nochange",
                            useRetry: false,
                            retryTimes: "2",

                            redirectMenuItems: [
                                { label: uls("所有页面", "所有頁面"), value: "all" },
                                { label: uls("不包含重定向", "不包含重定向"), value: "nonredirects" },
                                { label: uls("仅重定向", "僅重定向"), value: "redirects" },
                            ],
                            limitMenuItems: [
                                { label: uls("单次上限 (max)", "單次上限 (max)"), value: "max" },
                                { label: uls("无上限（循环搜索到底）", "無上限（循環搜索到底）"), value: "unlimited" },
                                { label: uls("自定义数量", "自定義數量"), value: "custom" },
                            ],
                            watchMenuItems: [
                                { label: uls("不更改 (nochange)", "不更改 (nochange)"), value: "nochange" },
                                { label: uls("与参数设置同步 (preferences)", "與參數設置同步 (preferences)"), value: "preferences" },
                                { label: uls("加入监视列表 (watch)", "加入監視列表 (watch)"), value: "watch" },
                                { label: uls("取消监视 (unwatch)", "取消監視 (unwatch)"), value: "unwatch" },
                            ],

                            isExecuting: false,
                            isResolvingPages: false,
                            extractingType: "",
                            previewingTitle: "",
                            currentAction: "waiting",
                            isStopped: false,
                            stopDisabled: false,
                            waitTimer: null,
                            waitResolver: null,

                            editRows: [],
                            stepCount: 0,
                            totalCount: 0,
                            successCount: 0,
                            nochangeCount: 0,
                            failedCount: 0,
                            hasRunOnce: false,
                            lastReportText: "",

                            regexHelpItems,
                            searchHelpItems,
                            copiedRegexIndex: -1,
                            copiedSearchIndex: -1,

                            dialog: {
                                open: false,
                                title: "",
                                text: "",
                                html: "",
                                isRegexHelp: false,
                                isSearchHelp: false,
                                wide: false,
                                primaryAction: null,
                                defaultAction: null,
                                resolver: null,
                            },

                            navigationLinks,
                            links: {
                                botPolicy: mw.util.getUrl("萌娘百科:机器用户"),
                                ratelimitApi: `${mw.config.get("wgScriptPath")}/api.php?action=query&meta=userinfo&uiprop=ratelimits`,
                                searchHelp: mw.util.getUrl("Help:搜索/搜索代码"),
                            },
                        };
                    },
                    computed: {
                        canExtractPrefixOrCategory() {
                            return initialCanExtractPrefixOrCat || this.hasBotRight || this.selfFloodActive;
                        },
                        isPageListEmpty() {
                            return String(this.pageList || "").trim().length === 0;
                        },
                        canUseExtractor() {
                            return this.isPageListEmpty && !this.isExecuting && !this.isResolvingPages;
                        },
                        whatlinksDisplayText() {
                            const selected = [];
                            if (this.hideLinks) selected.push(uls("隐藏链入", "隱藏鏈入"));
                            if (this.hideTransclusions) selected.push(uls("隐藏嵌入", "隱藏嵌入"));
                            if (this.hideRedirects) selected.push(uls("隐藏重定向", "隱藏重定向"));
                            return selected.length > 0 ? selected.join("、") : uls("默认（全部包含）", "默認（全部包含）");
                        },
                        extractLabel() {
                            return this.canExtractPrefixOrCategory
                                ? uls("页面提取与搜索", "頁面提取與搜索")
                                : uls("页面搜索与链入", "頁面搜索與鏈入");
                        },
                        extractDescription() {
                            return this.canExtractPrefixOrCategory
                                ? uls("仅当待编辑页面列表为空时可用；每行一项，多行将依次执行多次提取或搜索", "僅當待編輯頁面列表為空時可用；每行一項，多行將依次執行多次提取或搜索")
                                : uls("仅当待编辑页面列表为空时可用；每行一项，多行将依次执行多次搜索或链入查询", "僅當待編輯頁面列表為空時可用；每行一項，多行將依次執行多次搜索或鏈入查詢");
                        },
                        extractPlaceholder() {
                            return this.canExtractPrefixOrCategory
                                ? uls("每行输入一个前缀、分类（如 Category:萌娘百科）或高级搜索语法…\n（仅在左侧“待编辑页面列表”为空时可输入并提取）", "每行輸入一個前綴、分類（如 Category:萌娘百科）或高級搜索語法…\n（僅在左側「待編輯頁面列表」為空時可輸入並提取）")
                                : uls("每行输入一个高级搜索语法或要查找链入的页面标题…\n（仅在左侧“待编辑页面列表”为空时可输入并查询）", "每行輸入一個高級搜索語法或要查找鏈入的頁面標題…\n（僅在左側「待編輯頁面列表」為空時可輸入並查詢）");
                        },
                        progressPercent() {
                            if (!this.totalCount) return 0;
                            return Math.round((this.stepCount / this.totalCount) * 100);
                        },
                        progressTitle() {
                            return uls(
                                "共 " + this.totalCount + " 个页面，正在执行批量编辑，请勿关闭页面…",
                                "共 " + this.totalCount + " 個頁面，正在執行批量編輯，請勿關閉頁面…",
                            );
                        },
                        policyHintText() {
                            if (this.hasBotRight) return uls("当前持有 bot 权限：无速率与页面数量限制", "當前持有 bot 權限：無速率與頁面數量限制");
                            if (this.isSysopOrStaff) return uls("管理员/STAFF 提示：编辑超过 10 页时支持一键自授权 2 小时临时机器用户（flood）", "管理員/STAFF 提示：編輯超過 10 頁時支持一鍵自授權 2 小時臨時機器用戶（flood）");
                            return uls("速率提示：非机器用户单次请勿超过 50 页，且速率勿超过每分钟 3 页（间隔 ≥ 20 秒）", "速率提示：非機器用戶單次請勿超過 50 頁，且速率勿超過每分鐘 3 頁（間隔 ≥ 20 秒）");
                        },
                        roleBadges() {
                            const list = [];
                            if (this.userGroups.includes("staff")) list.push({ text: "Staff 站务", status: "error" });
                            if (this.userGroups.includes("sysop")) list.push({ text: "Sysop 管理员", status: "error" });
                            if (this.userGroups.includes("patroller")) list.push({ text: "Patroller 维护姬", status: "notice" });
                            if (this.userGroups.includes("autoconfirmed") || this.userGroups.includes("confirmed")) {
                                list.push({ text: "Autoconfirmed 自确用户", status: "success" });
                            }
                            if (this.selfFloodActive) {
                                list.push({ text: uls("已临时授权 Flood（2小时）", "已臨時授權 Flood（2小時）"), status: "warning" });
                            } else if (this.hasBotRight) {
                                list.push({ text: "Bot / Flood（无速率限制）", status: "warning" });
                            }
                            return list;
                        },
                    },
                    mounted() {
                        this._onDocClickWhatlinks = (e) => {
                            if (this.whatlinksMenuOpen && this.$refs.whatlinksSelectWrap && !this.$refs.whatlinksSelectWrap.contains(e.target)) {
                                this.whatlinksMenuOpen = false;
                            }
                        };
                        document.addEventListener("click", this._onDocClickWhatlinks);
                    },
                    beforeUnmount() {
                        if (this._onDocClickWhatlinks) {
                            document.removeEventListener("click", this._onDocClickWhatlinks);
                        }
                    },
                    methods: {
                        uls,
                        openDialog({ title, text = "", html = "", isRegexHelp = false, isSearchHelp = false, wide = false, primaryLabel = null, primaryActionType = "progressive", defaultLabel = null }) {
                            return new Promise((resolve) => {
                                this.dialog.title = title || toolName;
                                this.dialog.text = text;
                                this.dialog.html = html;
                                this.dialog.isRegexHelp = isRegexHelp;
                                this.dialog.isSearchHelp = isSearchHelp;
                                this.dialog.wide = wide;
                                this.dialog.primaryAction = primaryLabel ? { label: primaryLabel, actionType: primaryActionType } : null;
                                this.dialog.defaultAction = defaultLabel ? { label: defaultLabel } : null;
                                this.dialog.resolver = resolve;
                                this.dialog.open = true;
                            });
                        },
                        showAlert(message, title = toolName, { isHtml = false, isRegexHelp = false, isSearchHelp = false, wide = false, closeOnly = false, noFooter = false } = {}) {
                            return this.openDialog({
                                title,
                                text: isHtml || isRegexHelp || isSearchHelp ? "" : String(message ?? ""),
                                html: isHtml ? String(message ?? "") : "",
                                isRegexHelp,
                                isSearchHelp,
                                wide,
                                primaryLabel: noFooter || closeOnly ? null : uls("确定", "確定"),
                                primaryActionType: "progressive",
                                defaultLabel: !noFooter && closeOnly ? uls("关闭", "關閉") : null,
                            });
                        },
                        showConfirm(message, title = toolName, { isHtml = false } = {}) {
                            return this.openDialog({
                                title,
                                text: isHtml ? "" : String(message ?? ""),
                                html: isHtml ? String(message ?? "") : "",
                                primaryLabel: uls("确定", "確定"),
                                primaryActionType: "progressive",
                                defaultLabel: uls("取消", "取消"),
                            });
                        },
                        onDialogPrimary() {
                            const r = this.dialog.resolver;
                            this.dialog.resolver = null;
                            this.dialog.open = false;
                            if (r) r(true);
                        },
                        onDialogDefault() {
                            const r = this.dialog.resolver;
                            this.dialog.resolver = null;
                            this.dialog.open = false;
                            if (r) r(false);
                        },
                        onDialogOpenChange(val) {
                            this.dialog.open = val;
                            if (!val && this.dialog.resolver) {
                                const r = this.dialog.resolver;
                                this.dialog.resolver = null;
                                r(false);
                            }
                        },
                        showRegexHelp() {
                            this.copiedRegexIndex = -1;
                            this.showAlert("", uls("常用正则表达式", "常用正則表達式"), { isRegexHelp: true, noFooter: true });
                        },
                        async copyRegexItem(code, idx, event) {
                            const hostEl = event?.currentTarget?.parentElement || null;
                            await copyToClipboard(code, hostEl);
                            this.copiedRegexIndex = idx;
                            mw.notify(uls(`已复制正则：${code}`, `已複製正則：${code}`), { type: "info" });
                            setTimeout(() => {
                                if (this.copiedRegexIndex === idx) this.copiedRegexIndex = -1;
                            }, 1500);
                        },
                        showSearchHelp() {
                            this.copiedSearchIndex = -1;
                            this.showAlert("", uls("常用高级搜索", "常用高級搜索"), { isSearchHelp: true, noFooter: true });
                        },
                        async copySearchItem(code, idx, event) {
                            const hostEl = event?.currentTarget?.parentElement || null;
                            await copyToClipboard(code, hostEl);
                            this.copiedSearchIndex = idx;
                            mw.notify(uls(`已复制搜索语法：${code}`, `已複製搜索語法：${code}`), { type: "info" });
                            setTimeout(() => {
                                if (this.copiedSearchIndex === idx) this.copiedSearchIndex = -1;
                            }, 1500);
                        },
                        async clearPageList() {
                            if (this.isExecuting || this.isPageListEmpty) return;
                            const allPending = this.editRows.length > 0 && this.editRows.every((r) => r.status === "pending");
                            if (allPending) {
                                const confirmed = await this.showConfirm(
                                    uls("当前明细表中的所有页面均为待处理状态，确定要清空待编辑页面列表吗？", "當前明細表中的所有頁面均為待處理狀態，確定要清空待編輯頁面列表嗎？"),
                                );
                                if (!confirmed) return;
                            }
                            this.pageList = "";
                        },
                        removeRow(title) {
                            if (this.isExecuting) return;
                            this.editRows = this.editRows.filter((r) => r.title !== title);
                            const remaining = this.splitCleanList(this.pageList).filter((t) => t !== title);
                            this.pageList = remaining.join("\n");
                        },
                        splitCleanList(rawText) {
                            return String(rawText || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean).map(normalizeTitleText).filter(Boolean);
                        },
                        splitRawLines(rawText) {
                            return String(rawText || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
                        },
                        syncPageListToTable() {
                            const finalTitles = [...new Set(this.splitCleanList(this.pageList))];
                            const existingMap = new Map(this.editRows.map((r) => [r.title, r]));
                            this.editRows = finalTitles.map(
                                (title) => existingMap.get(title) || { title, status: "pending", message: "", newrevid: null },
                            );
                            return finalTitles;
                        },
                        async previewRowDiff(rawTitle) {
                            const title = normalizeTitleText(rawTitle);
                            if (!title || this.isExecuting || this.previewingTitle) return;
                            const searchPattern = await this.solveSearchPattern(this.editFrom, this.useRegex);
                            if (!searchPattern) return;

                            const replaceStr = String(this.changeTo ?? "");
                            this.previewingTitle = rawTitle;
                            try {
                                const source = await fetchPageSource(title);
                                const newText = source.replaceAll(searchPattern, replaceStr);
                                const diffTableHTML = await fetchDiffHTML(source, newText);
                                await this.showAlert(diffTableHTML, uls(`预览【${title}】的更改`, `預覽【${title}】的更改`), { isHtml: true, wide: true, closeOnly: true });
                            } catch (err) {
                                const errMsg = err === "missingtitle" ? uls("页面不存在", "頁面不存在") : String(err?.message || err);
                                await this.showAlert(uls(`预览出错：${errMsg}`, `預覽出錯：${errMsg}`));
                            } finally {
                                this.previewingTitle = "";
                            }
                        },
                        async runExtractPages(mode) {
                            if (!this.canUseExtractor) return;
                            if ((mode === "prefix" || mode === "category") && !this.canExtractPrefixOrCategory) return;

                            if (mode === "whatlinks" && this.hideLinks && this.hideTransclusions) {
                                await this.showAlert(uls("不能同时勾选“隐藏链入”和“隐藏嵌入”！", "不能同時勾選「隱藏鏈入」和「隱藏嵌入」！"));
                                return;
                            }

                            const lines = this.splitRawLines(this.extractInput);
                            if (lines.length === 0) {
                                await this.showAlert(
                                    mode === "prefix"
                                        ? uls("请输入要提取的页面前缀！", "請輸入要提取的頁面前綴！")
                                        : mode === "category"
                                          ? uls("请输入要提取的分类！", "請輸入要提取的分類！")
                                          : mode === "whatlinks"
                                            ? uls("请输入要查找链入的目标页面标题！", "請輸入要查找鏈入的目標頁面標題！")
                                            : uls("请输入要搜索的关键词或语法！", "請輸入要搜索的關鍵詞或語法！"),
                                );
                                return;
                            }

                            if (this.searchLimitMode === "custom") {
                                const parsed = parseInt(this.customSearchLimit, 10);
                                if (!Number.isFinite(parsed) || parsed <= 0) {
                                    await this.showAlert(uls("请输入有效的自定义搜索上限数量（正整数）！", "請輸入有效的自定義搜索上限數量（正整數）！"));
                                    return;
                                }
                            }

                            this.isResolvingPages = true;
                            this.extractingType = mode;
                            const pageSet = new Set();

                            try {
                                for (const line of lines) {
                                    try {
                                        if (mode === "prefix") {
                                            const { displayPrefix, members } = await fetchPrefixPages(line, this.redirectFilter, this.searchLimitMode, this.customSearchLimit, this.namespaceFilter);
                                            for (const m of members) pageSet.add(m);
                                            mw.notify(
                                                members.length > 0
                                                    ? uls(`获取到前缀【${displayPrefix}】的页面 ${members.length} 个。`, `獲取到前綴【${displayPrefix}】的頁面 ${members.length} 個。`)
                                                    : uls(`前缀【${displayPrefix}】下没有匹配的页面。`, `前綴【${displayPrefix}】下沒有匹配的頁面。`),
                                                { type: members.length > 0 ? "info" : "warn" },
                                            );
                                        } else if (mode === "category") {
                                            const { normCat, members } = await fetchCategoryMembers(line, this.redirectFilter, this.searchLimitMode, this.customSearchLimit, this.namespaceFilter);
                                            for (const m of members) pageSet.add(m);
                                            mw.notify(
                                                members.length > 0
                                                    ? uls(`获取到【${normCat}】内的页面 ${members.length} 个。`, `獲取到【${normCat}】內的頁面 ${members.length} 個。`)
                                                    : uls(`【${normCat}】内没有匹配的页面。`, `【${normCat}】內沒有匹配的頁面。`),
                                                { type: members.length > 0 ? "info" : "warn" },
                                            );
                                        } else if (mode === "search") {
                                            const { query, members } = await fetchSearchPages(line, this.redirectFilter, this.searchLimitMode, this.customSearchLimit, this.namespaceFilter);
                                            for (const m of members) pageSet.add(m);
                                            mw.notify(
                                                members.length > 0
                                                    ? uls(`搜索【${query}】获取到页面 ${members.length} 个。`, `搜索【${query}】獲取到頁面 ${members.length} 個。`)
                                                    : uls(`搜索【${query}】未找到匹配的页面。`, `搜索【${query}】未找到匹配的頁面。`),
                                                { type: members.length > 0 ? "info" : "warn" },
                                            );
                                        } else if (mode === "whatlinks") {
                                            const { target, members } = await fetchWhatLinksHere(line, {
                                                redirectMode: this.redirectFilter,
                                                limitMode: this.searchLimitMode,
                                                customLimitVal: this.customSearchLimit,
                                                nsFilter: this.namespaceFilter,
                                                hideLinks: this.hideLinks,
                                                hideTransclusions: this.hideTransclusions,
                                                hideRedirects: this.hideRedirects,
                                            });
                                            for (const m of members) pageSet.add(m);
                                            mw.notify(
                                                members.length > 0
                                                    ? uls(`查找到链入【${target}】的页面 ${members.length} 个。`, `查找到鏈入【${target}】的頁面 ${members.length} 個。`)
                                                    : uls(`未找到链入【${target}】的页面。`, `未找到鏈入【${target}】的頁面。`),
                                                { type: members.length > 0 ? "info" : "warn" },
                                            );
                                        }
                                    } catch (err) {
                                        const msg = err === "http" ? uls("网络连接出错", "網路連接出錯") : String(err?.message || err);
                                        mw.notify(uls(`提取【${line}】出错：${msg}`, `提取【${line}】出錯：${msg}`), { type: "error" });
                                    }
                                }

                                const finalTitles = [...pageSet];
                                if (finalTitles.length > 0) {
                                    this.pageList = finalTitles.join("\n");
                                    this.syncPageListToTable();
                                }
                            } finally {
                                this.isResolvingPages = false;
                                this.extractingType = "";
                            }
                        },
                        async solveSearchPattern(rawFrom, isRegex) {
                            if (!rawFrom) {
                                await this.showAlert(uls("请输入要替换的原文字！", "請輸入要替換的原文字！"));
                                return null;
                            }
                            if (!isRegex) return rawFrom;
                            const parts = String(rawFrom).match(/^\/(.*)\/([gimsuy]*)$/s);
                            if (!parts) {
                                await this.showAlert(uls("正则表达式格式有误！\n请使用斜线包裹（例如 /pattern/g），且必须包含 g 修饰符。", "正則表達式格式有誤！\n請使用斜線包裹（例如 /pattern/g），且必須包含 g 修飾符。"));
                                return null;
                            }
                            const [, pattern, flags] = parts;
                            if (!flags.includes("g")) {
                                await this.showAlert(uls("正则表达式必须包含全局匹配 (g) 修饰符！", "正則表達式必須包含全域匹配 (g) 修飾符！"));
                                return null;
                            }
                            try {
                                return new RegExp(pattern, flags);
                            } catch (err) {
                                await this.showAlert(uls(`正则表达式解析失败：\n${err.message || err}`, `正則表達式解析失敗：\n${err.message || err}`));
                                return null;
                            }
                        },
                        async grantSelfFlood() {
                            try {
                                await api.postWithToken("userrights", {
                                    action: "userrights",
                                    user: this.userName,
                                    add: "flood",
                                    expiry: "2 hours",
                                    reason: "[[MediaWiki:BatchEdit|批量编辑]]：临时启用机器用户",
                                    tags: this.hasBotRight ? "BatchTool|Bot" : "BatchTool",
                                    formatversion: "2",
                                });
                                this.hasBotRight = true;
                                this.selfFloodActive = true;
                                this.intervalInput = "0";
                                mw.notify(uls("已成功自授权 2 小时机器用户（flood）！", "已成功自授權 2 小時機器用戶（flood）！"), { type: "success" });
                                return true;
                            } catch (err) {
                                const errInfo = err?.error?.info || String(err);
                                await this.showAlert(uls(`自动授权机器用户失败：${errInfo}\n将继续以当前身份执行。`, `自動授權機器用戶失敗：${errInfo}\n將繼續以當前身份執行。`));
                                return false;
                            }
                        },
                        async revokeSelfFlood() {
                            try {
                                await api.postWithToken("userrights", {
                                    action: "userrights",
                                    user: this.userName,
                                    remove: "flood",
                                    reason: "[[MediaWiki:BatchEdit|批量编辑]]：批量编辑完成，移除临时机器用户",
                                    tags: this.hasBotRight ? "BatchTool|Bot" : "BatchTool",
                                    formatversion: "2",
                                });
                                this.selfFloodActive = false;
                                if (!this.userGroups.includes("bot")) this.hasBotRight = false;
                                mw.notify(uls("已取消临时机器用户（flood）。", "已取消臨時機器用戶（flood）。"), { type: "info" });
                                return true;
                            } catch (err) {
                                const errInfo = err?.error?.info || String(err);
                                await this.showAlert(uls(`移除临时机器用户失败：${errInfo}`, `移除臨時機器用戶失敗：${errInfo}`));
                                return false;
                            }
                        },
                        waitInterval(ms) {
                            return new Promise((resolve) => {
                                this.waitResolver = resolve;
                                this.waitTimer = setTimeout(() => {
                                    this.waitTimer = null;
                                    this.waitResolver = null;
                                    resolve();
                                }, ms);
                            });
                        },
                        setExecutingState(running) {
                            this.isExecuting = running;
                            if (running) {
                                this.stopDisabled = false;
                                window.onbeforeunload = () => true;
                            } else {
                                this.currentAction = "waiting";
                                if (this.waitTimer) { clearTimeout(this.waitTimer); this.waitTimer = null; }
                                if (this.waitResolver) { const r = this.waitResolver; this.waitResolver = null; r(); }
                                window.onbeforeunload = () => null;
                            }
                        },
                        async executeSingleEdit(row, searchPattern, replaceStr, extraSummary, watchlist) {
                            const enableRetry = this.useRetry;
                            const maxRetryCount = Math.max(0, Number(this.retryTimes) || 0);
                            let retryTimes = 0;

                            const fromSummaryDisplay = String(searchPattern).replace(/\n/g, "↵");
                            const toSummaryDisplay = String(replaceStr).replace(/\n/g, "↵");
                            const fullSummary = `[[MediaWiki:BatchEdit|批量编辑]]：【${fromSummaryDisplay}】→【${toSummaryDisplay}】${extraSummary ? `：${extraSummary}` : ""}`;

                            do {
                                try {
                                    if (this.isStopped) return { status: "failed", message: uls("已手动终止", "已手動終止") };
                                    this.currentAction = "getting";
                                    const source = await fetchPageSource(row.title);
                                    const replacedSource = source.replaceAll(searchPattern, replaceStr);

                                    if (source === replacedSource) {
                                        this.currentAction = "waiting";
                                        return { status: "nochange", message: uls("编辑前后无变化", "編輯前後無變化") };
                                    }
                                    if (this.isStopped) {
                                        this.currentAction = "waiting";
                                        return { status: "failed", message: uls("已手动终止", "已手動終止") };
                                    }

                                    this.currentAction = "editing";
                                    const payload = {
                                        format: "json",
                                        formatversion: "2",
                                        action: "edit",
                                        title: row.title,
                                        text: replacedSource,
                                        summary: fullSummary,
                                        watchlist,
                                        minor: true,
                                        nocreate: true,
                                        tags: this.hasBotRight ? "BatchTool|Bot" : "BatchTool",
                                    };
                                    if (this.hasBotRight) payload.bot = true;

                                    const attempt = await postWithCsrf(payload);
                                    this.currentAction = "waiting";

                                    if (attempt.ok) {
                                        const editInfo = attempt.data?.edit || {};
                                        if (editInfo.result === "Success") {
                                            if (editInfo.nochange !== undefined) {
                                                return { status: "nochange", message: uls("内容无变化 (nochange)", "內容無變化 (nochange)") };
                                            }
                                            return { status: "success", message: uls("编辑完成", "編輯完成"), newrevid: editInfo.newrevid || null };
                                        }
                                        if (editInfo.abusefilter) {
                                            return {
                                                status: "failed",
                                                message: uls(`被滥用过滤器 #${editInfo.abusefilter.id} 阻止（${editInfo.abusefilter.description || ""}）`, `被濫用過濾器 #${editInfo.abusefilter.id} 阻止（${editInfo.abusefilter.description || ""}）`),
                                            };
                                        }
                                        return {
                                            status: "failed",
                                            message: uls(`编辑失败：${JSON.stringify(editInfo)}`, `編輯失敗：${JSON.stringify(editInfo)}`),
                                        };
                                    }
                                    throw {
                                        code: String(attempt.obj?.error?.code || attempt.code || "error"),
                                        info: attempt.obj?.error?.info || "",
                                    };
                                } catch (err) {
                                    this.currentAction = "waiting";
                                    const code = typeof err === "string" ? err : err?.code || "error";
                                    const info = typeof err === "object" && err?.info ? err.info : "";

                                    if (code === "http" && enableRetry && retryTimes < maxRetryCount) {
                                        retryTimes += 1;
                                        row.status = "running";
                                        row.message = uls(`网络连接出错，正在重试（${retryTimes}/${maxRetryCount}）…`, `網路連接出錯，正在重試（${retryTimes}/${maxRetryCount}）…`);
                                        continue;
                                    }

                                    let errorMessage = "";
                                    switch (code) {
                                        case "missingtitle": errorMessage = uls("页面不存在", "頁面不存在"); break;
                                        case "http": errorMessage = uls("网络连接出错", "網路連接出錯"); break;
                                        case "protectedpage": errorMessage = uls("页面被保护", "頁面被保護"); break;
                                        case "ratelimited": errorMessage = uls("触发速率限制 (ratelimited)", "觸發速率限制 (ratelimited)"); break;
                                        default: errorMessage = info ? `[${code}] ${info}` : String(code);
                                    }
                                    return { status: "failed", message: errorMessage };
                                }
                            } while (retryTimes <= maxRetryCount);

                            return { status: "failed", message: uls("超过最大重试次数", "超過最大重試次數") };
                        },
                        async runBatchEditTask(isRetryMode = false) {
                            if (this.currentAction !== "waiting" || this.isExecuting) return;

                            const searchPattern = await this.solveSearchPattern(this.editFrom, this.useRegex);
                            if (!searchPattern) return;

                            const replaceStr = String(this.changeTo ?? "");
                            if (!isRetryMode && !String(this.pageList || "").trim()) {
                                await this.showAlert(uls("请输入待编辑页面列表（或使用右侧工具提取页面）！", "請輸入待編輯頁面列表（或使用右側工具提取頁面）！"));
                                return;
                            }

                            const targetTitles = isRetryMode
                                ? this.editRows.filter((r) => r.status === "failed").map((r) => r.title)
                                : this.syncPageListToTable();

                            if (targetTitles.length === 0) {
                                await this.showAlert(uls("没有找到需要编辑的页面！", "沒有找到需要編輯的頁面！"));
                                return;
                            }

                            const rawIntervalVal = String(this.intervalInput ?? "").trim();
                            let intervalSec = rawIntervalVal === "" ? 20 : Math.max(0, Number(rawIntervalVal));
                            if (Number.isNaN(intervalSec)) intervalSec = 20;

                            const pageCount = targetTitles.length;
                            const editsPerMinute = intervalSec <= 0 ? Infinity : 60 / intervalSec;

                            let selfGrantedFlood = false;
                            if (!this.hasBotRight) {
                                if (this.isSysopOrStaff) {
                                    if (pageCount > 10) {
                                        const wantFlood = await this.showConfirm(
                                            uls(
                                                `您本次计划批量编辑 ${pageCount} 个页面（已超过 10 页）。\n建议临时授权机器用户（flood）以避免近期更改刷屏并豁免速率限制。\n\n是否立即为您自授权 2 小时的机器用户（flood）？`,
                                                `您本次計劃批量編輯 ${pageCount} 個頁面（已超過 10 頁）。\n建議臨時授權機器用戶（flood）以避免近期更改刷屏並豁免速率限制。\n\n是否立即為您自授權 2 小時的機器用戶（flood）？`,
                                            ),
                                        );
                                        if (wantFlood) {
                                            selfGrantedFlood = await this.grantSelfFlood();
                                            if (selfGrantedFlood) intervalSec = Math.max(0, Number(this.intervalInput) || 0);
                                        }
                                    }
                                } else if (pageCount > 50 || editsPerMinute > 3) {
                                    const rateDesc =
                                        intervalSec <= 0
                                            ? uls("无间隔（远超每分钟 3 页）", "無間隔（遠超每分鐘 3 頁）")
                                            : uls(`约 ${editsPerMinute.toFixed(1)} 页/分钟（间隔 ${intervalSec} 秒）`, `約 ${editsPerMinute.toFixed(1)} 頁/分鐘（間隔 ${intervalSec} 秒）`);
                                    const warnHtml =
                                        `<p style="margin:0 0 8px;color:var(--be-danger);font-weight:700;">${escapeHTML(uls("⚠️ 批量编辑规模或速率超限警告", "⚠️ 批量編輯規模或速率超限警告"))}</p>` +
                                        `<p style="margin:0 0 8px;">${escapeHTML(uls(`您当前未持有机器用户，本次待编辑页面数为 ${pageCount} 页，设置速率为 ${rateDesc}。`, `您當前未持有機器用戶，本次待編輯頁面數為 ${pageCount} 頁，設置速率為 ${rateDesc}。`))}</p>` +
                                        `<p style="margin:0 0 8px;">${uls("根据萌娘百科机器用户方针，非机器用户批量编辑<b>超过 50 个页面</b>或速率<b>超过每分钟 3 个页面（间隔小于 20 秒）</b>时，请先前往", "根據萌娘百科機器用戶方針，非機器用戶批量編輯<b>超過 50 個頁面</b>或速率<b>超過每分鐘 3 個頁面（間隔小於 20 秒）</b>時，請先前往")} <a target="_blank" href="${mw.util.getUrl("萌娘百科_talk:讨论版/权限变更")}"><b>${uls("权限变更版", "權限變更版")}</b></a> ${uls("申请机器用户！", "申請機器用戶！")}</p>` +
                                        `<p style="margin:0;">${escapeHTML(uls("是否仍要继续提交？", "是否仍要繼續提交？"))}</p>`;
                                    const proceedWarn = await this.showConfirm(warnHtml, uls("警告", "警告"), { isHtml: true });
                                    if (!proceedWarn) return;
                                }
                            }

                            const responsibilityHtml = `<p style="margin:0;">${uls("请确认您的编辑内容。若因输入不当而产生错误，请自行<ruby>承担后果<rp>(</rp><rt>料理后事</rt><rp>)</rp></ruby>。", "請確認您的編輯內容。若因輸入不當而產生錯誤，請自行承擔後果。")}</p>`;
                            const confirmed = await this.showConfirm(responsibilityHtml, uls("提醒", "提醒"), { isHtml: true });
                            if (!confirmed) {
                                if (selfGrantedFlood) {
                                    const wantRevokeNow = await this.showConfirm(
                                        uls("您已取消本次批量编辑，是否立即取消刚才自授权的机器用户（flood）？", "您已取消本次批量編輯，是否立即取消剛才自授權的機器用戶（flood）？"),
                                    );
                                    if (wantRevokeNow) await this.revokeSelfFlood();
                                }
                                return;
                            }

                            const extraSummary = String(this.extraSummary || "").trim();
                            const watchlist = String(this.watchlist || "nochange");
                            const intervalMs = intervalSec * 1000;

                            this.isStopped = false;
                            this.setExecutingState(true);
                            this.stepCount = 0;
                            this.totalCount = pageCount;
                            this.successCount = 0;
                            this.nochangeCount = 0;
                            this.failedCount = 0;
                            this.hasRunOnce = true;

                            $legacyTotal.text(pageCount);
                            $legacyCurrent.text(0);

                            const reportLines = [
                                `=== 批量编辑报告（共 ${pageCount} 个页面） ===`,
                                `查找：${String(searchPattern)}`,
                                `替换为：${replaceStr}`,
                            ];
                            const rowByTitle = new Map(this.editRows.map((r) => [r.title, r]));

                            try {
                                for (let i = 0; i < targetTitles.length; i++) {
                                    if (this.isStopped) break;
                                    const title = targetTitles[i];
                                    let row = rowByTitle.get(title);
                                    if (!row) {
                                        row = { title, status: "pending", message: "", newrevid: null };
                                        rowByTitle.set(title, row);
                                        this.editRows.push(row);
                                    }

                                    row.status = "running";
                                    row.message = uls("正在读取与编辑…", "正在讀取與編輯…");

                                    const outcome = await this.executeSingleEdit(row, searchPattern, replaceStr, extraSummary, watchlist);
                                    this.stepCount += 1;
                                    row.status = outcome.status;
                                    row.message = outcome.message;
                                    row.newrevid = outcome.newrevid || null;

                                    if (outcome.status === "success") this.successCount += 1;
                                    else if (outcome.status === "nochange") this.nochangeCount += 1;
                                    else this.failedCount += 1;

                                    reportLines.push(`* [[${title}]]：${outcome.status} — ${outcome.message}`);
                                    $legacyCurrent.text(this.stepCount);

                                    if (this.isStopped) break;
                                    if (outcome.status === "success" && intervalMs > 0 && this.stepCount < pageCount) {
                                        await this.waitInterval(intervalMs);
                                    }
                                }

                                this.lastReportText = reportLines.join("\n");
                                mw.notify(
                                    this.isStopped
                                        ? uls(`批量编辑已终止：已完成 ${this.successCount} 个，无变化 ${this.nochangeCount} 个，出错 ${this.failedCount} 个。`, `批量編輯已終止：已完成 ${this.successCount} 個，無變化 ${this.nochangeCount} 個，出錯 ${this.failedCount} 個。`)
                                        : uls(`批量编辑完毕：已完成 ${this.successCount} 个，无变化 ${this.nochangeCount} 个，出错 ${this.failedCount} 个。`, `批量編輯完畢：已完成 ${this.successCount} 個，無變化 ${this.nochangeCount} 個，出錯 ${this.failedCount} 個。`),
                                    { title: toolName, type: this.isStopped || this.failedCount > 0 ? "warn" : "info" },
                                );
                            } finally {
                                const wasStopped = this.isStopped;
                                this.isStopped = false;
                                this.setExecutingState(false);

                                if (selfGrantedFlood) {
                                    const wantRevoke = await this.showConfirm(
                                        uls(
                                            wasStopped ? "批量编辑任务已终止。\n是否立即取消刚才自授权的机器用户（flood）？" : "批量编辑任务已结束。\n是否立即取消刚才自授权的机器用户（flood）？",
                                            wasStopped ? "批量編輯任務已終止。\n是否立即取消剛才自授權的機器用戶（flood）？" : "批量編輯任務已結束。\n是否立即取消剛才自授權的機器用戶（flood）？",
                                        ),
                                    );
                                    if (wantRevoke) await this.revokeSelfFlood();
                                }
                            }
                        },
                        stopTask() {
                            this.stopDisabled = true;
                            this.isStopped = true;
                            if (this.currentAction === "waiting") {
                                if (this.waitTimer) { clearTimeout(this.waitTimer); this.waitTimer = null; }
                                if (this.waitResolver) { const r = this.waitResolver; this.waitResolver = null; r(); }
                            }
                        },
                        async copyReport() {
                            if (!this.lastReportText) return;
                            await copyToClipboard(this.lastReportText);
                            mw.notify(uls("执行结果报告已复制到剪贴板。", "執行結果報告已複製到剪貼簿。"), { type: "info" });
                        },
                        getPageUrl(title) { return mw.util.getUrl(title); },
                        getHistoryUrl(title) { return `${mw.config.get("wgScript")}?title=${encodeURIComponent(title)}&action=history`; },
                        getDiffUrl(revid) { return `${mw.config.get("wgScript")}?diff=${revid}`; },
                        getStatusChipType(status) {
                            if (status === "running") return "notice";
                            if (status === "success") return "success";
                            if (status === "failed") return "error";
                            return "notice";
                        },
                        getStatusText(row) {
                            if (row.status === "pending") return uls("待处理", "待處理");
                            if (row.status === "running") return row.message || uls("处理中…", "處理中…");
                            if (row.status === "success") return `✓ ${uls("已完成", "已完成")}`;
                            if (row.status === "nochange") return `○ ${uls("无变化", "無變化")}`;
                            return `✕ ${uls("出错", "出錯")}`;
                        },
                    },
                    template: `
                        <div class="be-app" id="beAppRoot">
                            <nav class="be-nav">
                                <div class="be-nav-links">
                                    <span class="be-nav-label">{{ uls("快捷导航：", "快捷導航：") }}</span>
                                    <a v-for="item in navigationLinks" :key="item.title" class="be-nav-link" target="_blank" :href="item.href" :title="item.title">{{ item.text }}</a>
                                </div>
                                <div class="be-role-badges">
                                    <cdx-info-chip v-for="badge in roleBadges" :key="badge.text" :status="badge.status">{{ badge.text }}</cdx-info-chip>
                                </div>
                            </nav>

                            <div class="be-card">
                                <div class="be-form-grid">
                                    <div class="be-two-cols">
                                        <cdx-field>
                                            <template #label>
                                                <div class="be-field-top">
                                                    <span>{{ uls("原文字（查找内容）", "原文字（查找內容）") }}</span>
                                                    <div class="be-field-controls">
                                                        <cdx-checkbox v-model="useRegex" :inline="true" :disabled="isExecuting">{{ uls("使用正则表达式", "使用正則表達式") }}</cdx-checkbox>
                                                        <cdx-button size="small" type="button" :disabled="isExecuting" @click="showRegexHelp">{{ uls("常用正则", "常用正則") }}</cdx-button>
                                                    </div>
                                                </div>
                                            </template>
                                            <template #description>{{ uls("普通文本直接输入；正则需勾选上方复选框", "普通文本直接輸入；正則需勾選上方複選框") }}</template>
                                            <cdx-text-area v-model="editFrom" class="be-code-textarea" :rows="4" :disabled="isExecuting" :placeholder="uls('请输入要查找的原文字，若勾选正则请使用 /pattern/g 格式…', '請輸入要查找的原文字，若勾選正則請使用 /pattern/g 格式…')"></cdx-text-area>
                                        </cdx-field>

                                        <cdx-field>
                                            <template #label>{{ uls("替换为（新内容）", "替換為（新內容）") }}</template>
                                            <template #description>{{ uls("换行请直接按回车，勿填 \\\\n（正则支持 $1 捕获组）", "換行請直接按回車，勿填 \\\\n（正則支持 $1 捕獲組）") }}</template>
                                            <cdx-text-area v-model="changeTo" class="be-code-textarea" :rows="4" :disabled="isExecuting" :placeholder="uls('请输入替换后的文本（留空代表删除匹配文字）…', '請輸入替換後的文本（留空代表刪除匹配文字）…')"></cdx-text-area>
                                        </cdx-field>
                                    </div>

                                    <div class="be-two-cols">
                                        <cdx-field>
                                            <template #label>
                                                <div class="be-field-top">
                                                    <span>{{ uls("待编辑页面列表", "待編輯頁面列表") }}</span>
                                                    <div class="be-field-controls">
                                                        <cdx-button size="small" type="button" action="progressive" weight="primary" :disabled="isExecuting || isResolvingPages" @click="syncPageListToTable">{{ uls("同步待编辑列表至明细表", "同步待編輯列表至明細表") }}</cdx-button>
                                                        <cdx-button size="small" type="button" action="destructive" weight="primary" :disabled="isExecuting || isPageListEmpty" @click="clearPageList">{{ uls("清空", "清空") }}</cdx-button>
                                                    </div>
                                                </div>
                                            </template>
                                            <template #description>{{ uls("每行一个页面标题（清空此列表后可使用右侧提取/搜索框）", "每行一個頁面標題（清空此列表後可使用右側提取/搜索框）") }}</template>
                                            <cdx-text-area v-model="pageList" :rows="10" :disabled="isExecuting" :placeholder="uls('请输入页面标题，每行一个…', '請輸入頁面標題，每行一個…')"></cdx-text-area>
                                        </cdx-field>

                                        <div class="be-extract-panel">
                                            <cdx-field>
                                                <template #label>
                                                    <div class="be-field-top">
                                                        <span>{{ extractLabel }}</span>
                                                        <div class="be-field-controls">
                                                            <cdx-button size="small" type="button" :disabled="isExecuting" @click="showSearchHelp">{{ uls("常用高级搜索", "常用高級搜索") }}</cdx-button>
                                                        </div>
                                                    </div>
                                                </template>
                                                <template #description>{{ extractDescription }}</template>
                                                <cdx-text-area v-model="extractInput" :rows="5" :disabled="!canUseExtractor" :placeholder="extractPlaceholder"></cdx-text-area>
                                            </cdx-field>

                                            <div class="be-extract-toolbar">
                                                <div class="be-extract-selects">
                                                    <cdx-field>
                                                        <template #label>{{ uls("命名空间", "命名空間") }}</template>
                                                        <cdx-select v-model:selected="namespaceFilter" :menu-items="namespaceMenuItems" :disabled="!canUseExtractor"></cdx-select>
                                                    </cdx-field>
                                                    <cdx-field>
                                                        <template #label>{{ uls("重定向筛选", "重定向篩選") }}</template>
                                                        <cdx-select v-model:selected="redirectFilter" :menu-items="redirectMenuItems" :disabled="!canUseExtractor"></cdx-select>
                                                    </cdx-field>
                                                    <cdx-field>
                                                        <template #label>{{ uls("搜索上限数量", "搜索上限數量") }}</template>
                                                        <div class="be-limit-combo">
                                                            <cdx-select v-model:selected="searchLimitMode" :menu-items="limitMenuItems" :disabled="!canUseExtractor"></cdx-select>
                                                            <cdx-text-input v-if="searchLimitMode === 'custom'" v-model="customSearchLimit" class="be-limit-custom-input" input-type="number" min="1" step="1" :disabled="!canUseExtractor" :placeholder="uls('数量', '數量')"></cdx-text-input>
                                                        </div>
                                                    </cdx-field>
                                                    <cdx-field>
                                                        <template #label>{{ uls("链入选项", "鏈入選項") }}</template>
                                                        <div class="be-multiselect" ref="whatlinksSelectWrap">
                                                            <button type="button" class="be-multiselect-trigger" :disabled="!canUseExtractor" @click.stop="whatlinksMenuOpen = !whatlinksMenuOpen">
                                                                <span class="be-multiselect-text">{{ whatlinksDisplayText }}</span>
                                                                <span class="be-multiselect-arrow">▾</span>
                                                            </button>
                                                            <div v-if="whatlinksMenuOpen && canUseExtractor" class="be-multiselect-menu" @click.stop>
                                                                <label class="be-multiselect-item"><input type="checkbox" v-model="hideLinks"><span>{{ uls("隐藏链入", "隱藏鏈入") }}</span></label>
                                                                <label class="be-multiselect-item"><input type="checkbox" v-model="hideTransclusions"><span>{{ uls("隐藏嵌入", "隱藏嵌入") }}</span></label>
                                                                <label class="be-multiselect-item"><input type="checkbox" v-model="hideRedirects"><span>{{ uls("隐藏重定向", "隱藏重定向") }}</span></label>
                                                            </div>
                                                        </div>
                                                    </cdx-field>
                                                </div>
                                                <div class="be-extract-btns">
                                                    <cdx-button v-if="canExtractPrefixOrCategory" type="button" size="small" :disabled="!canUseExtractor" @click="runExtractPages('prefix')">
                                                        {{ isResolvingPages && extractingType === 'prefix' ? uls("正在提取前缀…", "正在提取前綴…") : uls("提取前缀页面", "提取前綴頁面") }}
                                                    </cdx-button>
                                                    <cdx-button v-if="canExtractPrefixOrCategory" type="button" size="small" :disabled="!canUseExtractor" @click="runExtractPages('category')">
                                                        {{ isResolvingPages && extractingType === 'category' ? uls("正在提取分类…", "正在提取分類…") : uls("提取分类下页面", "提取分類下頁面") }}
                                                    </cdx-button>
                                                    <cdx-button type="button" size="small" :disabled="!canUseExtractor" @click="runExtractPages('search')">
                                                        {{ isResolvingPages && extractingType === 'search' ? uls("正在搜索页面…", "正在搜索頁面…") : uls("高级搜索页面列表", "高級搜索頁面列表") }}
                                                    </cdx-button>
                                                    <cdx-button type="button" size="small" :disabled="!canUseExtractor" @click="runExtractPages('whatlinks')">
                                                        {{ isResolvingPages && extractingType === 'whatlinks' ? uls("正在查找链入…", "正在查找鏈入…") : uls("查找链入页面", "查找鏈入頁面") }}
                                                    </cdx-button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    <div class="be-options-row">
                                        <cdx-field :optional="true">
                                            <template #label>{{ uls("附加编辑摘要", "附加編輯摘要") }}</template>
                                            <cdx-text-input v-model="extraSummary" maxlength="200" :disabled="isExecuting" :placeholder="uls('自动附加在批量编辑摘要末尾…', '自動附加在批量編輯摘要末尾…')"></cdx-text-input>
                                        </cdx-field>

                                        <cdx-field>
                                            <template #label>{{ uls("编辑间隔（秒）", "編輯間隔（秒）") }}</template>
                                            <cdx-text-input v-model="intervalInput" input-type="number" min="0" step="1" :disabled="isExecuting" placeholder="20"></cdx-text-input>
                                        </cdx-field>

                                        <cdx-field>
                                            <template #label>{{ uls("监视列表设置", "監視列表設置") }}</template>
                                            <cdx-select v-model:selected="watchlist" :menu-items="watchMenuItems" :disabled="isExecuting"></cdx-select>
                                        </cdx-field>

                                        <cdx-field>
                                            <template #label>{{ uls("网络错误重试", "網路錯誤重試") }}</template>
                                            <div class="be-retry-box">
                                                <cdx-checkbox v-model="useRetry" :inline="true" :disabled="isExecuting">{{ uls("重试至多", "重試至多") }}</cdx-checkbox>
                                                <cdx-text-input v-model="retryTimes" class="be-retry-input" input-type="number" min="0" max="10" :disabled="isExecuting || !useRetry"></cdx-text-input>
                                                <span>{{ uls("次", "次") }}</span>
                                            </div>
                                        </cdx-field>
                                    </div>

                                    <ul class="be-notes">
                                        <li>{{ uls("正则表达式须使用斜线包裹（如 ", "正則表達式須使用斜線包裹（如 ") }}<code>/regex/g</code>{{ uls("），且必须包含 ", "），且必須包含 ") }}<code>g</code>{{ uls(" 修饰符。", " 修飾符。") }}</li>
                                        <li>
                                            {{ uls("编辑间隔单位为秒（s），不填默认为 20s（不含服务器响应耗时）。请注意 ", "編輯間隔單位為秒（s），不填默認為 20s（不含伺服器響應耗時）。請注意 ") }}
                                            <a target="_blank" :href="links.botPolicy">{{ uls("机器用户方针", "機器用戶方針") }}</a>
                                            {{ uls(" 所规定的速率和 ", " 所規定的速率和 ") }}
                                            <a target="_blank" :href="links.ratelimitApi">ratelimit 限制</a>。
                                        </li>
                                        <li>{{ uls("报错“http”不一定是编辑失败，可能实际已提交但等待响应超时。", "報錯「http」不一定是編輯失敗，可能實際已提交但等待響應超時。") }}</li>
                                    </ul>
                                </div>

                                <div class="be-actions-bar">
                                    <div class="be-btn-group">
                                        <cdx-button v-if="!isExecuting" action="progressive" weight="primary" type="button" @click="runBatchEditTask(false)">{{ uls("提交批量编辑", "提交批量編輯") }}</cdx-button>
                                        <cdx-button v-if="isExecuting" action="destructive" weight="primary" type="button" :disabled="stopDisabled" @click="stopTask">{{ uls("终止任务", "終止任務") }}</cdx-button>
                                        <cdx-button v-if="!isExecuting && failedCount > 0" type="button" @click="runBatchEditTask(true)">{{ uls("重试失败页面", "重試失敗頁面") }}</cdx-button>
                                    </div>
                                    <div class="be-policy-hint">{{ policyHintText }}</div>
                                </div>
                            </div>

                            <div v-if="isExecuting" class="be-progress-card">
                                <div class="be-progress-top">
                                    <span>{{ progressTitle }}</span>
                                    <span>{{ stepCount }} / {{ totalCount }} ({{ progressPercent }}%)</span>
                                </div>
                                <div class="be-progress-track">
                                    <div class="be-progress-fill" :style="{ width: progressPercent + '%' }"></div>
                                </div>
                                <cdx-progress-bar :inline="true" aria-label="Batch edit progress"></cdx-progress-bar>
                            </div>

                            <div class="be-card">
                                <div class="be-card-header">
                                    <h3 class="be-card-title">
                                        <span>{{ uls("编辑页面明细与执行日志", "編輯頁面明細與執行日誌") }}</span>
                                        <cdx-info-chip status="notice">{{ editRows.length }}</cdx-info-chip>
                                    </h3>
                                    <div class="be-btn-group">
                                        <cdx-button v-if="lastReportText" size="small" type="button" @click="copyReport">{{ uls("复制执行报告", "複製執行報告") }}</cdx-button>
                                    </div>
                                </div>

                                <div v-if="hasRunOnce" class="be-kpi-grid">
                                    <div class="be-kpi"><div class="be-kpi-label">{{ uls("总页面数", "總頁面數") }}</div><div class="be-kpi-val">{{ totalCount }}</div></div>
                                    <div class="be-kpi"><div class="be-kpi-label">{{ uls("已完成 (Success)", "已完成 (Success)") }}</div><div class="be-kpi-val be-kpi-val--success">{{ successCount }}</div></div>
                                    <div class="be-kpi"><div class="be-kpi-label">{{ uls("无变化 (Nochange)", "無變化 (Nochange)") }}</div><div class="be-kpi-val be-kpi-val--subtle">{{ nochangeCount }}</div></div>
                                    <div class="be-kpi"><div class="be-kpi-label">{{ uls("出错 (Failed)", "出錯 (Failed)") }}</div><div class="be-kpi-val be-kpi-val--error">{{ failedCount }}</div></div>
                                </div>

                                <div v-if="editRows.length === 0" class="be-empty-state">
                                    {{ uls("请在上方输入或提取待编辑的页面，点击“同步待编辑列表至明细表”或“提交批量编辑”后在此处查看进度明细。", "請在上方輸入或提取待編輯的頁面，點擊「同步待編輯列表至明細表」或「提交批量編輯」後在此處查看進度明細。") }}
                                </div>

                                <div v-else class="be-table-wrap">
                                    <table class="be-table">
                                        <thead>
                                            <tr>
                                                <th style="width:48px;text-align:center;">#</th>
                                                <th>{{ uls("页面标题", "頁面標題") }}</th>
                                                <th style="width:104px;text-align:center;">{{ uls("差异预览", "差異預覽") }}</th>
                                                <th>{{ uls("状态 / 执行结果", "狀態 / 執行結果") }}</th>
                                                <th style="width:56px;text-align:center;">{{ uls("删除", "刪除") }}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            <tr v-for="(row, idx) in editRows" :key="row.title">
                                                <td style="width:48px;text-align:center;color:var(--be-text-subtle);">{{ idx + 1 }}</td>
                                                <td style="min-width:220px;font-weight:600;word-break:break-all;">
                                                    <a target="_blank" :href="getPageUrl(row.title)">{{ row.title }}</a>
                                                    <span style="font-weight:400;font-size:12px;">
                                                        (<a target="_blank" :href="getHistoryUrl(row.title)">{{ uls("历史", "歷史") }}</a>)
                                                    </span>
                                                </td>
                                                <td style="width:104px;text-align:center;">
                                                    <cdx-button size="small" type="button" :disabled="isExecuting || Boolean(previewingTitle)" @click="previewRowDiff(row.title)">
                                                        {{ previewingTitle === row.title ? uls("预览中…", "預覽中…") : uls("预览差异", "預覽差異") }}
                                                    </cdx-button>
                                                </td>
                                                <td>
                                                    <div class="be-status-wrap">
                                                        <cdx-info-chip :status="getStatusChipType(row.status)">{{ getStatusText(row) }}</cdx-info-chip>
                                                        <span v-if="row.status !== 'pending' && row.status !== 'running' && row.message" class="be-return-msg" :class="{ 'be-return-msg--error': row.status === 'failed' }">
                                                            {{ row.message }}
                                                            <a v-if="row.status === 'success' && row.newrevid" target="_blank" :href="getDiffUrl(row.newrevid)">(diff: #{{ row.newrevid }})</a>
                                                        </span>
                                                    </div>
                                                </td>
                                                <td style="width:56px;text-align:center;">
                                                    <button type="button" class="be-row-remove-btn" :disabled="isExecuting" :title="uls('从队列移除', '從隊列移除')" @click="removeRow(row.title)">×</button>
                                                </td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            <cdx-dialog
                                :open="dialog.open"
                                :title="dialog.title"
                                :use-close-button="true"
                                :primary-action="dialog.primaryAction"
                                :default-action="dialog.defaultAction"
                                :class="{ 'be-dialog-wide': dialog.wide }"
                                @primary="onDialogPrimary"
                                @default="onDialogDefault"
                                @update:open="onDialogOpenChange"
                            >
                                <ul v-if="dialog.isRegexHelp" class="be-regex-list">
                                    <li v-for="(item, idx) in regexHelpItems" :key="item.code" class="be-regex-item">
                                        <div class="be-regex-item-main"><code>{{ item.code }}</code>：<span>{{ item.desc }}</span></div>
                                        <cdx-button size="small" type="button" class="be-copy-regex-btn" @click="copyRegexItem(item.code, idx, $event)">
                                            {{ copiedRegexIndex === idx ? uls("已复制", "已複製") : uls("复制", "複製") }}
                                        </cdx-button>
                                    </li>
                                </ul>
                                <div v-else-if="dialog.isSearchHelp">
                                    <ul class="be-regex-list">
                                        <li v-for="(item, idx) in searchHelpItems" :key="item.code" class="be-regex-item">
                                            <div class="be-regex-item-main"><span>{{ item.desc }}：</span><code>{{ item.code }}</code></div>
                                            <cdx-button size="small" type="button" class="be-copy-regex-btn" @click="copySearchItem(item.code, idx, $event)">
                                                {{ copiedSearchIndex === idx ? uls("已复制", "已複製") : uls("复制", "複製") }}
                                            </cdx-button>
                                        </li>
                                    </ul>
                                    <p class="be-help-more">
                                        {{ uls("更多请参考 ", "更多請參考 ") }}<a target="_blank" rel="noopener noreferrer" :href="links.searchHelp">Help:搜索/搜索代码</a>
                                    </p>
                                </div>
                                <div v-else-if="dialog.html" class="be-dialog-html" v-html="dialog.html"></div>
                                <p v-else class="be-dialog-text">{{ dialog.text }}</p>
                            </cdx-dialog>
                        </div>
                    `,
                });

                const requiredComponents = [
                    "CdxButton",
                    "CdxCheckbox",
                    "CdxDialog",
                    "CdxField",
                    "CdxSelect",
                    "CdxTextArea",
                    "CdxTextInput",
                ];
                if (requiredComponents.some((name) => !Codex[name])) {
                    throw new Error("Codex core components missing");
                }

                app.component("cdx-button", Codex.CdxButton);
                app.component("cdx-checkbox", Codex.CdxCheckbox);
                app.component("cdx-dialog", Codex.CdxDialog);
                app.component("cdx-field", Codex.CdxField);
                app.component("cdx-info-chip", Codex.CdxInfoChip || FallbackInfoChip);
                app.component("cdx-progress-bar", Codex.CdxProgressBar || FallbackProgressBar);
                app.component("cdx-select", Codex.CdxSelect);
                app.component("cdx-text-area", Codex.CdxTextArea);
                app.component("cdx-text-input", Codex.CdxTextInput);

                app.mount(mountEl);
                mountedCodexVue = true;
            } catch (err) {
                console.warn("BatchEdit: Codex Vue 挂载失败，自动切换为 Codex 样式兜底界面。", err);
                $("#beAppRoot").remove();
                mountedCodexVue = false;
            }
        }

        // 兜底模式（仅当站点不支持 Vue/Codex 时启用）
        if (!mountedCodexVue) {
            let hasBotRight = initialBotRight;
            let canExtractPrefixOrCat = initialCanExtractPrefixOrCat;

            const showFallbackDialog = ({ title, text = "", html = "", isRegexHelp = false, isSearchHelp = false, wide = false, showCancel = false, closeOnly = false, noFooter = false }) =>
                new Promise((resolve) => {
                    const $backdrop = $(`<div class="be-dialog-backdrop"></div>`);
                    const $box = $(`<div class="be-dialog-box${wide ? " be-dialog-box--wide" : ""}"></div>`);
                    const $header = $(`<div class="be-dialog-header"></div>`).append(
                        $(`<span></span>`).text(title || toolName),
                        $(`<button type="button" class="be-native-btn be-native-btn--sm">✕</button>`).on("click", () => {
                            $backdrop.remove();
                            resolve(false);
                        }),
                    );
                    const $body = $(`<div class="be-dialog-body"></div>`);
                    if (isRegexHelp) {
                        const $ul = $(`<ul class="be-regex-list"></ul>`);
                        for (const item of regexHelpItems) {
                            const $li = $(`<li class="be-regex-item"></li>`);
                            $li.append(
                                $(`<div class="be-regex-item-main"></div>`).append(
                                    $(`<code></code>`).text(item.code),
                                    document.createTextNode("："),
                                    $(`<span></span>`).text(item.desc),
                                ),
                                $(`<button type="button" class="be-native-btn be-native-btn--sm be-copy-regex-btn"></button>`)
                                    .text(uls("复制", "複製"))
                                    .on("click", async function () {
                                        const $btn = $(this);
                                        await copyToClipboard(item.code, $box[0]);
                                        $btn.text(uls("已复制", "已複製"));
                                        mw.notify(uls(`已复制正则：${item.code}`, `已複製正則：${item.code}`), { type: "info" });
                                        setTimeout(() => $btn.text(uls("复制", "複製")), 1500);
                                    }),
                            );
                            $ul.append($li);
                        }
                        $body.append($ul);
                    } else if (isSearchHelp) {
                        const $ul = $(`<ul class="be-regex-list"></ul>`);
                        for (const item of searchHelpItems) {
                            const $li = $(`<li class="be-regex-item"></li>`);
                            $li.append(
                                $(`<div class="be-regex-item-main"></div>`).append(
                                    $(`<span></span>`).text(`${item.desc}：`),
                                    $(`<code></code>`).text(item.code),
                                ),
                                $(`<button type="button" class="be-native-btn be-native-btn--sm be-copy-regex-btn"></button>`)
                                    .text(uls("复制", "複製"))
                                    .on("click", async function () {
                                        const $btn = $(this);
                                        await copyToClipboard(item.code, $box[0]);
                                        $btn.text(uls("已复制", "已複製"));
                                        mw.notify(uls(`已复制搜索语法：${item.code}`, `已複製搜索語法：${item.code}`), { type: "info" });
                                        setTimeout(() => $btn.text(uls("复制", "複製")), 1500);
                                    }),
                            );
                            $ul.append($li);
                        }
                        $body.append(
                            $ul,
                            $(`<p class="be-help-more"></p>`).append(
                                document.createTextNode(uls("更多请参考 ", "更多請參考 ")),
                                $(`<a target="_blank" rel="noopener noreferrer"></a>`).attr("href", mw.util.getUrl("Help:搜索/搜索代码")).text("Help:搜索/搜索代码"),
                            ),
                        );
                    } else if (html) {
                        $body.append($(`<div class="be-dialog-html"></div>`).html(html));
                    } else {
                        $body.append($(`<p class="be-dialog-text"></p>`).text(text));
                    }

                    const $footer = $(`<div class="be-dialog-footer"></div>`);
                    if (showCancel) {
                        $footer.append(
                            $(`<button type="button" class="be-native-btn"></button>`)
                                .text(uls("取消", "取消"))
                                .on("click", () => { $backdrop.remove(); resolve(false); }),
                        );
                    }
                    $footer.append(
                        $(`<button type="button" class="be-native-btn${closeOnly ? "" : " be-native-btn--progressive"}"></button>`)
                            .text(closeOnly ? uls("关闭", "關閉") : uls("确定", "確定"))
                            .on("click", () => { $backdrop.remove(); resolve(!closeOnly); }),
                    );
                    if (noFooter) {
                        $box.append($header, $body);
                    } else {
                        $box.append($header, $body, $footer);
                    }
                    $backdrop.append($box).appendTo(document.body);
                });

            const showAlert = (message, title = toolName, opts = {}) =>
                showFallbackDialog({ title, text: opts.isHtml || opts.isRegexHelp || opts.isSearchHelp ? "" : message, html: opts.isHtml ? message : "", isRegexHelp: !!opts.isRegexHelp, isSearchHelp: !!opts.isSearchHelp, wide: !!opts.wide, showCancel: false, closeOnly: !!opts.closeOnly, noFooter: !!opts.noFooter });
            const showConfirm = (message, title = toolName, opts = {}) =>
                showFallbackDialog({ title, text: opts.isHtml ? "" : message, html: opts.isHtml ? message : "", showCancel: true });

            const renderRoleBadges = () => {
                const badges = [];
                if (userGroups.includes("staff")) badges.push(`<span class="be-chip be-chip--error">Staff 站务</span>`);
                if (userGroups.includes("sysop")) badges.push(`<span class="be-chip be-chip--error">Sysop 管理员</span>`);
                if (userGroups.includes("patroller")) badges.push(`<span class="be-chip be-chip--notice">Patroller 维护姬</span>`);
                if (userGroups.includes("autoconfirmed") || userGroups.includes("confirmed")) {
                    badges.push(`<span class="be-chip be-chip--success">Autoconfirmed 自确用户</span>`);
                }
                if (hasBotRight) badges.push(`<span class="be-chip be-chip--warning" id="beBotStatusBadge">Bot / Flood（无速率限制）</span>`);
                else badges.push(`<span class="be-chip" id="beBotStatusBadge" style="display:none;"></span>`);
                return badges.join("");
            };

            const navLinksHTML = navigationLinks
                .map(({ href, title, text }) => `<a class="be-nav-link" target="_blank" href="${href}" title="${escapeHTML(title)}">${escapeHTML(text)}</a>`)
                .join("");

            const getExtractLabelText = () =>
                canExtractPrefixOrCat
                    ? uls("页面提取与搜索", "頁面提取與搜索")
                    : uls("页面搜索与链入", "頁面搜索與鏈入");

            const getExtractHintText = () =>
                canExtractPrefixOrCat
                    ? uls("仅当待编辑页面列表为空时可用；每行一项，多行将依次执行多次提取或搜索", "僅當待編輯頁面列表為空時可用；每行一項，多行將依次執行多次提取或搜索")
                    : uls("仅当待编辑页面列表为空时可用；每行一项，多行将依次执行多次搜索或链入查询", "僅當待編輯頁面列表為空時可用；每行一項，多行將依次執行多次搜索或鏈入查詢");

            const getExtractPlaceholderText = () =>
                canExtractPrefixOrCat
                    ? uls("每行输入一个前缀、分类（如 Category:萌娘百科）或高级搜索语法…\n（仅在左侧“待编辑页面列表”为空时可输入并提取）", "每行輸入一個前綴、分類（如 Category:萌娘百科）或高級搜索語法…\n（僅在左側「待編輯頁面列表」為空時可輸入並提取）")
                    : uls("每行输入一个高级搜索语法或要查找链入的页面标题…\n（仅在左侧“待编辑页面列表”为空时可输入并查询）", "每行輸入一個高級搜索語法或要查找鏈入的頁面標題…\n（僅在左側「待編輯頁面列表」為空時可輸入並查詢）");

            const $app = $(
                `<div class="be-app" id="beAppRoot">` +
                `<nav class="be-nav"><div class="be-nav-links"><span class="be-nav-label">${uls("快捷导航：", "快捷導航：")}</span>${navLinksHTML}</div><div class="be-role-badges">${renderRoleBadges()}</div></nav>` +
                `<div class="be-card"><div class="be-form-grid">` +
                `<div class="be-two-cols">` +
                `<div class="be-field"><div class="be-field-top"><label class="be-label" for="beEditFrom">${uls("原文字（查找内容）", "原文字（查找內容）")}</label><div class="be-field-controls"><label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;"><input type="checkbox" id="beUseRegex"><span>${uls("使用正则表达式", "使用正則表達式")}</span></label><button type="button" class="be-native-btn be-native-btn--sm" id="beRegexHelpBtn">${uls("常用正则", "常用正則")}</button></div></div><span class="be-hint">${uls("普通文本直接输入；正则需勾选上方复选框", "普通文本直接輸入；正則需勾選上方複選框")}</span><textarea class="be-native-textarea be-code-textarea" id="beEditFrom" rows="4" placeholder="${uls("请输入要查找的原文字，若勾选正则请使用 /pattern/g 格式…", "請輸入要查找的原文字，若勾選正則請使用 /pattern/g 格式…")}"></textarea></div>` +
                `<div class="be-field"><div class="be-field-top"><label class="be-label" for="beChangeTo">${uls("替换为（新内容）", "替換為（新內容）")}</label></div><span class="be-hint">${uls("换行请直接按回车，勿填 \\n（正则支持 $1 捕获组）", "換行請直接按回車，勿填 \\n（正則支持 $1 捕獲組）")}</span><textarea class="be-native-textarea be-code-textarea" id="beChangeTo" rows="4" placeholder="${uls("请输入替换后的文本（留空代表删除匹配文字）…", "請輸入替換後的文本（留空代表刪除匹配文字）…")}"></textarea></div>` +
                `</div>` +
                `<div class="be-two-cols">` +
                `<div class="be-field"><div class="be-field-top"><label class="be-label" for="bePageList">${uls("待编辑页面列表", "待編輯頁面列表")}</label><div class="be-field-controls"><button type="button" class="be-native-btn be-native-btn--sm be-native-btn--progressive" id="beSyncListBtn">${uls("同步待编辑列表至明细表", "同步待編輯列表至明細表")}</button><button type="button" class="be-native-btn be-native-btn--sm be-native-btn--destructive" id="beClearPageListBtn" disabled>${uls("清空", "清空")}</button></div></div><span class="be-hint">${uls("每行一个页面标题（清空此列表后可使用右侧提取/搜索框）", "每行一個頁面標題（清空此列表後可使用右側提取/搜索框）")}</span><textarea class="be-native-textarea" id="bePageList" rows="10" placeholder="${uls("请输入页面标题，每行一个…", "請輸入頁面標題，每行一個…")}"></textarea></div>` +
                `<div class="be-extract-panel">` +
                `<div class="be-field"><div class="be-field-top"><label class="be-label" id="beExtractLabel" for="beExtractInput">${escapeHTML(getExtractLabelText())}</label><div class="be-field-controls"><button type="button" class="be-native-btn be-native-btn--sm" id="beSearchHelpBtn">${uls("常用高级搜索", "常用高級搜索")}</button></div></div><span class="be-hint" id="beExtractHint">${escapeHTML(getExtractHintText())}</span><textarea class="be-native-textarea" id="beExtractInput" rows="5" placeholder="${escapeHTML(getExtractPlaceholderText())}"></textarea></div>` +
                `<div class="be-extract-toolbar">` +
                `<div class="be-extract-selects">` +
                `<div class="be-field"><label class="be-label" for="beNamespaceFilter">${uls("命名空间", "命名空間")}</label><select class="be-native-select" id="beNamespaceFilter">${namespaceMenuItems.map((it) => `<option value="${escapeHTML(it.value)}">${escapeHTML(it.label)}</option>`).join("")}</select></div>` +
                `<div class="be-field"><label class="be-label" for="beRedirectFilter">${uls("重定向筛选", "重定向篩選")}</label><select class="be-native-select" id="beRedirectFilter"><option value="all" selected>${uls("所有页面", "所有頁面")}</option><option value="nonredirects">${uls("不包含重定向", "不包含重定向")}</option><option value="redirects">${uls("仅重定向", "僅重定向")}</option></select></div>` +
                `<div class="be-field"><label class="be-label" for="beSearchLimitMode">${uls("搜索上限数量", "搜索上限數量")}</label><div class="be-limit-combo"><select class="be-native-select" id="beSearchLimitMode"><option value="max" selected>${uls("单次上限 (max)", "單次上限 (max)")}</option><option value="unlimited">${uls("无上限（循环搜索到底）", "無上限（循環搜索到底）")}</option><option value="custom">${uls("自定义数量", "自定義數量")}</option></select><input type="number" class="be-native-input be-limit-custom-input" id="beCustomSearchLimit" min="1" step="1" value="100" placeholder="${uls("数量", "數量")}" style="display:none;"></div></div>` +
                `<div class="be-field"><span class="be-label">${uls("链入选项", "鏈入選項")}</span><div class="be-multiselect" id="beWhatlinksMulti"><button type="button" class="be-multiselect-trigger" id="beWhatlinksTrigger"><span class="be-multiselect-text" id="beWhatlinksText">${uls("默认（全部包含）", "默認（全部包含）")}</span><span class="be-multiselect-arrow">▾</span></button><div class="be-multiselect-menu" id="beWhatlinksMenu" style="display:none;"><label class="be-multiselect-item"><input type="checkbox" id="beHideLinks"><span>${uls("隐藏链入", "隱藏鏈入")}</span></label><label class="be-multiselect-item"><input type="checkbox" id="beHideTransclusions"><span>${uls("隐藏嵌入", "隱藏嵌入")}</span></label><label class="be-multiselect-item"><input type="checkbox" id="beHideRedirects"><span>${uls("隐藏重定向", "隱藏重定向")}</span></label></div></div></div>` +
                `</div>` +
                `<div class="be-extract-btns">` +
                `<button type="button" class="be-native-btn be-native-btn--sm" id="beExtractPrefixBtn" style="${canExtractPrefixOrCat ? "" : "display:none;"}">${uls("提取前缀页面", "提取前綴頁面")}</button>` +
                `<button type="button" class="be-native-btn be-native-btn--sm" id="beExtractCatBtn" style="${canExtractPrefixOrCat ? "" : "display:none;"}">${uls("提取分类下页面", "提取分類下頁面")}</button>` +
                `<button type="button" class="be-native-btn be-native-btn--sm" id="beExtractSearchBtn">${uls("高级搜索页面列表", "高級搜索頁面列表")}</button>` +
                `<button type="button" class="be-native-btn be-native-btn--sm" id="beExtractWhatLinksBtn">${uls("查找链入页面", "查找鏈入頁面")}</button>` +
                `</div>` +
                `</div>` +
                `</div>` +
                `</div>` +
                `<div class="be-options-row">` +
                `<div class="be-field"><label class="be-label" for="beSummary">${uls("附加编辑摘要（选填）", "附加編輯摘要（選填）")}</label><input class="be-native-input" type="text" id="beSummary" maxlength="200" placeholder="${uls("自动附加在批量编辑摘要末尾…", "自動附加在批量編輯摘要末尾…")}"></div>` +
                `<div class="be-field"><label class="be-label" for="beInterval">${uls("编辑间隔（秒）", "編輯間隔（秒）")}</label><input class="be-native-input" type="number" id="beInterval" min="0" step="1" value="${hasBotRight ? "0" : "20"}" placeholder="20"></div>` +
                `<div class="be-field"><label class="be-label" for="beWatch">${uls("监视列表设置", "監視列表設置")}</label><select class="be-native-select" id="beWatch"><option value="nochange" selected>${uls("不更改 (nochange)", "不更改 (nochange)")}</option><option value="preferences">${uls("与参数设置同步 (preferences)", "與參數設置同步 (preferences)")}</option><option value="watch">${uls("加入监视列表 (watch)", "加入監視列表 (watch)")}</option><option value="unwatch">${uls("取消监视 (unwatch)", "取消監視 (unwatch)")}</option></select></div>` +
                `<div class="be-field"><label class="be-label">${uls("网络错误重试", "網路錯誤重試")}</label><div class="be-retry-box"><label style="display:inline-flex;align-items:center;gap:4px;font-size:13px;cursor:pointer;"><input type="checkbox" id="beUseRetry"><span>${uls("重试至多", "重試至多")}</span></label><input class="be-native-input be-retry-input" type="number" id="beRetryTimes" min="0" max="10" value="2" disabled><span>${uls("次", "次")}</span></div></div>` +
                `</div>` +
                `<ul class="be-notes"><li>${uls("正则表达式须使用斜线包裹（如 <code>/regex/g</code>），且必须包含 <code>g</code> 修饰符。", "正則表達式須使用斜線包裹（如 <code>/regex/g</code>），且必須包含 <code>g</code> 修飾符。")}</li><li>${uls("编辑间隔单位为秒（s），不填默认为 20s（不含服务器响应耗时）。请注意", "編輯間隔單位為秒（s），不填默認為 20s（不含伺服器響應耗時）。請注意")} <a target="_blank" href="${mw.util.getUrl("萌娘百科:机器用户")}">${uls("机器用户方针", "機器用戶方針")}</a> ${uls("所规定的速率和", "所規定的速率和")} <a target="_blank" href="${mw.config.get("wgScriptPath")}/api.php?action=query&meta=userinfo&uiprop=ratelimits">ratelimit 限制</a>。</li><li>${uls("报错“http”不一定是编辑失败，可能实际已提交但等待响应超时。", "報錯「http」不一定是編輯失敗，可能實際已提交但等待響應超時。")}</li></ul>` +
                `</div>` +
                `<div class="be-actions-bar"><div class="be-btn-group"><button type="button" class="be-native-btn be-native-btn--progressive" id="beSubmitBtn">${uls("提交批量编辑", "提交批量編輯")}</button><button type="button" class="be-native-btn be-native-btn--destructive" id="beStopBtn" style="display:none;">${uls("终止任务", "終止任務")}</button><button type="button" class="be-native-btn" id="beRetryFailedBtn" style="display:none;">${uls("重试失败页面", "重試失敗頁面")}</button></div><div class="be-policy-hint" id="bePolicyHint">${hasBotRight ? uls("当前持有 bot 权限：无速率与页面数量限制", "當前持有 bot 權限：無速率與頁面數量限制") : isSysopOrStaff ? uls("管理员/STAFF 提示：编辑超过 10 页时支持一键自授权 2 小时临时机器用户（flood）", "管理員/STAFF 提示：編輯超過 10 頁時支持一鍵自授權 2 小時臨時機器用戶（flood）") : uls("速率提示：非机器用户单次请勿超过 50 页，且速率勿超过每分钟 3 页（间隔 ≥ 20 秒）", "速率提示：非機器用戶單次請勿超過 50 頁，且速率勿超過每分鐘 3 頁（間隔 ≥ 20 秒）")}</div></div>` +
                `</div>` +
                `<div class="be-progress-card" id="beProgressBox" style="display:none;"><div class="be-progress-top"><span id="beProgressLabel">${uls("正在执行批量编辑，请勿关闭页面…", "正在執行批量編輯，請勿關閉頁面…")}</span><span><span id="beStepCount">0</span> / <span id="beTotalCount">0</span></span></div><div class="be-progress-track"><div class="be-progress-fill" id="beProgressBar" style="width:0%;"></div></div></div>` +
                `<div class="be-card"><div class="be-card-header"><h3 class="be-card-title"><span>${uls("编辑页面明细与执行日志", "編輯頁面明細與執行日誌")}</span><span class="be-chip be-chip--notice" id="beTableTotalBadge">0</span></h3><div class="be-btn-group"><button type="button" class="be-native-btn be-native-btn--sm" id="beCopyReportBtn" style="display:none;">${uls("复制执行报告", "複製執行報告")}</button></div></div>` +
                `<div class="be-kpi-grid" id="beKpiGrid" style="display:none;"><div class="be-kpi"><div class="be-kpi-label">${uls("总页面数", "總頁面數")}</div><div class="be-kpi-val" id="beKpiTotal">0</div></div><div class="be-kpi"><div class="be-kpi-label">${uls("已完成 (Success)", "已完成 (Success)") }</div><div class="be-kpi-val be-kpi-val--success" id="beKpiSuccess">0</div></div><div class="be-kpi"><div class="be-kpi-label">${uls("无变化 (Nochange)", "無變化 (Nochange)")}</div><div class="be-kpi-val be-kpi-val--subtle" id="beKpiNochange">0</div></div><div class="be-kpi"><div class="be-kpi-label">${uls("出错 (Failed)", "出錯 (Failed)")}</div><div class="be-kpi-val be-kpi-val--error" id="beKpiFailed">0</div></div></div>` +
                `<div id="beTableContainer"><div class="be-empty-state">${uls("请在上方输入或提取待编辑的页面，点击“同步待编辑列表至明细表”或“提交批量编辑”后在此处查看进度明细。", "請在上方輸入或提取待編輯的頁面，點擊「同步待編輯列表至明細表」或「提交批量編輯」後在此處查看進度明細。")}</div></div></div>` +
                `</div>`,
            );
            $container.prepend($app);

            const $editFrom = $app.find("#beEditFrom");
            const $changeTo = $app.find("#beChangeTo");
            const $useRegex = $app.find("#beUseRegex");
            const $pageList = $app.find("#bePageList");
            const $clearPageListBtn = $app.find("#beClearPageListBtn");
            const $extractInput = $app.find("#beExtractInput");
            const $extractLabel = $app.find("#beExtractLabel");
            const $extractHint = $app.find("#beExtractHint");
            const $namespaceFilter = $app.find("#beNamespaceFilter");
            const $redirectFilter = $app.find("#beRedirectFilter");
            const $searchLimitMode = $app.find("#beSearchLimitMode");
            const $customSearchLimit = $app.find("#beCustomSearchLimit");
            const $whatlinksMulti = $app.find("#beWhatlinksMulti");
            const $whatlinksTrigger = $app.find("#beWhatlinksTrigger");
            const $whatlinksText = $app.find("#beWhatlinksText");
            const $whatlinksMenu = $app.find("#beWhatlinksMenu");
            const $hideLinks = $app.find("#beHideLinks");
            const $hideTransclusions = $app.find("#beHideTransclusions");
            const $hideRedirects = $app.find("#beHideRedirects");
            const $extractPrefixBtn = $app.find("#beExtractPrefixBtn");
            const $extractCatBtn = $app.find("#beExtractCatBtn");
            const $extractSearchBtn = $app.find("#beExtractSearchBtn");
            const $extractWhatLinksBtn = $app.find("#beExtractWhatLinksBtn");
            const $summaryInput = $app.find("#beSummary");
            const $intervalInput = $app.find("#beInterval");
            const $watchSelect = $app.find("#beWatch");
            const $useRetry = $app.find("#beUseRetry");
            const $retryTimes = $app.find("#beRetryTimes");
            const $syncListBtn = $app.find("#beSyncListBtn");
            const $submitBtn = $app.find("#beSubmitBtn");
            const $stopBtn = $app.find("#beStopBtn");
            const $retryFailedBtn = $app.find("#beRetryFailedBtn");
            const $botStatusBadge = $app.find("#beBotStatusBadge");
            const $progressBox = $app.find("#beProgressBox");
            const $progressLabel = $app.find("#beProgressLabel");
            const $progressBar = $app.find("#beProgressBar");
            const $stepCount = $app.find("#beStepCount");
            const $totalCount = $app.find("#beTotalCount");
            const $tableTotalBadge = $app.find("#beTableTotalBadge");
            const $kpiGrid = $app.find("#beKpiGrid");
            const $kpiTotal = $app.find("#beKpiTotal");
            const $kpiSuccess = $app.find("#beKpiSuccess");
            const $kpiNochange = $app.find("#beKpiNochange");
            const $kpiFailed = $app.find("#beKpiFailed");
            const $copyReportBtn = $app.find("#beCopyReportBtn");
            const $tableContainer = $app.find("#beTableContainer");

            let currentAction = "waiting";
            let isResolvingPages = false;
            let isPreviewingRow = false;
            let isStopped = false;
            let waitTimer = null;
            let waitResolver = null;
            let editRows = [];
            const rowMap = new Map();
            let lastReportText = "";

            const updateExtractorUIState = () => {
                const isPageListEmpty = String($pageList.val() || "").trim().length === 0;
                const enabled = isPageListEmpty && currentAction === "waiting" && !isResolvingPages;
                $clearPageListBtn.prop("disabled", isPageListEmpty || currentAction !== "waiting");
                $extractInput.prop("disabled", !enabled);
                $namespaceFilter.prop("disabled", !enabled);
                $redirectFilter.prop("disabled", !enabled);
                $searchLimitMode.prop("disabled", !enabled);
                $customSearchLimit.prop("disabled", !enabled);
                $whatlinksTrigger.prop("disabled", !enabled);
                if (!enabled) $whatlinksMenu.hide();
                $hideLinks.prop("disabled", !enabled);
                $hideTransclusions.prop("disabled", !enabled);
                $hideRedirects.prop("disabled", !enabled);
                $extractPrefixBtn.prop("disabled", !enabled);
                $extractCatBtn.prop("disabled", !enabled);
                $extractSearchBtn.prop("disabled", !enabled);
                $extractWhatLinksBtn.prop("disabled", !enabled);

                if (String($searchLimitMode.val()) === "custom") {
                    $customSearchLimit.show();
                } else {
                    $customSearchLimit.hide();
                }

                $extractLabel.text(getExtractLabelText());
                $extractHint.text(getExtractHintText());
                $extractInput.attr("placeholder", getExtractPlaceholderText());
                if (canExtractPrefixOrCat) {
                    $extractPrefixBtn.show();
                    $extractCatBtn.show();
                } else {
                    $extractPrefixBtn.hide();
                    $extractCatBtn.hide();
                }
            };

            const updateWhatlinksText = () => {
                const selected = [];
                if ($hideLinks.prop("checked")) selected.push(uls("隐藏链入", "隱藏鏈入"));
                if ($hideTransclusions.prop("checked")) selected.push(uls("隐藏嵌入", "隱藏嵌入"));
                if ($hideRedirects.prop("checked")) selected.push(uls("隐藏重定向", "隱藏重定向"));
                $whatlinksText.text(selected.length > 0 ? selected.join("、") : uls("默认（全部包含）", "默認（全部包含）"));
            };
            $whatlinksTrigger.on("click", (e) => {
                e.stopPropagation();
                if ($whatlinksTrigger.prop("disabled")) return;
                $whatlinksMenu.toggle();
            });
            $whatlinksMenu.on("click", (e) => e.stopPropagation());
            $hideLinks.add($hideTransclusions).add($hideRedirects).on("change", updateWhatlinksText);
            $(document).on("click.beWhatlinks", (e) => {
                if (!$whatlinksMulti[0]?.contains(e.target)) $whatlinksMenu.hide();
            });

            $pageList.on("input", updateExtractorUIState);
            $searchLimitMode.on("change", updateExtractorUIState);
            $clearPageListBtn.on("click", async () => {
                if (currentAction !== "waiting" || String($pageList.val() || "").trim().length === 0) return;
                const allPending = editRows.length > 0 && editRows.every((r) => r.status === "pending");
                if (allPending) {
                    const confirmed = await showConfirm(
                        uls("当前明细表中的所有页面均为待处理状态，确定要清空待编辑页面列表吗？", "當前明細表中的所有頁面均為待處理狀態，確定要清空待編輯頁面列表嗎？"),
                    );
                    if (!confirmed) return;
                }
                $pageList.val("");
                updateExtractorUIState();
            });
            $useRetry.on("change", () => $retryTimes.prop("disabled", !$useRetry.prop("checked")));

            $app.find("#beRegexHelpBtn").on("click", () => {
                showAlert("", uls("常用正则表达式", "常用正則表達式"), { isRegexHelp: true, noFooter: true });
            });
            $app.find("#beSearchHelpBtn").on("click", () => {
                showAlert("", uls("常用高级搜索", "常用高級搜索"), { isSearchHelp: true, noFooter: true });
            });

            const splitCleanList = (rawText) =>
                String(rawText || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean).map(normalizeTitleText).filter(Boolean);

            const splitRawLines = (rawText) =>
                String(rawText || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

            const solveSearchPattern = (rawFrom, isRegex) => {
                if (!rawFrom) {
                    showAlert(uls("请输入要替换的原文字！", "請輸入要替換的原文字！"));
                    return null;
                }
                if (!isRegex) return rawFrom;
                const parts = String(rawFrom).match(/^\/(.*)\/([gimsuy]*)$/s);
                if (!parts || !parts[2].includes("g")) {
                    showAlert(uls("正则表达式格式有误！请使用斜线包裹（如 /pattern/g），且必须包含 g 修饰符。", "正則表達式格式有誤！請使用斜線包裹（如 /pattern/g），且必須包含 g 修飾符。"));
                    return null;
                }
                try {
                    return new RegExp(parts[1], parts[2]);
                } catch (err) {
                    showAlert(uls(`正则表达式解析失败：\n${err.message || err}`, `正則表達式解析失敗：\n${err.message || err}`));
                    return null;
                }
            };

            const renderTable = () => {
                $tableTotalBadge.text(editRows.length);
                if (editRows.length === 0) {
                    $tableContainer.html(`<div class="be-empty-state">${uls("请在上方输入或提取待编辑的页面，点击“同步待编辑列表至明细表”或“提交批量编辑”后在此处查看进度明细。", "請在上方輸入或提取待編輯的頁面，點擊「同步待編輯列表至明細表」或「提交批量編輯」後在此處查看進度明細。")}</div>`);
                    return;
                }
                const rowsHTML = editRows.map((row, idx) => {
                    let statusHTML = `<span class="be-chip">${uls("待处理", "待處理")}</span>`;
                    if (row.status === "running") {
                        statusHTML = `<span class="be-chip be-chip--notice">${escapeHTML(row.message || uls("处理中…", "處理中…"))}</span>`;
                    } else if (row.status === "success") {
                        const diffLink = row.newrevid ? ` <a target="_blank" href="${mw.config.get("wgScript")}?diff=${row.newrevid}">(diff: #${row.newrevid})</a>` : "";
                        statusHTML = `<span class="be-chip be-chip--success">✓ ${uls("已完成", "已完成")}</span><span class="be-return-msg">${escapeHTML(row.message)}${diffLink}</span>`;
                    } else if (row.status === "nochange") {
                        statusHTML = `<span class="be-chip">○ ${uls("无变化", "無變化")}</span><span class="be-return-msg">${escapeHTML(row.message)}</span>`;
                    } else if (row.status === "failed") {
                        statusHTML = `<span class="be-chip be-chip--error">✕ ${uls("出错", "出錯")}</span><span class="be-return-msg be-return-msg--error">${escapeHTML(row.message)}</span>`;
                    }
                    return (
                        `<tr data-title="${escapeHTML(row.title)}">` +
                        `<td style="width:48px;text-align:center;color:var(--be-text-subtle);">${idx + 1}</td>` +
                        `<td style="min-width:220px;font-weight:600;word-break:break-all;"><a target="_blank" href="${mw.util.getUrl(row.title)}">${escapeHTML(row.title)}</a> <span style="font-weight:400;font-size:12px;">(<a target="_blank" href="${mw.config.get("wgScript")}?title=${encodeURIComponent(row.title)}&action=history">${uls("历史", "歷史")}</a>)</span></td>` +
                        `<td style="width:104px;text-align:center;"><button type="button" class="be-native-btn be-native-btn--sm be-row-preview-btn" data-preview-title="${escapeHTML(row.title)}"${currentAction !== "waiting" ? " disabled" : ""}>${escapeHTML(uls("预览差异", "預覽差異"))}</button></td>` +
                        `<td class="be-status-cell"><div class="be-status-wrap">${statusHTML}</div></td>` +
                        `<td style="width:56px;text-align:center;"><button type="button" class="be-row-remove-btn" data-remove-title="${escapeHTML(row.title)}" title="${escapeHTML(uls("从队列移除", "從隊列移除"))}"${currentAction !== "waiting" ? " disabled" : ""}>×</button></td>` +
                        `</tr>`
                    );
                }).join("");
                $tableContainer.html(`<div class="be-table-wrap"><table class="be-table"><thead><tr><th style="width:48px;text-align:center;">#</th><th>${uls("页面标题", "頁面標題")}</th><th style="width:104px;text-align:center;">${uls("差异预览", "差異預覽")}</th><th>${uls("状态 / 执行结果", "狀態 / 執行結果")}</th><th style="width:56px;text-align:center;">${uls("删除", "刪除")}</th></tr></thead><tbody>${rowsHTML}</tbody></table></div>`);
            };

            $tableContainer.on("click", ".be-row-preview-btn", async function () {
                if (currentAction !== "waiting" || isPreviewingRow) return;
                const rawTitle = $(this).attr("data-preview-title");
                const title = normalizeTitleText(rawTitle);
                if (!title) return;
                const searchPattern = solveSearchPattern($editFrom.val(), $useRegex.prop("checked"));
                if (!searchPattern) return;

                isPreviewingRow = true;
                const $btn = $(this);
                $tableContainer.find(".be-row-preview-btn").prop("disabled", true);
                $btn.text(uls("预览中…", "預覽中…"));
                try {
                    const source = await fetchPageSource(title);
                    const diffHTML = await fetchDiffHTML(source, source.replaceAll(searchPattern, String($changeTo.val() ?? "")));
                    await showAlert(diffHTML, uls(`预览【${title}】的更改`, `預覽【${title}】的更改`), { isHtml: true, wide: true, closeOnly: true });
                } catch (err) {
                    await showAlert(uls(`预览出错：${err === "missingtitle" ? uls("页面不存在", "頁面不存在") : String(err?.message || err)}`, `預覽出錯：${err}`));
                } finally {
                    isPreviewingRow = false;
                    $btn.text(uls("预览差异", "預覽差異"));
                    $tableContainer.find(".be-row-preview-btn").prop("disabled", currentAction !== "waiting");
                }
            });

            $tableContainer.on("click", ".be-row-remove-btn", function () {
                if (currentAction !== "waiting") return;
                const title = $(this).attr("data-remove-title");
                if (!title) return;
                editRows = editRows.filter((r) => r.title !== title);
                rowMap.delete(title);
                const remaining = splitCleanList($pageList.val()).filter((t) => t !== title);
                $pageList.val(remaining.join("\n"));
                renderTable();
                updateExtractorUIState();
            });

            const syncPageListToTable = () => {
                const finalTitles = [...new Set(splitCleanList($pageList.val()))];
                editRows = finalTitles.map((title) => {
                    if (rowMap.has(title)) return rowMap.get(title);
                    const item = { title, status: "pending", message: "", newrevid: null };
                    rowMap.set(title, item);
                    return item;
                });
                renderTable();
                updateExtractorUIState();
                return finalTitles;
            };

            const runExtractPages = async (mode) => {
                if (String($pageList.val() || "").trim().length > 0 || currentAction !== "waiting" || isResolvingPages) return;
                if ((mode === "prefix" || mode === "category") && !canExtractPrefixOrCat) return;

                const hideLinks = $hideLinks.prop("checked");
                const hideTransclusions = $hideTransclusions.prop("checked");
                const hideRedirects = $hideRedirects.prop("checked");
                if (mode === "whatlinks" && hideLinks && hideTransclusions) {
                    await showAlert(uls("不能同时勾选“隐藏链入”和“隐藏嵌入”！", "不能同時勾選「隱藏鏈入」和「隱藏嵌入」！"));
                    return;
                }

                const lines = splitRawLines($extractInput.val());
                if (lines.length === 0) {
                    await showAlert(
                        mode === "prefix"
                            ? uls("请输入要提取的页面前缀！", "請輸入要提取的頁面前綴！")
                            : mode === "category"
                              ? uls("请输入要提取的分类！", "請輸入要提取的分類！")
                              : mode === "whatlinks"
                                ? uls("请输入要查找链入的目标页面标题！", "請輸入要查找鏈入的目標頁面標題！")
                                : uls("请输入要搜索的关键词或语法！", "請輸入要搜索的關鍵詞或語法！"),
                    );
                    return;
                }

                const limitMode = String($searchLimitMode.val() || "max");
                const customLimitVal = String($customSearchLimit.val() || "");
                if (limitMode === "custom") {
                    const parsed = parseInt(customLimitVal, 10);
                    if (!Number.isFinite(parsed) || parsed <= 0) {
                        await showAlert(uls("请输入有效的自定义搜索上限数量（正整数）！", "請輸入有效的自定義搜索上限數量（正整數）！"));
                        return;
                    }
                }

                isResolvingPages = true;
                updateExtractorUIState();
                const nsFilter = String($namespaceFilter.val() || "*");
                const redirectMode = String($redirectFilter.val() || "all");
                const pageSet = new Set();

                try {
                    for (const line of lines) {
                        try {
                            if (mode === "prefix") {
                                const { displayPrefix, members } = await fetchPrefixPages(line, redirectMode, limitMode, customLimitVal, nsFilter);
                                for (const m of members) pageSet.add(m);
                                mw.notify(
                                    members.length > 0
                                        ? uls(`获取到前缀【${displayPrefix}】的页面 ${members.length} 个。`, `獲取到前綴【${displayPrefix}】的頁面 ${members.length} 個。`)
                                        : uls(`前缀【${displayPrefix}】下没有匹配的页面。`, `前綴【${displayPrefix}】下沒有匹配的頁面。`),
                                    { type: members.length > 0 ? "info" : "warn" },
                                );
                            } else if (mode === "category") {
                                const { normCat, members } = await fetchCategoryMembers(line, redirectMode, limitMode, customLimitVal, nsFilter);
                                for (const m of members) pageSet.add(m);
                                mw.notify(
                                    members.length > 0
                                        ? uls(`获取到【${normCat}】内的页面 ${members.length} 个。`, `獲取到【${normCat}】內的頁面 ${members.length} 個。`)
                                        : uls(`【${normCat}】内没有匹配的页面。`, `【${normCat}】內沒有匹配的頁面。`),
                                    { type: members.length > 0 ? "info" : "warn" },
                                );
                            } else if (mode === "search") {
                                const { query, members } = await fetchSearchPages(line, redirectMode, limitMode, customLimitVal, nsFilter);
                                for (const m of members) pageSet.add(m);
                                mw.notify(
                                    members.length > 0
                                        ? uls(`搜索【${query}】获取到页面 ${members.length} 个。`, `搜索【${query}】獲取到頁面 ${members.length} 個。`)
                                        : uls(`搜索【${query}】未找到匹配的页面。`, `搜索【${query}】未找到匹配的頁面。`),
                                    { type: members.length > 0 ? "info" : "warn" },
                                );
                            } else if (mode === "whatlinks") {
                                const { target, members } = await fetchWhatLinksHere(line, {
                                    redirectMode,
                                    limitMode,
                                    customLimitVal,
                                    nsFilter,
                                    hideLinks,
                                    hideTransclusions,
                                    hideRedirects,
                                });
                                for (const m of members) pageSet.add(m);
                                mw.notify(
                                    members.length > 0
                                        ? uls(`查找到链入【${target}】的页面 ${members.length} 个。`, `查找到鏈入【${target}】的頁面 ${members.length} 個。`)
                                        : uls(`未找到链入【${target}】的页面。`, `未找到鏈入【${target}】的頁面。`),
                                    { type: members.length > 0 ? "info" : "warn" },
                                );
                            }
                        } catch (err) {
                            mw.notify(uls(`提取【${line}】出错：${err === "http" ? uls("网络连接出错", "網路連接出錯") : String(err)}`, `提取【${line}】出錯：${err}`), { type: "error" });
                        }
                    }

                    const finalTitles = [...pageSet];
                    if (finalTitles.length > 0) {
                        $pageList.val(finalTitles.join("\n"));
                        syncPageListToTable();
                    }
                } finally {
                    isResolvingPages = false;
                    updateExtractorUIState();
                }
            };

            $extractPrefixBtn.on("click", () => runExtractPages("prefix"));
            $extractCatBtn.on("click", () => runExtractPages("category"));
            $extractSearchBtn.on("click", () => runExtractPages("search"));
            $extractWhatLinksBtn.on("click", () => runExtractPages("whatlinks"));
            $syncListBtn.on("click", syncPageListToTable);

            const grantSelfFlood = async () => {
                try {
                    await api.postWithToken("userrights", { action: "userrights", user: userName, add: "flood", expiry: "2 hours", reason: "[[MediaWiki:BatchEdit|批量编辑]]：临时启用机器用户", tags: hasBotRight ? "BatchTool|Bot" : "BatchTool", formatversion: "2" });
                    hasBotRight = true;
                    canExtractPrefixOrCat = true;
                    $botStatusBadge.text(uls("已临时授权 Flood（2小时）", "已臨時授權 Flood（2小時）")).attr("class", "be-chip be-chip--warning").show();
                    $intervalInput.val("0");
                    updateExtractorUIState();
                    mw.notify(uls("已成功自授权 2 小时机器用户（flood）！", "已成功自授權 2 小時機器用戶（flood）！"), { type: "success" });
                    return true;
                } catch (err) {
                    await showAlert(uls(`自动授权机器用户失败：${err?.error?.info || err}\n将继续以当前身份执行。`, `自動授權機器用戶失敗：${err?.error?.info || err}\n將繼續以當前身份執行。`));
                    return false;
                }
            };

            const revokeSelfFlood = async () => {
                try {
                    await api.postWithToken("userrights", { action: "userrights", user: userName, remove: "flood", reason: "[[MediaWiki:BatchEdit|批量编辑]]：批量编辑完成，移除临时机器用户", tags: hasBotRight ? "BatchTool|Bot" : "BatchTool", formatversion: "2" });
                    if (!userGroups.includes("bot")) {
                        hasBotRight = false;
                        canExtractPrefixOrCat = initialCanExtractPrefixOrCat;
                        $botStatusBadge.hide();
                    }
                    updateExtractorUIState();
                    mw.notify(uls("已取消临时机器用户（flood）。", "已取消臨時機器用戶（flood）。"), { type: "info" });
                } catch (err) {
                    await showAlert(uls(`移除临时机器用户失败：${err?.error?.info || err}`, `移除臨時機器用戶失敗：${err?.error?.info || err}`));
                }
            };

            const waitInterval = (ms) => new Promise((resolve) => {
                waitResolver = resolve;
                waitTimer = setTimeout(() => { waitTimer = null; waitResolver = null; resolve(); }, ms);
            });

            const setUIExecuting = (running) => {
                if (running) {
                    $submitBtn.prop("disabled", true).hide();
                    $stopBtn.prop("disabled", false).show();
                    $retryFailedBtn.hide();
                    $app.find("input, textarea, select").prop("disabled", true);
                    $syncListBtn.prop("disabled", true);
                    $clearPageListBtn.prop("disabled", true);
                    $extractPrefixBtn.prop("disabled", true);
                    $extractCatBtn.prop("disabled", true);
                    $extractSearchBtn.prop("disabled", true);
                    $extractWhatLinksBtn.prop("disabled", true);
                    $tableContainer.find(".be-row-remove-btn, .be-row-preview-btn").prop("disabled", true);
                    window.onbeforeunload = () => true;
                } else {
                    currentAction = "waiting";
                    if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; }
                    if (waitResolver) { const r = waitResolver; waitResolver = null; r(); }
                    $stopBtn.prop("disabled", true).hide();
                    $submitBtn.prop("disabled", false).show();
                    $app.find("input, textarea, select").prop("disabled", false);
                    $retryTimes.prop("disabled", !$useRetry.prop("checked"));
                    $syncListBtn.prop("disabled", false);
                    $tableContainer.find(".be-row-remove-btn, .be-row-preview-btn").prop("disabled", false);
                    updateExtractorUIState();
                    window.onbeforeunload = () => null;
                }
            };

            const executeSingleEdit = async (title, searchPattern, replaceStr, extraSummary, watchlist) => {
                const enableRetry = $useRetry.prop("checked");
                const maxRetryCount = Math.max(0, Number($retryTimes.val()) || 0);
                let retryTimes = 0;
                const fullSummary = `[[MediaWiki:BatchEdit|批量编辑]]：【${String(searchPattern).replace(/\n/g, "↵")}】→【${String(replaceStr).replace(/\n/g, "↵")}】${extraSummary ? `：${extraSummary}` : ""}`;

                do {
                    try {
                        if (isStopped) return { status: "failed", message: uls("已手动终止", "已手動終止") };
                        currentAction = "getting";
                        const source = await fetchPageSource(title);
                        const replacedSource = source.replaceAll(searchPattern, replaceStr);
                        if (source === replacedSource) { currentAction = "waiting"; return { status: "nochange", message: uls("编辑前后无变化", "編輯前後無變化") }; }
                        if (isStopped) { currentAction = "waiting"; return { status: "failed", message: uls("已手动终止", "已手動終止") }; }

                        currentAction = "editing";
                        const payload = { format: "json", formatversion: "2", action: "edit", title, text: replacedSource, summary: fullSummary, watchlist, minor: true, nocreate: true, tags: hasBotRight ? "BatchTool|Bot" : "BatchTool" };
                        if (hasBotRight) payload.bot = true;
                        const attempt = await postWithCsrf(payload);
                        currentAction = "waiting";
                        if (attempt.ok) {
                            const editInfo = attempt.data?.edit || {};
                            if (editInfo.result === "Success") {
                                return editInfo.nochange !== undefined
                                    ? { status: "nochange", message: uls("内容无变化 (nochange)", "內容無變化 (nochange)") }
                                    : { status: "success", message: uls("编辑完成", "編輯完成"), newrevid: editInfo.newrevid };
                            }
                            if (editInfo.abusefilter) return { status: "failed", message: uls(`被滥用过滤器 #${editInfo.abusefilter.id} 阻止`, `被濫用過濾器 #${editInfo.abusefilter.id} 阻止`) };
                            return { status: "failed", message: uls(`编辑失败：${JSON.stringify(editInfo)}`, `編輯失敗：${JSON.stringify(editInfo)}`) };
                        }
                        throw { code: String(attempt.obj?.error?.code || attempt.code || "error"), info: attempt.obj?.error?.info || "" };
                    } catch (err) {
                        currentAction = "waiting";
                        const code = typeof err === "string" ? err : err?.code || "error";
                        if (code === "http" && enableRetry && retryTimes < maxRetryCount) {
                            retryTimes += 1;
                            continue;
                        }
                        return { status: "failed", message: err?.info ? `[${code}] ${err.info}` : String(code) };
                    }
                } while (retryTimes <= maxRetryCount);
                return { status: "failed", message: uls("超过最大重试次数", "超過最大重試次數") };
            };

            const runBatchEditTask = async (isRetryMode = false) => {
                if (currentAction !== "waiting") return;
                const searchPattern = solveSearchPattern($editFrom.val(), $useRegex.prop("checked"));
                if (!searchPattern) return;
                const replaceStr = String($changeTo.val() ?? "");
                if (!isRetryMode && !String($pageList.val() || "").trim()) {
                    await showAlert(uls("请输入待编辑页面列表（或使用右侧工具提取页面）！", "請輸入待編輯頁面列表（或使用右側工具提取頁面）！"));
                    return;
                }
                const targetTitles = isRetryMode ? editRows.filter((r) => r.status === "failed").map((r) => r.title) : syncPageListToTable();
                if (targetTitles.length === 0) {
                    await showAlert(uls("没有找到需要编辑的页面！", "沒有找到需要編輯的頁面！"));
                    return;
                }

                let intervalSec = String($intervalInput.val() ?? "").trim() === "" ? 20 : Math.max(0, Number($intervalInput.val()));
                if (Number.isNaN(intervalSec)) intervalSec = 20;
                const pageCount = targetTitles.length;
                const editsPerMinute = intervalSec <= 0 ? Infinity : 60 / intervalSec;

                let selfGrantedFlood = false;
                if (!hasBotRight) {
                    if (isSysopOrStaff && pageCount > 10) {
                        if (await showConfirm(uls(`您本次计划批量编辑 ${pageCount} 个页面（已超过 10 页）。\n是否立即为您自授权 2 小时的机器用户（flood）？`, `您本次計劃批量編輯 ${pageCount} 個頁面（已超過 10 頁）。\n是否立即為您自授權 2 小時的機器用戶（flood）？`))) {
                            selfGrantedFlood = await grantSelfFlood();
                            if (selfGrantedFlood) intervalSec = Math.max(0, Number($intervalInput.val()) || 0);
                        }
                    } else if (!isSysopOrStaff && (pageCount > 50 || editsPerMinute > 3)) {
                        const rateDesc =
                            intervalSec <= 0
                                ? uls("无间隔（远超每分钟 3 页）", "無間隔（遠超每分鐘 3 頁）")
                                : uls(`约 ${editsPerMinute.toFixed(1)} 页/分钟（间隔 ${intervalSec} 秒）`, `約 ${editsPerMinute.toFixed(1)} 頁/分鐘（間隔 ${intervalSec} 秒）`);
                        const warnHtml =
                            `<p style="margin:0 0 8px;color:var(--be-danger);font-weight:700;">${escapeHTML(uls("⚠️ 批量编辑规模或速率超限警告", "⚠️ 批量編輯規模或速率超限警告"))}</p>` +
                            `<p style="margin:0 0 8px;">${escapeHTML(uls(`您当前未持有机器用户，本次待编辑页面数为 ${pageCount} 页，设置速率为 ${rateDesc}。`, `您當前未持有機器用戶，本次待編輯頁面數為 ${pageCount} 頁，設置速率為 ${rateDesc}。`))}</p>` +
                            `<p style="margin:0 0 8px;">${uls("根据萌娘百科机器用户方针，非机器用户批量编辑<b>超过 50 个页面</b>或速率<b>超过每分钟 3 个页面（间隔小于 20 秒）</b>时，请先前往", "根據萌娘百科機器用戶方針，非機器用戶批量編輯<b>超過 50 個頁面</b>或速率<b>超過每分鐘 3 個頁面（間隔小於 20 秒）</b>時，請先前往")} <a target="_blank" href="${mw.util.getUrl("萌娘百科_talk:讨论版/权限变更")}"><b>${uls("权限变更版", "權限變更版")}</b></a> ${uls("申请机器用户！", "申請機器用戶！")}</p>` +
                            `<p style="margin:0;">${escapeHTML(uls("是否仍要继续提交？", "是否仍要繼續提交？"))}</p>`;
                        if (!(await showConfirm(warnHtml, uls("警告", "警告"), { isHtml: true }))) return;
                    }
                }

                if (!(await showConfirm(`<p style="margin:0;">${uls("请确认您的编辑内容。若因输入不当而产生错误，请自行<ruby>承担后果<rp>(</rp><rt>料理后事</rt><rp>)</rp></ruby>。", "請確認您的編輯內容。若因輸入不當而產生錯誤，請自行承擔後果。")}</p>`, uls("提醒", "提醒"), { isHtml: true }))) {
                    if (selfGrantedFlood && (await showConfirm(uls("您已取消本次批量编辑，是否立即取消刚才自授权的机器用户（flood）？", "您已取消本次批量編輯，是否立即取消剛才自授權的機器用戶（flood）？")))) {
                        await revokeSelfFlood();
                    }
                    return;
                }

                const extraSummary = String($summaryInput.val() || "").trim();
                const watchlist = String($watchSelect.val() || "nochange");
                const intervalMs = intervalSec * 1000;
                isStopped = false;
                setUIExecuting(true);

                let completed = 0, successCount = 0, nochangeCount = 0, failedCount = 0;
                $totalCount.text(pageCount); $stepCount.text(0); $progressBar.css("width", "0%");
                $progressLabel.text(uls(`共 ${pageCount} 个页面，正在执行批量编辑…`, `共 ${pageCount} 個頁面，正在執行批量編輯…`));
                $progressBox.show(); $kpiTotal.text(pageCount); $kpiSuccess.text(0); $kpiNochange.text(0); $kpiFailed.text(0); $kpiGrid.show();
                $legacyTotal.text(pageCount); $legacyCurrent.text(0);

                const reportLines = [`=== 批量编辑报告（共 ${pageCount} 个页面） ===`, `查找：${String(searchPattern)}`, `替换为：${replaceStr}`];
                try {
                    for (let i = 0; i < targetTitles.length; i++) {
                        if (isStopped) break;
                        const title = targetTitles[i];
                        const row = rowMap.get(title) || { title, status: "pending", message: "", newrevid: null };
                        rowMap.set(title, row);
                        row.status = "running";
                        row.message = uls("正在读取与编辑…", "正在讀取與編輯…");
                        const $tr = $tableContainer.find("tr[data-title]").filter((_, el) => $(el).attr("data-title") === title);
                        $tr.find(".be-status-cell").html(`<div class="be-status-wrap"><span class="be-chip be-chip--notice">${escapeHTML(row.message)}</span></div>`);

                        const outcome = await executeSingleEdit(title, searchPattern, replaceStr, extraSummary, watchlist);
                        completed += 1;
                        row.status = outcome.status; row.message = outcome.message; row.newrevid = outcome.newrevid || null;
                        if (outcome.status === "success") {
                            successCount += 1;
                            const diffLink = outcome.newrevid ? ` <a target="_blank" href="${mw.config.get("wgScript")}?diff=${outcome.newrevid}">(diff: #${outcome.newrevid})</a>` : "";
                            $tr.find(".be-status-cell").html(`<div class="be-status-wrap"><span class="be-chip be-chip--success">✓ ${uls("已完成", "已完成")}</span><span class="be-return-msg">${escapeHTML(outcome.message)}${diffLink}</span></div>`);
                        } else if (outcome.status === "nochange") {
                            nochangeCount += 1;
                            $tr.find(".be-status-cell").html(`<div class="be-status-wrap"><span class="be-chip">○ ${uls("无变化", "無變化")}</span><span class="be-return-msg">${escapeHTML(outcome.message)}</span></div>`);
                        } else {
                            failedCount += 1;
                            $tr.find(".be-status-cell").html(`<div class="be-status-wrap"><span class="be-chip be-chip--error">✕ ${uls("出错", "出錯")}</span><span class="be-return-msg be-return-msg--error">${escapeHTML(outcome.message)}</span></div>`);
                        }
                        reportLines.push(`* [[${title}]]：${outcome.status} — ${outcome.message}`);
                        $stepCount.text(completed); $legacyCurrent.text(completed);
                        $kpiSuccess.text(successCount); $kpiNochange.text(nochangeCount); $kpiFailed.text(failedCount);
                        $progressBar.css("width", `${Math.round((completed / pageCount) * 100)}%`);
                        if (isStopped) break;
                        if (outcome.status === "success" && intervalMs > 0 && completed < pageCount) await waitInterval(intervalMs);
                    }
                    lastReportText = reportLines.join("\n");
                    $copyReportBtn.show();
                    if (failedCount > 0) $retryFailedBtn.show();
                    mw.notify(uls(`批量编辑${isStopped ? "已终止" : "完毕"}：已完成 ${successCount} 个，无变化 ${nochangeCount} 个，出错 ${failedCount} 个。`, `批量編輯${isStopped ? "已終止" : "完畢"}：已完成 ${successCount} 個，無變化 ${nochangeCount} 個，出錯 ${failedCount} 個。`), { title: toolName, type: isStopped || failedCount > 0 ? "warn" : "info" });
                } finally {
                    isStopped = false;
                    $progressBox.hide();
                    setUIExecuting(false);
                    if (selfGrantedFlood && (await showConfirm(uls("批量编辑任务已结束。\n是否立即取消刚才自授权的机器用户（flood）？", "批量編輯任務已結束。\n是否立即取消剛才自授權的機器用戶（flood）？")))) {
                        await revokeSelfFlood();
                    }
                }
            };

            $stopBtn.on("click", () => {
                $stopBtn.prop("disabled", true);
                isStopped = true;
                if (currentAction === "waiting") {
                    if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; }
                    if (waitResolver) { const r = waitResolver; waitResolver = null; r(); }
                }
            });
            $submitBtn.on("click", () => runBatchEditTask(false));
            $retryFailedBtn.on("click", () => runBatchEditTask(true));
            $copyReportBtn.on("click", async () => {
                if (!lastReportText) return;
                await copyToClipboard(lastReportText);
                mw.notify(uls("执行结果报告已复制到剪贴板。", "執行結果報告已複製到剪貼簿。"), { type: "info" });
            });

            updateExtractorUIState();
        }
    },
]);
