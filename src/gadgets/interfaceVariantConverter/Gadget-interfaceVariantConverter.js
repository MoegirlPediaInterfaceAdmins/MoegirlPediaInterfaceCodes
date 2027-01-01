// WARNING: This script would break if source wikitext contains <pre> tags, won't fix.
"use strict";
// TODO: Fix MultilineTextInput initial height
// Test: https://zh.moegirl.org.cn/index.php?oldid=5572397
// declare var lrAivc: {
//     [key: string]: any;
// };
// declare var OpenCC: any;
// declare var InPageEdit: {
//     [key: string]: any;
// };
$(() => (async () => {
    const { wgPageName, wgUserName, wgArticleId } = mw.config.get(["wgPageName", "wgUserName", "wgArticleId"]);
    const basepage = wgPageName.replace(/\/.*?$/, "");
    const api = new mw.Api(), zhAPI = /^m?zh\.moegirl\.org\.cn$/.test(location.hostname) ? api : new mw.ForeignApi("https://mzh.moegirl.org.cn/api.php");

    const lrAivc = $.extend({
        main: ["zh-cn", "zh-tw", "zh-hk"],
        dependent: {
            "(main)": "zh-cn",
            "zh-hans": "zh-cn",
            "zh-hant": "zh-tw",
        },
        noteTA: {
            G1: "MediaWiki",
        },
        autoPopulate: true,
        useOpenCC: true,
        manualAction: {
            "zh-hk": (t) => t.replaceAll("户", "戶"),
            "zh-tw": (t) => t.replaceAll("名稱空間", "命名空間").replaceAll("記憶體", "內存"),
        },
        watchlist: "nochange",
    }, window.lr_aivc);

    // Gadget 描述中的 doc 是页面标题而非显示文本，只处理最外层模板参数。
    const mapGadgetDoc = (source, map) => {
        const start = /^\s*\{\{\s*(?:Template:)?Gadget\s*(?=\|)/i.exec(source);
        if (!start) {
            return source;
        }
        const tokens = /<!--[\s\S]*?-->|<nowiki\b[^>]*>[\s\S]*?<\/nowiki\s*>|\{\{|\}\}|\[\[|\]\]|\|/gi;
        tokens.lastIndex = start[0].length;
        let depth = 0, paramStart = tokens.lastIndex, result = "", offset = 0;
        const appendParam = (end) => {
            const param = source.slice(paramStart, end);
            const prefix = /^\s*doc\s*=/.exec(param);
            if (prefix) {
                const valueStart = paramStart + prefix[0].length;
                result += source.slice(offset, valueStart) + map(source.slice(valueStart, end));
                offset = end;
            }
        };
        for (let token = tokens.exec(source); token; token = tokens.exec(source)) {
            if (token[0] === "{{" || token[0] === "[[") {
                ++depth;
            } else if (depth === 0 && (token[0] === "|" || token[0] === "}}")) {
                appendParam(token.index);
                if (token[0] === "}}") {
                    return result + source.slice(offset);
                }
                paramStart = tokens.lastIndex;
            } else if (token[0] === "}}" || token[0] === "]]") {
                --depth;
            }
        }
        return source;
    };

    let prepopContent = "";
    try {
        prepopContent = lrAivc.autoPopulate
            ? (await api.get({
                action: "parse",
                assertuser: wgUserName,
                pageid: wgArticleId,
                prop: "wikitext",
            })).parse.wikitext["*"]
            : "";
    } catch { }
    // 默认使用大陆简体版的 doc 链接，但不覆盖当前页面的其他描述文本。
    if (/^MediaWiki:Gadget-/i.test(basepage) && wgPageName !== `${basepage}/zh-cn`) {
        let hasDoc = false;
        mapGadgetDoc(prepopContent, (value) => {
            hasDoc = true;
            return value;
        });
        if (hasDoc) {
            try {
                const { parse } = await api.get({
                    action: "parse",
                    assertuser: wgUserName,
                    page: `${basepage}/zh-cn`,
                    prop: "wikitext",
                });
                let canonicalDoc;
                mapGadgetDoc(parse.wikitext["*"], (value) => {
                    canonicalDoc = value;
                    return value;
                });
                if (canonicalDoc !== undefined) {
                    prepopContent = mapGadgetDoc(prepopContent, () => canonicalDoc);
                }
            } catch { }
        }
    }
    const toParams = (obj) => Object.entries(obj).map(([k, v]) => `${k}=${v}`).join("|");
    const variantPage = (variant) => variant === "(main)" ? `${basepage}` : `${basepage}/${variant}`;

    const REGEXP = {
        // [\s\S] works with new lines (avoids using dotall flag)
        lcMarker: /-{([\s\S]*?)}-/g,
        lcMarkerEsc: /-\\{([\s\S]*?)}\\-/g,
        nowiki: /<nowiki>([\s\S]*?)<\/nowiki>/g,
        link: /\[\[([\s\S]*?)(?:#([\s\S]*?))?(\|[\s\S]*?)?\]\]/g,
        extLink: /([^[])\[([^[]+?)( [\s\S]+?)?\]([^\]])/g,
        // extLink: /(?<!\[)\[([^[]+?)( [\s\S]+?)?\](?!\])/g,
        template: /\{\{([\s\S]*?)\}\}/g,
        htmlEntity: /&([a-zA-Z0-9#]+);/g,
        noOCC: /<!--noOCC-->([\s\S]*?)<!--\/noOCC-->/gi,
    };
    const escapeWikitext = (original) => {
        const nowikis = [], mappings = [];
        let replaced = original;
        // Preserve all LC markers (including those within nowiki)
        replaced = replaced.replace(REGEXP.lcMarker, (_, content) => `-\\{${content}}\\-`);
        // Temporarily strip nowiki
        replaced = replaced.replace(REGEXP.nowiki, (_, content) => `<nowiki>${nowikis.push(content) - 1}</nowiki>`);
        // Replace link targets and anchors with IDs
        replaced = replaced.replace(REGEXP.link, (match, target, anchor, text) => anchor || text ? `[[${text ? mappings.push(target) - 1 : target}${anchor ? `#${mappings.push(anchor) - 1}` : ""}${text || ""}]]` : match);
        // Replace external link targets with IDs
        replaced = replaced.replace(REGEXP.extLink, (_, before, target, text, after) => `${before}[${mappings.push(target) - 1}${text || ""}]${after}`);
        // replaced = replaced.replace(REGEXP.extLink, (_, target, text) => `[${mappings.push(target) - 1}${text || ""}]`);
        // Replace template names and parameters with IDs
        replaced = replaced.replace(REGEXP.template, (_, params) => {
            const paramList = params.split("|");
            mappings.push(paramList[0]);
            paramList.shift();
            return `${paramList.reduce((acc, param) => {
                const [first, ...rest] = param.split("=");
                // If rest is not empty, it's a named parameter; otherwise, it's a positional parameter
                return rest.length ? `${acc}|${mappings.push(first) - 1}=${rest.join("=")}` : `${acc}|${param}`;
            }, `{{${mappings.length - 1}`)}}}`;
        });
        // Replace LC markers with IDs
        replaced = replaced.replace(REGEXP.lcMarkerEsc, (_, content) => `-\\{${mappings.push(content || "") - 1}}\\-`);
        // Replace HTML entities with IDs
        replaced = replaced.replace(REGEXP.htmlEntity, (_, entity) => `&${mappings.push(entity) - 1};`);
        // Restore nowiki
        replaced = replaced.replace(REGEXP.nowiki, (_, index) => `<nowiki><nowiki>${nowikis[index]}</nowiki></nowiki>`);
        return { replaced, mappings };
    };
    const restoreWikitext = (original, mappings) => {
        const nowikis = [];
        let replaced = original;
        // Temporarily strip nowiki
        replaced = replaced.replace(REGEXP.nowiki, (_, content) => `<nowiki>${nowikis.push(content) - 1}</nowiki>`);
        // Restore HTML entities
        replaced = replaced.replace(REGEXP.htmlEntity, (_, index) => `&${mappings[index]};`);
        // Restore template names and parameters
        replaced = replaced.replace(REGEXP.template, (_, params) => {
            const paramList = params.split("|");
            const name = mappings[paramList[0]];
            paramList.shift();
            return `${paramList.reduce((acc, param) => {
                const [first, ...rest] = param.split("=");
                // If rest is not empty, it's a named parameter; otherwise, it's a positional parameter
                return rest.length ? `${acc}|${mappings[first]}=${rest.join("=")}` : `${acc}|${param}`;
            }, `{{${name}`)}}}`;
        });
        // Restore external link targets
        replaced = replaced.replace(REGEXP.extLink, (_, before, target, text, after) => `${before}[${mappings[target]}${text || ""}]${after}`);
        // replaced = replaced.replace(REGEXP.extLink, (_, target, text) => `[${mappings[target]}${text || ""}]`);
        // Restore link targets
        replaced = replaced.replace(REGEXP.link, (match, target, anchor, text) => anchor || text ? `[[${text ? mappings[target] : target}${mappings[anchor] ? `#${mappings[anchor]}` : ""}${text || ""}]]` : match);
        // Restore nowiki
        replaced = replaced.replace(REGEXP.nowiki, (_, index) => `<nowiki>${nowikis[index]}</nowiki>`);
        // Restore all LC markers (including those within nowiki)
        replaced = replaced.replace(REGEXP.lcMarkerEsc, (_, index) => `-{${mappings[index] ?? index}}-`);
        return replaced;
    };
    const formatSaveError = (error) => {
        if (error instanceof Error) {
            return error.message;
        }
        if (typeof error === "string") {
            return error;
        }
        if (error?.message) {
            return `${error.message}`;
        }
        try {
            return JSON.stringify(error);
        } catch {
            return `${error}`;
        }
    };
    const getErrorCode = (error) => {
        if (typeof error === "string") {
            return error;
        }
        if (typeof error?.code === "string") {
            return error.code;
        }
        if (typeof error?.error?.code === "string") {
            return error.error.code;
        }
        return "";
    };
    const SAVE_REQUEST_TIMEOUT_MS = 30000;
    const normalizeTargetTitle = (title) => title.replaceAll("_", " ").replace(/\s+/gu, " ").trim();
    const withTimeout = async (promise, timeout, message) => {
        let timer;
        try {
            return await Promise.race([
                promise,
                new Promise((_resolve, reject) => {
                    timer = setTimeout(() => reject(new Error(message)), timeout);
                }),
            ]);
        } finally {
            clearTimeout(timer);
        }
    };
    const getTargetSnapshot = async (target) => {
        const response = await withTimeout(
            api.get({
                action: "query",
                prop: "revisions",
                rvprop: "ids|content",
                rvslots: "main",
                rvlimit: 1,
                titles: target.title,
                formatversion: 2,
            }, { timeout: SAVE_REQUEST_TIMEOUT_MS }),
            SAVE_REQUEST_TIMEOUT_MS,
            wgULS("请求超时", "請求逾時"),
        );
        const page = response?.query?.pages?.[0];
        if (!page) {
            throw new Error(wgULS(`无法读取 ${target.title} 的版本信息`, `無法讀取 ${target.title} 的版本資訊`));
        }
        if (page.invalid !== undefined) {
            throw new Error(wgULS(`${target.title} 不是有效的页面标题`, `${target.title} 不是有效的頁面標題`));
        }
        if (page.missing !== undefined) {
            return { exists: false, revid: null, content: null };
        }
        const revision = page.revisions?.[0];
        const content = revision?.slots?.main?.content;
        if (!Number.isSafeInteger(revision?.revid) || typeof content !== "string") {
            throw new Error(wgULS(`无法读取 ${target.title} 的当前内容`, `無法讀取 ${target.title} 的目前內容`));
        }
        return { exists: true, revid: revision.revid, content };
    };

    class AIVCWindow extends OO.ui.ProcessDialog {
        static static = {
            ...super.static,
            tagName: "div",
            name: "lr-aivc",
            title: wgULS("自动繁简转换工具", "自動繁簡轉換工具"),
            actions: [
                {
                    action: "cancel",
                    label: "取消",
                    flags: ["safe", "close", "destructive"],
                    modes: "config",
                },
                {
                    action: "continue",
                    label: wgULS("继续", "繼續"),
                    flags: ["primary", "progressive"],
                    modes: "config",
                },
                {
                    action: "back",
                    label: "返回",
                    flags: ["safe", "back"],
                    modes: "confirm",
                },
                {
                    action: "submit",
                    label: wgULS("确认", "確認"),
                    flags: ["primary", "progressive"],
                    modes: "confirm",
                },
            ],
        };
        constructor(config) {
            // Parent constructor
            super(config);

            this.config = config.data.config;
            this.prepopContent = config.data.prepopContent;
            this.editResults = new Map();
            this.targetBaselines = new Map();
            this.saveStatusList = undefined;
        }
        initialize() {
            // Parent method
            super.initialize();

            this.configPanel = new OO.ui.PanelLayout({
                scrollable: false,
                expanded: false,
                padded: true,
            });
            this.confirmPanel = new OO.ui.PanelLayout({
                scrollable: false,
                expanded: false,
                padded: true,
            });

            this.ogText = new OO.ui.MultilineTextInputWidget({
                value: this.prepopContent,
                autosize: true,
            });
            const textField = new OO.ui.FieldLayout(this.ogText, {
                label: wgULS("原始内容", "原始內容"),
                align: "top",
            });

            this.mainVariants = new OO.ui.TextInputWidget({
                value: this.config.main.join(";"),
            });
            const mainField = new OO.ui.FieldLayout(this.mainVariants, {
                label: wgULS("主要变体", "主要變體"),
                align: "top",
            });

            this.depVariants = new OO.ui.TextInputWidget({
                value: Object.entries(this.config.dependent).map(([k, v]) => `${k}:${v}`).join(";"),
            });
            const depField = new OO.ui.FieldLayout(this.depVariants, {
                label: wgULS("依赖变体", "依賴變體"),
                align: "top",
            });

            this.noteTAParams = new OO.ui.TextInputWidget({
                value: toParams(this.config.noteTA),
            });
            const noteTAField = new OO.ui.FieldLayout(this.noteTAParams, {
                label: wgULS("NoteTA参数", "NoteTA參數"),
                align: "top",
            });

            this.occCheckbox = new OO.ui.CheckboxInputWidget({
                selected: this.config.useOpenCC,
            });
            const occField = new OO.ui.FieldLayout(this.occCheckbox, {
                label: "使用OpenCC",
                align: "inline",
            });

            this.configPanel.$element.append(
                textField.$element,
                mainField.$element,
                depField.$element,
                noteTAField.$element,
                occField.$element,
            );

            this.stackLayout = new OO.ui.StackLayout({
                items: [this.configPanel, this.confirmPanel],
            });

            this.ogText.connect(this, { resize: "updateSize" });

            this.$body.append(this.stackLayout.$element);
        }
        getBodyHeight() {
            return this.stackLayout.getCurrentItem().$element.outerHeight(true);
        }
        getSetupProcess(data) {
            return super.getSetupProcess(data).next(() => {
                this.actions.setMode("config");
                this.stackLayout.setItem(this.configPanel);
            }, this);
        }
        getReadyProcess(data) {
            return super.getReadyProcess(data)
                .next(() => {
                    this.ogText.focus();
                }, this);
        }
        getActionProcess(action) {
            if (action === "cancel") {
                return new OO.ui.Process(() => {
                    this.close({ action: action });
                }, this);
            } else if (action === "continue") {
                return new OO.ui.Process($.when((async () => {
                    this.config = $.extend(this.config, {
                        main: this.mainVariants.getValue().split(";"),
                        dependent: Object.fromEntries(this.depVariants.getValue().split(";").map((v) => v.split(":"))),
                        noteTAStr: this.noteTAParams.getValue(),
                        useOpenCC: this.occCheckbox.isSelected(),
                        dependentInv: {},
                    });
                    if (this.config.main.includes("(main)")) {
                        throw new OO.ui.Error(wgULS("主页面不得作为主要变体", "主頁面不得作為主要變體"));
                    }
                    this.config.main.forEach((v) => this.config.dependentInv[v] = [v]);
                    try {
                        Object.entries(this.config.dependent).forEach(([k, v]) => this.config.dependentInv[v/* as string */].push(k));
                    } catch {
                        console.error("[VariantConverter] Error: Key not found in dependentInv. Config dump:", this.config);
                        throw new OO.ui.Error(wgULS("依赖变体格式错误，请检查控制台", "依賴變體格式錯誤，請檢查控制臺"));
                    }
                    this.textInputs = {};
                    this.editResults = new Map();
                    this.targetBaselines = new Map();
                    this.saveStatusList = undefined;
                    this.confirmPanel.$element.empty();
                    try {
                        await this.captureTargetBaselines();
                        await this.getVariants(this.ogText.getValue());
                        this.actions.setMode("confirm");
                        this.stackLayout.setItem(this.confirmPanel);
                        this.updateSize();
                    } catch (e) {
                        console.error("[VariantConverter] Error:", e);
                        throw new OO.ui.Error(e);
                    }
                })()).promise(), this);
            } else if (action === "back") {
                this.actions.setMode("config");
                this.stackLayout.setItem(this.configPanel);
                this.updateSize();
            } else if (action === "submit") {
                return new OO.ui.Process($.when((async () => {
                    try {
                        const { total, failed } = await this.saveChanges();
                        if (failed === 0) {
                            this.close({ action: action });
                            mw.notify("保存成功！", {
                                title: wgULS("自动繁简转换工具", "自動繁簡轉換工具"),
                                type: "success",
                                tag: "lr-aivc",
                            });
                            setTimeout(() => location.reload(), 730);
                        } else {
                            mw.notify(wgULS(
                                `有 ${failed}/${total} 个页面保存失败，已保留输入；再次确认会重试失败项，以及内容后来又修改的项。`,
                                `有 ${failed}/${total} 個頁面儲存失敗，已保留輸入；再次確認會重試失敗項，以及內容後來又修改的項。`,
                            ), {
                                title: wgULS("自动繁简转换工具", "自動繁簡轉換工具"),
                                type: "error",
                                tag: "lr-aivc",
                            });
                        }
                    } catch (e) {
                        console.error("[VariantConverter] Error:", e);
                        throw new OO.ui.Error(e);
                    }
                })()).promise(), this);
            }
            // Fallback to parent handler
            return super.getActionProcess(action);
        }
        getTargetSpecs() {
            const specs = [];
            this.config.main.forEach((variant) => {
                if (variant === "(main)") {
                    return;
                }
                specs.push({
                    id: `main:${variant}`,
                    title: variantPage(variant),
                    parent: variant,
                    sync: false,
                });
            });
            Object.entries(this.config.dependent).forEach(([variant, parent]) => {
                specs.push({
                    id: `dependent:${variant}`,
                    title: variantPage(variant),
                    parent,
                    sync: true,
                });
            });
            return specs;
        }
        getBaselineTargets() {
            const targets = [];
            const seenTitles = new Set();
            this.getTargetSpecs().forEach((spec) => {
                const titleKey = normalizeTargetTitle(spec.title);
                if (!seenTitles.has(titleKey)) {
                    seenTitles.add(titleKey);
                    targets.push({ id: spec.id, title: spec.title });
                }
            });
            return targets;
        }
        getEditTargets() {
            const targets = [];
            const targetsByTitle = new Map();
            this.getTargetSpecs().forEach((spec) => {
                const target = {
                    id: spec.id,
                    title: spec.title,
                    getText: () => this.textInputs[spec.parent].getValue(),
                    summary: `自动转换自[[${wgPageName}]]${spec.sync ? `（同步${spec.parent}）` : ""}`,
                };
                const titleKey = normalizeTargetTitle(target.title);
                const existing = targetsByTitle.get(titleKey);
                if (!existing) {
                    targetsByTitle.set(titleKey, target);
                    targets.push(target);
                    return;
                }
                if (existing.getText() !== target.getText()) {
                    existing.conflict = true;
                }
            });
            return targets;
        }
        renderSaveResults() {
            if (!this.confirmPanel?.$element) {
                return;
            }
            if (!this.saveStatusList) {
                this.saveStatusList = $("<ul>").addClass("aivc-save-status");
                this.confirmPanel.$element.append(this.saveStatusList);
            }
            this.saveStatusList.empty();
            [...this.editResults.values()].forEach((result) => {
                const statusText = result.status === "success"
                    ? wgULS("保存成功", "儲存成功")
                    : `${wgULS("保存失败", "儲存失敗")}${result.error ? `（${result.error}）` : ""}`;
                this.saveStatusList.append($("<li>").text(`${result.title}：${statusText}`));
            });
            this.updateSize();
        }
        addVariant(variant, text) {
            this.textInputs[variant] = new OO.ui.MultilineTextInputWidget({
                value: text,
                autosize: true,
            });
            const field = new OO.ui.FieldLayout(this.textInputs[variant], {
                label: variant,
                align: "top",
            });
            this.textInputs[variant].connect(this, { resize: "updateSize" });
            this.confirmPanel.$element.append(field.$element);
            if (window?.InPageEdit?.quickDiff) {
                this.confirmPanel.$element.append(new OO.ui.FieldLayout(new OO.ui.Widget({
                    content: [
                        new OO.ui.HorizontalLayout({
                            items: this.config.dependentInv[variant].map((v) => new OO.ui.ButtonWidget({
                                label: `${wgULS("对比", "對比")}${v === "(main)" ? wgULS("主页面", "主頁面") : v}`,
                            }).on("click", () => window.InPageEdit.quickDiff({
                                fromtitle: variantPage(v),
                                totext: this.textInputs[variant].getValue(),
                                pageName: variantPage(v),
                                isPreview: true,
                            }))),
                        }),
                    ],
                })).$element);
            }
        }
        async getVariants(original) {
            this.confirmPanel.$element.append(`<p>${wgULS("请确认以下转换是否正确", "請確認以下轉換是否正確")}：</p>`);

            if (!window.OpenCC && this.config.useOpenCC) {
                // Load in order to prevent reference error
                await libCachedCode.injectCachedCode("https://npm.elemecdn.com/opencc-js@latest", "script", undefined, { revalidateAfterMs: 30 * 24 * 60 * 60 * 1000 });
                /* global OpenCC */
            }

            // 占位符跨 MediaWiki、OpenCC 和手动转换阶段保留原始 doc 值。
            let docPrefix = "AIVC_GADGET_DOC_";
            while (original.includes(docPrefix)) {
                docPrefix += "_";
            }
            const docs = [];
            const protectedText = mapGadgetDoc(original, (value) => `${docPrefix}${docs.push(value) - 1}_END`);
            const { replaced, mappings } = escapeWikitext(protectedText);

            for (const variant of this.config.main) {
                if (variant === "(main)") {
                    continue;
                }
                const text = `{{NoteTA|${this.config.noteTAStr}}}<pre id="converted">-{}-${replaced}</pre>`;
                const parsed = $($.parseHTML((await zhAPI.post({
                    action: "parse",
                    assertuser: wgUserName,
                    text,
                    contentmodel: "wikitext",
                    prop: "text",
                    uselang: variant,
                    disablelimitreport: true,
                    pst: true,
                })).parse.text["*"]));
                let converted = parsed.find("#converted").text();
                if (this.config.useOpenCC) {
                    const occMappings = [];
                    converted = converted.replace(REGEXP.noOCC, (_, content) => `<!--noOCC-->${occMappings.push(content) - 1}<!--/noOCC-->`);

                    const occVariant = variant.replace("hans", "cn").replace(/zh-(?:han)?/, "").replace("tw", "twp");
                    const converter = OpenCC.Converter({ from: occVariant === "cn" ? "t" : occVariant, to: occVariant });
                    converted = converter(converted);

                    converted = converted.replace(REGEXP.noOCC, (_, index) => `<!--noOCC-->${occMappings[index]}<!--/noOCC-->`);
                }
                const final = this.config.manualAction[variant]?.(converted) || converted;
                let restored = restoreWikitext(final, mappings);
                docs.forEach((value, index) => {
                    restored = restored.replaceAll(`${docPrefix}${index}_END`, () => value);
                });
                this.addVariant(variant, restored);
            }
        }
        async captureTargetBaselines() {
            const targets = this.getBaselineTargets();
            await Promise.all(targets.map(async (target) => {
                try {
                    const snapshot = await getTargetSnapshot(target);
                    this.targetBaselines.set(target.id, { exists: snapshot.exists, revid: snapshot.revid });
                } catch {
                    this.targetBaselines.set(target.id, { unavailable: true });
                }
            }));
        }
        async saveTarget(target) {
            if (target.conflict) {
                return {
                    title: target.title,
                    status: "failed",
                    error: wgULS("同一页面对应多个不同内容的变体，请先统一内容后再保存", "同一頁面對應多個不同內容的變體，請先統一內容後再儲存"),
                };
            }
            let snapshot;
            try {
                snapshot = await getTargetSnapshot(target);
            } catch (error) {
                if (!this.targetBaselines.has(target.id)) {
                    this.targetBaselines.set(target.id, { unavailable: true });
                }
                return { title: target.title, status: "failed", error: formatSaveError(error) };
            }
            const text = target.getText();
            const baseline = this.targetBaselines.get(target.id);
            if (baseline?.unavailable) {
                if (snapshot.exists && snapshot.content === text) {
                    this.targetBaselines.set(target.id, { exists: true, revid: snapshot.revid });
                    return { title: target.title, status: "success", savedText: text };
                }
                return {
                    title: target.title,
                    status: "failed",
                    error: wgULS("此前无法读取目标页版本，请返回重新生成后再保存", "此前無法讀取目標頁版本，請返回重新產生後再儲存"),
                };
            }
            if (snapshot.exists && snapshot.content === text) {
                this.targetBaselines.set(target.id, { exists: true, revid: snapshot.revid });
                return { title: target.title, status: "success", savedText: text };
            }
            const changedExternally = baseline && (baseline.exists !== snapshot.exists || baseline.exists && baseline.revid !== snapshot.revid);
            if (changedExternally) {
                return {
                    title: target.title,
                    status: "failed",
                    error: wgULS("目标页面已被其他编辑者修改，请返回重新生成", "目標頁面已被其他編輯者修改，請返回重新生成"),
                };
            }
            if (!baseline) {
                this.targetBaselines.set(target.id, { exists: snapshot.exists, revid: snapshot.revid });
            }
            const params = {
                action: "edit",
                assertuser: wgUserName,
                title: target.title,
                text,
                summary: target.summary,
                tags: "VariantConverter|Automation tool",
                watchlist: this.config.watchlist,
            };
            if (snapshot.exists) {
                params.baserevid = snapshot.revid;
            } else {
                params.createonly = true;
            }
            try {
                const response = await withTimeout(
                    api.postWithToken("csrf", params, { timeout: SAVE_REQUEST_TIMEOUT_MS }),
                    SAVE_REQUEST_TIMEOUT_MS,
                    wgULS("请求超时", "請求逾時"),
                );
                const edit = response?.edit;
                if (edit?.result !== "Success") {
                    const detail = edit?.info || edit?.result || wgULS("编辑结果未确认", "編輯結果未確認");
                    return { title: target.title, status: "failed", error: `${detail}` };
                }
                const nextRevid = edit.newrevid ?? edit.oldrevid ?? (snapshot.exists ? snapshot.revid : undefined);
                if (Number.isSafeInteger(nextRevid)) {
                    this.targetBaselines.set(target.id, { exists: true, revid: nextRevid });
                } else {
                    this.targetBaselines.delete(target.id);
                }
                return { title: target.title, status: "success", savedText: text };
            } catch (error) {
                if (getErrorCode(error) === "nochange") {
                    if (snapshot.exists) {
                        this.targetBaselines.set(target.id, { exists: true, revid: snapshot.revid });
                    } else {
                        this.targetBaselines.delete(target.id);
                    }
                    return { title: target.title, status: "success", savedText: text };
                }
                return { title: target.title, status: "failed", error: formatSaveError(error) };
            }
        }
        async saveChanges() {
            const targets = this.getEditTargets();
            if (targets.length === 0) {
                throw new Error(wgULS("没有可保存的目标页面", "沒有可儲存的目標頁面"));
            }
            const inputs = Object.values(this.textInputs ?? {});
            inputs.forEach((input) => input.setDisabled(true));
            try {
                const pendingTargets = targets.filter((target) => {
                    if (target.conflict) {
                        return true;
                    }
                    const result = this.editResults.get(target.id);
                    return result?.status !== "success" || result.savedText !== target.getText();
                });
                const settled = await Promise.allSettled(pendingTargets.map((target) => this.saveTarget(target)));
                settled.forEach((result, index) => {
                    const target = pendingTargets[index];
                    this.editResults.set(target.id, result.status === "fulfilled"
                        ? result.value
                        : { title: target.title, status: "failed", error: formatSaveError(result.reason) });
                });
                this.renderSaveResults();
                const failed = [...this.editResults.values()].filter((result) => result.status === "failed").length;
                return {
                    total: targets.length,
                    failed,
                };
            } finally {
                inputs.forEach((input) => input.setDisabled(false));
            }
        }
    }

    const $body = $(document.body);
    const windowManager = new OO.ui.WindowManager();
    $body.append(windowManager.$element);
    const aivcDialog = new AIVCWindow({
        size: "large",
        data: {
            config: lrAivc,
            prepopContent,
        },
    });
    windowManager.addWindows([aivcDialog]);

    $(mw.util.addPortletLink("p-cactions", "#", wgULS("自动繁简转换", "自動繁簡轉換"), "ca-VariantConverter", wgULS("自动同步界面消息的繁简版本", "自動同步介面消息的繁簡版本"))).on("click", (e) => {
        e.preventDefault();
        $("#mw-notification-area").appendTo($body);
        windowManager.openWindow(aivcDialog);
    });
})());
