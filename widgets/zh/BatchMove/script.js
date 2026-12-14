"use strict";

(window.RLQ ||= []).push([
    ["jquery", "mediawiki.api", "mediawiki.base", "mediawiki.util", "mediawiki.Title"],
    async () => {
        const pageName = mw.config.get("wgPageName");
        if (pageName !== "MediaWiki:BatchMove") {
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

        // 移除 #loading 的类名并彻底隐藏加载中占位图与进度文字
        const $legacyLoading = $("#loading").removeAttr("class").addClass("bm-legacy-hidden").hide();
        const $legacyProgress = $("#progress").hide();
        const $legacyCurrent = $("#step");
        const $legacyTotal = $("#total");
        $("#ellipsis").hide();

        const api = new mw.Api();
        const userGroups = mw.config.get("wgUserGroups") || [];

        // 权限判定：自确即可使用批量移动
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

        const canMove = isAutoconfirmedGroup || userRights.includes("move");
        const canSuppressRedirect
            = userRights.includes("suppressredirect")
                || userGroups.includes("sysop")
                || userGroups.includes("staff")
                || userGroups.includes("bot");
        const canMoveSubpages
            = userRights.length === 0
                || userRights.includes("move-subpages")
                || userGroups.includes("sysop")
                || userGroups.includes("staff")
                || userGroups.includes("patroller");
        const isBotOrFlood = userGroups.includes("flood") || userGroups.includes("bot");

        // 按需加载可选语言库
        if (mw.loader.getState("ext.gadget.site-lib") !== null) {
            await mw.loader.using(["ext.gadget.site-lib"]).catch(() => {});
        }

        // 加载原生 Vue 与 Codex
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
                console.warn("BatchMove: @wikimedia/codex 加载失败", err);
            }
        }

        const uls = (hans, hant, cn, tw, hk) => {
            if (typeof window.wgULS === "function") {
                return window.wgULS(hans, hant, cn, tw, hk);
            }
            const lang = (mw.config.get("wgUserVariant") || mw.config.get("wgUserLanguage") || "zh-hans").toLowerCase();
            if (lang.includes("tw")) {
                return tw || hant || hans;
            }
            if (lang.includes("hk") || lang.includes("mo")) {
                return hk || tw || hant || hans;
            }
            if (lang.includes("hant")) {
                return hant || tw || hk || hans;
            }
            return cn || hans;
        };

        const escapeHTML = (str) => mw.html.escape(String(str ?? ""));
        const toolName = uls("批量移动工具", "批量移動工具");

        const normalizeTitleText = (rawText) => {
            if (!rawText) {
                return "";
            }
            const clean = String(rawText).replace(/^\[\[:?|\]\]$/g, "").trim();
            if (!clean) {
                return "";
            }
            try {
                const t = mw.Title.newFromText(clean);
                if (t) {
                    return t.getPrefixedText();
                }
            } catch {}
            return clean;
        };

        // 注入基于 Codex Design Tokens 的响应式样式（完整适配日间 / 夜间模式）
        const codexStyles = "/* WIDGET:JS-CSS */";
        mw.util.addCSS(codexStyles);

        // 无权限拦截：非自动确认用户
        if (!canMove) {
            try {
                await api.loadMessagesIfMissing([
                    "Permissionserrors",
                    "Permissionserrorstext-withaction",
                    "Badaccess-groups",
                    "Group-autoconfirmed",
                    "Right-move",
                ]);
            } catch {}
            const permTitle = mw.message("Permissionserrors").exists() ? mw.msg("Permissionserrors") : "权限错误";
            $("#firstHeading").text(permTitle);
            document.title = permTitle;
            $("#siteSub, #contentSub").remove();
            $container.html(
                "<div class=\"bm-app\"><div class=\"bm-msg-error\">"
                + `<p style="margin:0 0 8px;font-weight:700;">${escapeHTML(uls("您尚未成为自动确认用户，无权使用批量移动工具！", "您尚未成為自動確認用戶，無權使用批量移動工具！"))}</p>`
                + `<p style="margin:0;">${escapeHTML(uls("页面移动功能仅限自动确认用户（autoconfirmed）及以上群组使用。", "頁面移動功能僅限自動確認用戶（autoconfirmed）及以上群組使用。"))}</p>`
                + "</div></div>",
            );
            return;
        }

        // 解析 MediaWiki:Movepage-reason-dropdown（同时兼容 ** 二级项与纯 * 一级项）
        const parseMoveReasonDropdown = (rawText, defaultGroupTitle = uls("预设移动原因", "預設移動原因")) => {
            const lines = String(rawText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            const groups = [];
            let currentGroup = { group: defaultGroupTitle, items: [] };
            const singleStarLines = [];

            for (const line of lines) {
                if (line.startsWith("**")) {
                    const reasonText = line.replace(/^\*+\s*/, "").trim();
                    if (reasonText) {
                        currentGroup.items.push(reasonText);
                    }
                } else if (line.startsWith("*")) {
                    const groupName = line.replace(/^\*+\s*/, "").trim();
                    if (groupName) {
                        singleStarLines.push(groupName);
                        if (currentGroup.items.length > 0) {
                            groups.push(currentGroup);
                        }
                        currentGroup = { group: groupName, items: [] };
                    }
                }
            }
            if (currentGroup.items.length > 0) {
                groups.push(currentGroup);
            }

            if (groups.length === 0 && singleStarLines.length > 0) {
                return [{ group: defaultGroupTitle, items: singleStarLines }];
            }
            return groups;
        };

        const fetchSystemMessageText = async (msgName) => {
            for (const extraParams of [{ amlang: mw.config.get("wgUserLanguage") || "zh-cn" }, {}]) {
                try {
                    const res = await api.post({
                        action: "query",
                        meta: "allmessages",
                        ammessages: msgName,
                        formatversion: "2",
                        ...extraParams,
                    });
                    const content = res?.query?.allmessages?.[0]?.content;
                    if (content && content !== "-" && content.includes("*")) {
                        return content;
                    }
                } catch {}
            }
            try {
                const pageRes = await api.post({
                    action: "query",
                    prop: "revisions",
                    titles: `MediaWiki:${msgName}`,
                    rvprop: "content",
                    rvslots: "main",
                    formatversion: "2",
                });
                const content = pageRes?.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content;
                if (content && content !== "-" && content.includes("*")) {
                    return content;
                }
            } catch {}
            return "";
        };

        const rawMoveDropdown = await fetchSystemMessageText("Movepage-reason-dropdown");
        const reasonGroups = parseMoveReasonDropdown(rawMoveDropdown, uls("常见移动原因", "常見移動原因"));

        const navigationLinks = [
            { href: mw.util.getUrl("Special:日志/move"), title: "Special:日志/move", text: uls("Special:移动日志", "Special:移動日誌") },
            ...userGroups.includes("sysop") || userGroups.includes("staff")
                ? [{ href: mw.util.getUrl("MediaWiki:Movepage-reason-dropdown"), title: "MediaWiki:Movepage-reason-dropdown", text: uls("移动理由下拉配置", "移動理由下拉配置") }]
                : [],
        ];

        $("#firstHeading").text(uls("批量移动页面", "批量移動頁面"));
        document.title = `${uls("批量移动页面", "批量移動頁面")} - 萌娘百科 万物皆可萌的百科全书`;
        $("#siteSub, #contentSub").remove();

        if (!Vue || !Codex) {
            $container.prepend(
                `<div class="bm-app"><div class="bm-msg-error">${escapeHTML(uls("当前环境未加载 @wikimedia/codex 模块，无法渲染界面。", "當前環境未載入 @wikimedia/codex 模組，無法渲染介面。"))}</div></div>`,
            );
            return;
        }

        const mountEl = document.createElement("div");
        $container.prepend(mountEl);

        const FallbackInfoChip = {
            props: { status: { type: String, "default": "notice" } },
            template: "<span class=\"bm-chip\" :class=\"'bm-chip--' + status\"><slot /></span>",
        };
        const FallbackProgressBar = { template: "<div></div>" };

        const parseLineToPair = (rawLine) => {
            const line = String(rawLine || "").trim();
            if (!line) {
                return null;
            }
            let from, to;

            const arrowMatch = line.match(/^(.*?)\s*(?:->|→)\s*(.*)$/);
            if (arrowMatch) {
                from = arrowMatch[1];
                to = arrowMatch[2];
            } else if (line.includes("\t")) {
                const tabMatch = line.match(/^(.*?)\t+(.*)$/);
                from = tabMatch[1];
                to = tabMatch[2];
            } else {
                const multiSpaceMatch = line.match(/^(.*?)[ \t\u00A0\u3000]{2,}(.*)$/);
                if (multiSpaceMatch) {
                    from = multiSpaceMatch[1];
                    to = multiSpaceMatch[2];
                } else if (line.includes("|")) {
                    const pipeMatch = line.match(/^(.*?)\|(.*)$/);
                    from = pipeMatch[1];
                    to = pipeMatch[2];
                } else {
                    from = line;
                    to = "";
                }
            }
            from = from.replace(/^\[\[:?|\]\]$/g, "").trim();
            to = to.replace(/^\[\[:?|\]\]$/g, "").trim();
            return from ? { from, to } : null;
        };

        const hasExistingDestinationSyntax = (text) => {
            for (const line of String(text || "").split(/\r?\n/)) {
                const trimmed = line.trim();
                if (!trimmed) {
                    continue;
                }
                if (/(?:->|→|\|)/.test(trimmed) || /[ \t\u00A0\u3000]{2,}/.test(trimmed) || trimmed.includes("\t")) {
                    return true;
                }
            }
            return false;
        };

        const postWithCsrf = (payload) =>
            new Promise((resolve) => {
                api.postWithToken("csrf", payload)
                    .done((data) => resolve({ ok: true, data }))
                    .fail((code, obj) => resolve({ ok: false, code, obj }));
            });

        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

        const buildSystemReasonForApi = (customReason) => {
            const systemPrefix = "【[[MediaWiki:BatchMove|批量移动]]】";
            const trimmed = String(customReason || "").trim();
            return trimmed ? `${systemPrefix}：${trimmed}` : systemPrefix;
        };

        let rowIdCounter = 0;

        const app = Vue.createMwApp({
            data: () => {
                const seenReasons = new Set();
                const reasonMenuItems = [
                    { label: uls("其他原因", "其他原因"), value: "__none__" },
                ];
                reasonGroups.forEach(({ group, items }, gIdx) => {
                    const uniqueItems = [];
                    for (const item of items) {
                        if (seenReasons.has(item)) {
                            continue;
                        }
                        seenReasons.add(item);
                        uniqueItems.push({ label: item, value: item });
                    }
                    if (uniqueItems.length > 0) {
                        reasonMenuItems.push({
                            label: group,
                            value: `__group__${gIdx}`,
                            disabled: true,
                        });
                        reasonMenuItems.push(...uniqueItems);
                    }
                });

                return {
                    userGroups,
                    canSuppressRedirect,
                    canMoveSubpages,
                    isBotOrFlood,
                    navigationLinks,

                    pagesText: "",
                    replaceFind: "",
                    replaceTo: "",
                    selectedReason: null,
                    extraReason: "",
                    fromBoard: false,
                    moveTalk: true,
                    moveSubpages: canMoveSubpages,
                    noRedirect: false,
                    watchlist: "preferences",
                    intervalInput: isBotOrFlood ? "0" : "1",

                    reasonMenuItems,
                    watchMenuItems: [
                        { label: uls("与参数设置同步 (preferences)", "與參數設置同步 (preferences)"), value: "preferences" },
                        { label: uls("不更改 (nochange)", "不更改 (nochange)"), value: "nochange" },
                        { label: uls("加入监视列表 (watch)", "加入監視列表 (watch)"), value: "watch" },
                        { label: uls("取消监视 (unwatch)", "取消監視 (unwatch)"), value: "unwatch" },
                    ],

                    moveRows: [],
                    isRunning: false,
                    isPrechecking: false,
                    stepCount: 0,
                    totalCount: 0,
                    hasRunOnce: false,
                    kpiSuccess: 0,
                    kpiFailed: 0,
                    kpiSubpages: 0,
                    lastReportText: "",

                    dialog: {
                        open: false,
                        title: "",
                        text: "",
                        primaryLabel: uls("确定", "確定"),
                        defaultLabel: null,
                        resolver: null,
                    },
                };
            },
            computed: {
                roleBadges() {
                    const list = [];
                    if (this.userGroups.includes("staff")) {
                        list.push({ text: "Staff 站务", status: "error" });
                    }
                    if (this.userGroups.includes("sysop")) {
                        list.push({ text: "Sysop 管理员", status: "notice" });
                    }
                    if (this.userGroups.includes("patroller")) {
                        list.push({ text: "Patroller 维护姬", status: "notice" });
                    }
                    if (this.userGroups.includes("autoconfirmed") || this.userGroups.includes("confirmed")) {
                        list.push({ text: "Autoconfirmed 自确用户", status: "success" });
                    }
                    if (this.canSuppressRedirect) {
                        list.push({ text: "可不留重定向 (suppressredirect)", status: "notice" });
                    }
                    if (this.isBotOrFlood) {
                        list.push({ text: "Bot / Flood（启用 bot flag & tag）", status: "warning" });
                    }
                    return list;
                },
                globalCustomReason() {
                    const rawSel = String(this.selectedReason || "").trim();
                    const selected = rawSel === "__none__" || rawSel.startsWith("__group__") ? "" : rawSel;
                    const extra = String(this.extraReason || "").trim().replace(/^[:：]+/, "").trim();
                    const base = selected && extra ? `${selected}：${extra}` : selected || extra;
                    if (!base) {
                        return "";
                    }
                    const boardPrefix = "讨论版申请：";
                    if (this.fromBoard) {
                        return base.startsWith(boardPrefix) ? base : `${boardPrefix}${base}`;
                    }
                    return base.startsWith(boardPrefix) ? base.slice(boardPrefix.length).trim() : base;
                },
                reasonPreviewText() {
                    return `${uls("当前自定义理由预览：", "當前自定義理由預覽：")}${this.globalCustomReason || uls("（无附加理由）", "（無附加理由）")}`;
                },
                pairCountText() {
                    return `${this.moveRows.length} ${uls("对页面", "對頁面")}`;
                },
                progressPercent() {
                    if (!this.totalCount) {
                        return 0;
                    }
                    return Math.round(this.stepCount / this.totalCount * 100);
                },
                failedRowsCount() {
                    return this.moveRows.filter((r) => r.status === "failed").length;
                },
                policyHintText() {
                    return this.isBotOrFlood
                        ? uls("已识别到 flood/bot 权限：移动时将自动附带 bot 标记及 tags:BatchTool", "已識別到 flood/bot 權限：移動時將自動附帶 bot 標記及 tags:BatchTool")
                        : uls("提示：系统将在提交时自动附加固定的【批量移动】：前缀", "提示：系統將在提交時自動附加固定的【批量移動】：前綴");
                },
            },
            watch: {
                globalCustomReason(newVal) {
                    for (const r of this.moveRows) {
                        if (!r.isCustomReason) {
                            r.customReason = newVal;
                        }
                    }
                },
            },
            mounted: () => {
                $legacyLoading.removeAttr("class").addClass("bm-legacy-hidden").hide();
                $legacyProgress.hide();
            },
            methods: {
                uls,
                openDialog({ title, text, primaryLabel = uls("确定", "確定"), defaultLabel = null }) {
                    return new Promise((resolve) => {
                        this.dialog.title = title || toolName;
                        this.dialog.text = String(text ?? "");
                        this.dialog.primaryLabel = primaryLabel;
                        this.dialog.defaultLabel = defaultLabel;
                        this.dialog.resolver = resolve;
                        this.dialog.open = true;
                    });
                },
                showAlert(message, title = toolName) {
                    return this.openDialog({ title, text: message });
                },
                showConfirm(message, title = toolName) {
                    return this.openDialog({ title, text: message, defaultLabel: uls("取消", "取消") });
                },
                onDialogPrimary() {
                    const r = this.dialog.resolver;
                    this.dialog.resolver = null;
                    this.dialog.open = false;
                    if (r) {
                        r(true);
                    }
                },
                onDialogDefault() {
                    const r = this.dialog.resolver;
                    this.dialog.resolver = null;
                    this.dialog.open = false;
                    if (r) {
                        r(false);
                    }
                },
                onDialogOpenChange(val) {
                    this.dialog.open = val;
                    if (!val && this.dialog.resolver) {
                        const r = this.dialog.resolver;
                        this.dialog.resolver = null;
                        r(false);
                    }
                },
                syncPairsToTextarea() {
                    const textLines = this.moveRows
                        .filter((r) => r.from)
                        .map((r) => r.to ? `${r.from} -> ${r.to}` : r.from);
                    this.pagesText = textLines.join("\n");
                },
                loadFromTextarea() {
                    const pairs = [];
                    for (const l of String(this.pagesText || "").split(/\r?\n/)) {
                        const pair = parseLineToPair(l);
                        if (pair) {
                            pairs.push(pair);
                        }
                    }
                    const globalCustom = this.globalCustomReason;
                    const oldRowMap = new Map();
                    for (const r of this.moveRows) {
                        if (r.from) {
                            oldRowMap.set(`${r.from}:::${r.to}`, r);
                        }
                    }
                    this.moveRows = pairs.map((pair) => {
                        const existing = oldRowMap.get(`${pair.from}:::${pair.to}`);
                        if (existing) {
                            return { ...existing, from: pair.from, to: pair.to };
                        }
                        rowIdCounter += 1;
                        return {
                            id: rowIdCounter,
                            from: pair.from,
                            to: pair.to,
                            customReason: globalCustom,
                            isCustomReason: false,
                            precheck: { checked: false },
                            status: "pending",
                            message: "",
                        };
                    });
                },
                applyReplace() {
                    if (hasExistingDestinationSyntax(this.pagesText)) {
                        this.showAlert(
                            uls(
                                "当前输入列表中已存在目标页面语法（包含「->」、「→」、「|」、制表符或2个以上空格）！\n批量规则替换功能仅在每行仅输入源页面（尚未指定目标页面）时方可使用。",
                                "當前輸入列表中已存在目標頁面語法（包含「->」、「→」、「|」、製表符或2個以上空格）！\n批量規則替換功能僅在每行僅輸入源頁面（尚未指定目標頁面）時方可使用。",
                            ),
                        );
                        return;
                    }
                    const findText = String(this.replaceFind || "");
                    const replaceText = String(this.replaceTo || "");
                    if (!findText && !replaceText) {
                        mw.notify(uls("请至少输入待查找或替换的内容！", "請至少輸入待查找或替換的內容！"), { type: "warn" });
                        return;
                    }
                    this.loadFromTextarea();
                    if (this.moveRows.length === 0) {
                        mw.notify(uls("请先在上方输入源页面列表！", "請先在上方輸入源頁面列表！"), { type: "warn" });
                        return;
                    }
                    let modified = 0;
                    for (const r of this.moveRows) {
                        if (!r.from) {
                            continue;
                        }
                        let target = r.from;
                        if (findText) {
                            target = target.replace(findText, () => replaceText);
                        } else if (replaceText) {
                            target = `${replaceText}${target}`;
                        }
                        r.to = target.trim();
                        r.precheck = { checked: false };
                        modified += 1;
                    }
                    this.syncPairsToTextarea();
                    mw.notify(
                        uls(`已根据规则为 ${modified} 个页面替换生成目标（仅替换首次匹配）。`, `已根據規則為 ${modified} 個頁面替換生成目標（僅替換首次匹配）。`),
                        { type: "info" },
                    );
                },
                applyAllReasons() {
                    const globalCustom = this.globalCustomReason;
                    for (const r of this.moveRows) {
                        r.customReason = globalCustom;
                        r.isCustomReason = false;
                    }
                    mw.notify(uls(`已将全局理由覆盖至全部 ${this.moveRows.length} 对页面。`, `已將全域理由覆蓋至全部 ${this.moveRows.length} 對頁面。`), { type: "info" });
                },
                addRow() {
                    rowIdCounter += 1;
                    this.moveRows.push({
                        id: rowIdCounter,
                        from: "",
                        to: "",
                        customReason: this.globalCustomReason,
                        isCustomReason: false,
                        precheck: { checked: false },
                        status: "pending",
                        message: "",
                    });
                },
                removeRow(id) {
                    this.moveRows = this.moveRows.filter((r) => r.id !== id);
                    this.syncPairsToTextarea();
                },
                onRowFieldInput(row, col) {
                    if (col === "from" || col === "to") {
                        row.precheck = { checked: false };
                        this.syncPairsToTextarea();
                    } else if (col === "customReason") {
                        row.isCustomReason = String(row.customReason || "").trim() !== this.globalCustomReason;
                    }
                },
                onTablePaste(startIdx, e) {
                    const clipboardData = e.clipboardData || window.clipboardData;
                    const text = clipboardData ? clipboardData.getData("text") : "";
                    if (!text || !text.includes("\t") && !text.includes("\n") && !/[ \t\u00A0\u3000]{2,}/.test(text)) {
                        return;
                    }
                    e.preventDefault();
                    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
                    const globalCustom = this.globalCustomReason;
                    for (let i = 0; i < lines.length; i++) {
                        const targetIdx = startIdx + i;
                        const pair = parseLineToPair(lines[i]);
                        if (!pair) {
                            continue;
                        }
                        if (targetIdx < this.moveRows.length) {
                            if (pair.from) {
                                this.moveRows[targetIdx].from = pair.from;
                            }
                            if (pair.to) {
                                this.moveRows[targetIdx].to = pair.to;
                            }
                            this.moveRows[targetIdx].precheck = { checked: false };
                        } else {
                            rowIdCounter += 1;
                            this.moveRows.push({
                                id: rowIdCounter,
                                from: pair.from,
                                to: pair.to,
                                customReason: globalCustom,
                                isCustomReason: false,
                                precheck: { checked: false },
                                status: "pending",
                                message: "",
                            });
                        }
                    }
                    this.syncPairsToTextarea();
                    mw.notify(uls(`已从剪贴板成功填充 ${lines.length} 行页面。`, `已從剪貼簿成功填充 ${lines.length} 行頁面。`), { type: "info" });
                },
                async executePrecheck() {
                    this.loadFromTextarea();
                    if (this.moveRows.length === 0) {
                        mw.notify(uls("请先输入待移动的页面！", "請先輸入待移動的頁面！"), { type: "warn" });
                        return;
                    }
                    this.isPrechecking = true;
                    const rows = this.moveRows;
                    const input = this.pagesText;
                    try {
                        const titlesToQuery = new Set();
                        for (const r of rows) {
                            r.precheck = { checked: false };
                            if (r.from) {
                                const normFrom = normalizeTitleText(r.from);
                                if (normFrom) {
                                    titlesToQuery.add(normFrom);
                                }
                                titlesToQuery.add(r.from);
                                try {
                                    const ft = mw.Title.newFromText(r.from);
                                    if (ft && ft.canHaveTalkPage()) {
                                        titlesToQuery.add(ft.getTalkPage().getPrefixedText());
                                    }
                                } catch {}
                            }
                            if (r.to) {
                                const normTo = normalizeTitleText(r.to);
                                if (normTo) {
                                    titlesToQuery.add(normTo);
                                }
                                titlesToQuery.add(r.to);
                                try {
                                    const tt = mw.Title.newFromText(r.to);
                                    if (tt && tt.canHaveTalkPage()) {
                                        titlesToQuery.add(tt.getTalkPage().getPrefixedText());
                                    }
                                } catch {}
                            }
                        }

                        const pageDataMap = new Map();
                        const aliasMap = new Map();
                        const titlesArray = [...titlesToQuery].filter(Boolean);
                        for (let i = 0; i < titlesArray.length; i += 50) {
                            const chunk = titlesArray.slice(i, i + 50);
                            try {
                                const queryRes = await api.post({ action: "query", prop: "info", titles: chunk.join("|"), formatversion: "2" });
                                if (!Array.isArray(queryRes?.query?.pages)) {
                                    throw new Error("Missing pages");
                                }
                                for (const item of queryRes?.query?.normalized || []) {
                                    aliasMap.set(item.from, item.to);
                                }
                                for (const item of queryRes?.query?.redirects || []) {
                                    aliasMap.set(item.from, item.to);
                                }
                                for (const p of queryRes?.query?.pages || []) {
                                    const info = { exists: !p.missing && !p.invalid, invalid: Boolean(p.invalid), isRedirect: Boolean(p.redirect), pageid: p.pageid, title: p.title };
                                    pageDataMap.set(p.title, info);
                                    const normKey = normalizeTitleText(p.title);
                                    if (normKey) {
                                        pageDataMap.set(normKey, info);
                                    }
                                }
                            } catch {
                                mw.notify(uls("预检请求失败，请稍后重试。", "預檢請求失敗，請稍後重試。"), { type: "warn" });
                                return;
                            }
                        }

                        const resolvePageInfo = (rawTitle) => {
                            if (!rawTitle) {
                                return { exists: false, isRedirect: false };
                            }
                            const trimmed = String(rawTitle).replace(/^\[\[:?|\]\]$/g, "").trim();
                            if (!trimmed) {
                                return { exists: false, isRedirect: false };
                            }
                            if (pageDataMap.has(trimmed)) {
                                return pageDataMap.get(trimmed);
                            }
                            const clientNorm = normalizeTitleText(trimmed);
                            if (clientNorm && pageDataMap.has(clientNorm)) {
                                return pageDataMap.get(clientNorm);
                            }
                            const apiNorm = aliasMap.get(trimmed) || (clientNorm ? aliasMap.get(clientNorm) : null);
                            if (apiNorm) {
                                if (pageDataMap.has(apiNorm)) {
                                    return pageDataMap.get(apiNorm);
                                }
                                const apiNormNorm = normalizeTitleText(apiNorm);
                                if (apiNormNorm && pageDataMap.has(apiNormNorm)) {
                                    return pageDataMap.get(apiNormNorm);
                                }
                            }
                            const spaceVar = trimmed.replace(/_/g, " ");
                            if (pageDataMap.has(spaceVar)) {
                                return pageDataMap.get(spaceVar);
                            }
                            const underVar = trimmed.replace(/ /g, "_");
                            if (pageDataMap.has(underVar)) {
                                return pageDataMap.get(underVar);
                            }
                            return { exists: false, invalid: true, isRedirect: false };
                        };

                        for (const r of rows) {
                            if (rows !== this.moveRows || input !== this.pagesText) {
                                return;
                            }
                            if (!r.from) {
                                continue;
                            }
                            let fromTitle = null, toTitle = null;
                            try {
                                fromTitle = mw.Title.newFromText(r.from);
                                toTitle = r.to ? mw.Title.newFromText(r.to) : null;
                            } catch {}
                            const fromInfo = resolvePageInfo(r.from);
                            const toInfo = r.to ? resolvePageInfo(r.to) : { exists: false, isRedirect: false };
                            const talkFromExists = fromTitle && fromTitle.canHaveTalkPage() ? Boolean(resolvePageInfo(fromTitle.getTalkPage().getPrefixedText()).exists) : false;
                            const talkToExists = toTitle && toTitle.canHaveTalkPage() ? Boolean(resolvePageInfo(toTitle.getTalkPage().getPrefixedText()).exists) : false;

                            let subpagesCount = null;
                            if (fromTitle) {
                                try {
                                    const subRes = await api.post({
                                        action: "query",
                                        list: "allpages",
                                        apprefix: `${fromTitle.getMainText()}/`,
                                        apnamespace: fromTitle.getNamespaceId(),
                                        aplimit: 100,
                                        formatversion: "2",
                                    });
                                    subpagesCount = subRes?.query?.allpages?.length ?? null;
                                } catch {}
                            }

                            if (rows !== this.moveRows || input !== this.pagesText) {
                                return;
                            }
                            r.precheck = {
                                checked: true,
                                from: r.from,
                                to: r.to,
                                fromExists: fromInfo.exists,
                                fromIsRedirect: fromInfo.isRedirect,
                                toExists: toInfo.exists,
                                toInvalid: toInfo.invalid,
                                toCanOverwrite: Boolean(toInfo.isRedirect),
                                talkFromExists,
                                talkToExists,
                                subpagesCount,
                            };
                        }
                        mw.notify(uls("已完成所有页面的冲突与讨论页/子页面预检。", "已完成所有頁面的衝突與討論頁/子頁面預檢。"), { type: "info" });
                    } finally {
                        this.isPrechecking = false;
                    }
                },
                async executeSingleMove(row, options) {
                    const { movetalk, movesubpages, noredirect, watchlist } = options;
                    const finalReasonForApi = buildSystemReasonForApi(row.customReason);

                    const payload = {
                        format: "json",
                        formatversion: "2",
                        action: "move",
                        from: row.from,
                        to: row.to,
                        reason: finalReasonForApi,
                        movetalk: movetalk ? true : undefined,
                        movesubpages: movesubpages && this.canMoveSubpages ? true : undefined,
                        noredirect: noredirect && this.canSuppressRedirect ? true : undefined,
                        watchlist,
                        tags: this.isBotOrFlood ? "BatchTool|Bot" : "BatchTool",
                    };
                    if (this.isBotOrFlood) {
                        payload.bot = true;
                    }

                    const attempt = await postWithCsrf(payload);

                    if (attempt.ok) {
                        const moveData = attempt.data?.move || {};
                        const details = [];
                        if (moveData.talkfrom && moveData.talkto) {
                            details.push("讨论页已一同移动");
                        } else if (moveData["talkmove-error"]) {
                            details.push(`讨论页跳过(${moveData["talkmove-error"]?.code || "失败"})`);
                        }

                        const subpagesMoved = Array.isArray(moveData.subpages) ? moveData.subpages.length : 0;
                        const subpagesErrors = Array.isArray(moveData["subpages-error"]) ? moveData["subpages-error"].length : 0;
                        if (subpagesMoved > 0) {
                            details.push(`${subpagesMoved} 个子页面已移动`);
                        }
                        if (subpagesErrors > 0) {
                            details.push(`${subpagesErrors} 个子页面移动失败`);
                        }

                        const detailStr = details.length > 0 ? `（${details.join("，")}）` : "";
                        return { ok: true, message: `[已移动] ${moveData.from || row.from} → ${moveData.to || row.to} ${detailStr}`, subpagesMoved };
                    }

                    const rawCode = attempt.obj?.error?.code || String(attempt.code || "");
                    if (rawCode === "moderation-move-queued") {
                        return { ok: true, message: "[已提交审核] 移动请求已发出，正等待萌百审核通过", subpagesMoved: 0 };
                    }

                    const errorMap = {
                        missingtitle: "源页面不存在",
                        articleexists: "目标页面已存在且不可覆盖",
                        selfmove: "源页面与目标页面相同",
                        cantmove: "无权移动该页面（如受系统保护）",
                        protectedpage: "页面已受全保护",
                        talkexists: "目标讨论页已存在，导致讨论页无法移动",
                        hookaborted: "扩展钩子终止了移动操作",
                        ratelimited: "操作过快，已达到速率限制",
                        badtitle: "页面标题非法",
                    };
                    const info = attempt.obj?.error?.info || errorMap[rawCode] || rawCode || "未知错误";
                    return { ok: false, message: `[${rawCode || "error"}] ${info}`, subpagesMoved: 0 };
                },
                async runBatchMoveTask(targetRows) {
                    if (this.isRunning) {
                        return;
                    }
                    if (targetRows.length === 0) {
                        await this.showAlert(uls("没有可执行的移动页面对！", "沒有可執行的移動頁面對！"));
                        return;
                    }
                    const invalidRows = targetRows.filter((r) => !r.from || !r.to);
                    if (invalidRows.length > 0) {
                        await this.showAlert(uls(`有 ${invalidRows.length} 行未完整填写源页面或目标页面，请补充完整后再提交！`, `有 ${invalidRows.length} 行未完整填寫源頁面或目標頁面，請補充完整後再提交！`));
                        return;
                    }

                    const movetalk = this.moveTalk;
                    const movesubpages = this.moveSubpages && this.canMoveSubpages;
                    const noredirect = this.noRedirect && this.canSuppressRedirect;
                    const watchlist = String(this.watchlist || "preferences");
                    const intervalSec = Math.max(0, Number(this.intervalInput) || 0);

                    const optionsDesc = [
                        movetalk ? "移动讨论页" : "不移动讨论页",
                        movesubpages ? "移动子页面" : "不移动子页面",
                        noredirect ? "不留重定向" : "保留重定向",
                    ].join(" / ");

                    const confirmed = await this.showConfirm(
                        uls(
                            `请确认是否开始批量移动？\n本次共涉及 ${targetRows.length} 对页面。\n移动选项：${optionsDesc}\n操作间隔：${intervalSec} 秒`,
                            `請確認是否開始批量移動？\n本次共涉及 ${targetRows.length} 對頁面。\n移動選項：${optionsDesc}\n操作間隔：${intervalSec} 秒`,
                        ),
                    );
                    if (!confirmed) {
                        return;
                    }

                    this.isRunning = true;
                    this.hasRunOnce = true;
                    this.stepCount = 0;
                    this.totalCount = targetRows.length;
                    this.kpiSuccess = 0;
                    this.kpiFailed = 0;
                    this.kpiSubpages = 0;
                    $legacyTotal.text(targetRows.length);
                    $legacyCurrent.text(0);

                    const reportLines = [`=== 批量移动报告（共 ${targetRows.length} 对页面） ===`, `选项：${optionsDesc}，间隔：${intervalSec}s`];

                    try {
                        for (let i = 0; i < targetRows.length; i++) {
                            const row = targetRows[i];
                            row.status = "running";
                            row.message = "";

                            const outcome = await this.executeSingleMove(row, { movetalk, movesubpages, noredirect, watchlist });
                            this.stepCount += 1;
                            $legacyCurrent.text(this.stepCount);

                            if (outcome.ok) {
                                this.kpiSuccess += 1;
                                this.kpiSubpages += outcome.subpagesMoved || 0;
                                row.status = "success";
                            } else {
                                this.kpiFailed += 1;
                                row.status = "failed";
                            }
                            row.message = outcome.message;

                            const executedReason = buildSystemReasonForApi(row.customReason);
                            reportLines.push(`* [[${row.from}]] → [[${row.to}]]（理由：${executedReason}）：${outcome.ok ? "成功" : "失败"} — ${outcome.message}`);

                            if (i < targetRows.length - 1 && intervalSec > 0) {
                                await sleep(intervalSec * 1000);
                            }
                        }

                        this.lastReportText = reportLines.join("\n");
                        mw.notify(
                            uls(`批量移动完成：成功 ${this.kpiSuccess} 个，失败 ${this.kpiFailed} 个。`, `批量移動完成：成功 ${this.kpiSuccess} 個，失敗 ${this.kpiFailed} 個。`),
                            { title: toolName, type: this.kpiFailed > 0 ? "warn" : "info" },
                        );
                    } finally {
                        this.isRunning = false;
                        $legacyLoading.removeAttr("class").addClass("bm-legacy-hidden").hide();
                        $legacyProgress.hide();
                    }
                },
                submitAll() {
                    this.loadFromTextarea();
                    this.runBatchMoveTask([...this.moveRows]);
                },
                retryFailed() {
                    const failedRows = this.moveRows.filter((r) => r.status === "failed");
                    if (failedRows.length === 0) {
                        mw.notify(uls("没有需要重试的失败页面。", "沒有需要重試的失敗頁面。"), { type: "info" });
                        return;
                    }
                    this.runBatchMoveTask(failedRows);
                },
                async copyReport() {
                    if (!this.lastReportText) {
                        return;
                    }
                    try {
                        await navigator.clipboard.writeText(this.lastReportText);
                    } catch {
                        const $temp = $("<textarea>").val(this.lastReportText).appendTo(document.body).select();
                        document.execCommand("copy");
                        $temp.remove();
                    }
                    mw.notify(uls("执行结果报告已复制到剪贴板。", "執行結果報告已複製到剪貼簿。"), { type: "info" });
                },
                getPageUrl: (title) => title ? mw.util.getUrl(title) : "#",
                getPrecheckBadges: (precheck) => {
                    if (!precheck || !precheck.checked) {
                        return [{ text: uls("未预检", "未預檢"), status: "notice", muted: true }];
                    }
                    const list = [];
                    if (!precheck.fromExists) {
                        list.push({ text: uls("源页面不存在", "源頁面不存在"), status: "error" });
                    } else if (precheck.fromIsRedirect) {
                        list.push({ text: uls("源为重定向", "源為重定向"), status: "warning" });
                    } else { list.push({ text: uls("源页面正常", "源頁面正常"), status: "success" }); }

                    if (!precheck.to) {
                        list.push({ text: uls("未填目标页面", "未填目標頁面"), status: "error" });
                    } else if (precheck.toInvalid) {
                        list.push({ text: uls("目标页面标题无效或未查到结果", "目標頁面標題無效或未查到結果"), status: "error" });
                    } else if (precheck.from === precheck.to) {
                        list.push({ text: uls("源与目标相同", "源與目標相同"), status: "error" });
                    } else if (precheck.toExists) {
                        list.push(
                            precheck.toCanOverwrite
                                ? { text: uls("目标为重定向，需确认可覆盖", "目標為重定向，需確認可覆蓋"), status: "warning" }
                                : { text: uls("目标页面已存在(冲突)", "目標頁面已存在(衝突)"), status: "error" },
                        );
                    } else {
                        list.push({ text: uls("目标空闲", "目標空閒"), status: "success" });
                    }

                    if (precheck.talkFromExists) {
                        list.push(
                            precheck.talkToExists
                                ? { text: uls("讨论页冲突(talkexists)", "討論頁衝突(talkexists)"), status: "warning" }
                                : { text: uls("讨论页可移动", "討論頁可移動"), status: "notice" },
                        );
                    } else {
                        list.push({ text: uls("无讨论页", "無討論頁"), status: "notice", muted: true });
                    }

                    if (precheck.subpagesCount === null) {
                        list.push({ text: uls("子页面数量未知", "子頁面數量未知"), status: "warning" });
                    } else if (precheck.subpagesCount > 0) {
                        list.push({ text: uls(`包含 ${precheck.subpagesCount} 个子页面`, `包含 ${precheck.subpagesCount} 個子頁面`), status: "notice" });
                    } else {
                        list.push({ text: uls("无子页面", "無子頁面"), status: "notice", muted: true });
                    }
                    return list;
                },
            },
            template: `
                <div class="bm-app" id="bmAppRoot">
                    <nav class="bm-nav">
                        <div class="bm-nav-links">
                            <span class="bm-nav-label">{{ uls("快捷导航：", "快捷導航：") }}</span>
                            <a v-for="item in navigationLinks" :key="item.title" class="bm-nav-link" target="_blank" :href="item.href" :title="item.title">{{ item.text }}</a>
                        </div>
                        <div class="bm-role-badges">
                            <cdx-info-chip v-for="badge in roleBadges" :key="badge.text" :status="badge.status">{{ badge.text }}</cdx-info-chip>
                        </div>
                    </nav>

                    <div class="bm-card">
                        <div class="bm-form-grid">
                            <cdx-field>
                                <template #label>
                                    <div class="bm-field-top">
                                        <span>
                                            {{ uls("待移动页面列表", "待移動頁面列表") }}
                                            <span class="bm-hint">（{{ uls("支持每行箭头「源页面 -> 目标页面」、2个以上空格「源页面&nbsp;&nbsp;&nbsp;目标页面」，或仅输入源页面并使用规则替换", "支持每行「源頁面 -> 目標頁面」、2個以上空格「源頁面&nbsp;&nbsp;&nbsp;目標頁面」，或僅輸入源頁面並使用") }}）</span>
                                        </span>
                                        <div class="bm-field-controls">
                                            <cdx-info-chip status="notice">{{ pairCountText }}</cdx-info-chip>
                                            <cdx-button size="small" type="button" :disabled="isRunning" @click="loadFromTextarea">{{ uls("解析并更新表格", "解析並更新表格") }}</cdx-button>
                                        </div>
                                    </div>
                                </template>
                                <cdx-text-area
                                    v-model="pagesText"
                                    :rows="6"
                                    :disabled="isRunning"
                                    :placeholder="uls('示例：\\n页面A -> 页面B\\nUser:Test/1  User:Test/2\\nTemplate:旧模板 -> Template:新模板', '示例：\\n頁面A -> 頁面B\\nUser:Test/1  User:Test/2\\nTemplate:舊模板 -> Template:新模板')"
                                    @change="loadFromTextarea"
                                ></cdx-text-area>
                                <template #help-text>
                                    <div class="bm-quick-tools">
                                        <span class="bm-quick-label">{{ uls("批量规则替换生成目标：", "批量規則替換生成目標：") }}</span>
                                        <cdx-text-input v-model="replaceFind" class="bm-quick-input" :disabled="isRunning" :placeholder="uls('查找文本（仅替换一次）', '查找文本（僅替換一次）')"></cdx-text-input>
                                        <span style="color:var(--bm-text-subtle);">→</span>
                                        <cdx-text-input v-model="replaceTo" class="bm-quick-input" :disabled="isRunning" :placeholder="uls('替换为的新文本', '替換為的新文本')"></cdx-text-input>
                                        <cdx-button size="small" action="progressive" weight="primary" type="button" :disabled="isRunning" @click="applyReplace">{{ uls("替换并生成目标", "替換並生成目標") }}</cdx-button>
                                    </div>
                                </template>
                            </cdx-field>

                            <cdx-field>
                                <template #label>
                                    <div class="bm-field-top">
                                        <span>{{ uls("移动理由（预设下拉 + 补充说明）", "移動理由（預設下拉 + 補充說明）") }}</span>
                                        <div class="bm-field-controls">
                                            <cdx-button size="small" action="progressive" weight="primary" type="button" :disabled="isRunning" @click="applyAllReasons">{{ uls("一键覆盖所有行理由", "一鍵覆蓋所有行理由") }}</cdx-button>
                                        </div>
                                    </div>
                                </template>
                                <div class="bm-reason-combo">
                                    <div class="bm-reason-select-wrap">
                                        <cdx-select
                                            v-model:selected="selectedReason"
                                            :menu-items="reasonMenuItems"
                                            :default-label="uls('其他原因', '其他原因')"
                                            :disabled="isRunning"
                                        ></cdx-select>
                                    </div>
                                    <span class="bm-reason-sep">：</span>
                                    <div class="bm-reason-extra-wrap">
                                        <cdx-text-input
                                            v-model="extraReason"
                                            input-type="search"
                                            maxlength="255"
                                            :disabled="isRunning"
                                            :placeholder="uls('手动填写或补充自定义理由…', '手動填寫或補充自定義理由…')"
                                        ></cdx-text-input>
                                    </div>
                                </div>
                                <template #help-text>
                                    <div class="bm-reason-preview">{{ reasonPreviewText }}</div>
                                </template>
                            </cdx-field>

                            <div class="bm-checks-grid">
                                <div class="bm-check-cell" :title="uls('勾选后将自动在理由中附加【讨论版申请：】', '勾選後將自動在理由中附加【討論版申請：】')">
                                    <cdx-checkbox v-model="fromBoard" :inline="true" :disabled="isRunning">{{ uls("讨论版申请（附加前缀）", "討論版申請（附加前綴）") }}</cdx-checkbox>
                                </div>
                                <div class="bm-check-cell" :title="uls('如源页面存在讨论页，同时将其移动至目标讨论页', '如源頁面存在討論頁，同時將其移動至目標討論頁')">
                                    <cdx-checkbox v-model="moveTalk" :inline="true" :disabled="isRunning">{{ uls("移动关联的讨论页 (movetalk)", "移動關聯的討論頁 (movetalk)") }}</cdx-checkbox>
                                </div>
                                <div class="bm-check-cell" :title="canMoveSubpages ? uls('同时移动所有子页面（最多100个）', '同時移動所有子頁面（最多100個）') : uls('您的群组无 move-subpages 权限，无法批量移动子页面', '您的群組無 move-subpages 權限，無法批量移動子頁面')">
                                    <cdx-checkbox v-model="moveSubpages" :inline="true" :disabled="isRunning || !canMoveSubpages">{{ uls("移动子页面 (movesubpages)", "移動子頁面 (movesubpages)") }}</cdx-checkbox>
                                </div>
                                <div class="bm-check-cell" :title="canSuppressRedirect ? uls('移动后不保留重定向（需要 suppressredirect 权限）', '移動後不保留重定向（需要 suppressredirect 權限）') : uls('仅持有 suppressredirect 权限（如管理/机器人）方可不留重定向', '僅持有 suppressredirect 權限（如管理/機器人）方可不留重定向')">
                                    <cdx-checkbox v-model="noRedirect" :inline="true" :disabled="isRunning || !canSuppressRedirect">{{ uls("不留重定向 (noredirect)", "不留重定向 (noredirect)") }}</cdx-checkbox>
                                </div>
                            </div>

                            <div class="bm-options-row">
                                <cdx-field>
                                    <template #label>{{ uls("监视列表设置", "監視列表設置") }}</template>
                                    <cdx-select v-model:selected="watchlist" :menu-items="watchMenuItems" :disabled="isRunning"></cdx-select>
                                </cdx-field>

                                <cdx-field>
                                    <template #label>{{ uls("操作间隔（秒）", "操作間隔（秒）") }}</template>
                                    <cdx-text-input v-model="intervalInput" input-type="number" min="0" max="60" step="0.5" :disabled="isRunning"></cdx-text-input>
                                </cdx-field>
                            </div>
                        </div>

                        <div class="bm-actions-bar">
                            <div class="bm-btn-group">
                                <cdx-button action="progressive" weight="primary" type="button" :disabled="isRunning" @click="submitAll">
                                    {{ isRunning ? uls("移动中…", "移動中…") : uls("提交批量移动", "提交批量移動") }}
                                </cdx-button>
                                <cdx-button type="button" :disabled="isRunning || isPrechecking" @click="executePrecheck">
                                    {{ isPrechecking ? uls("预检检测中…", "預檢檢測中…") : uls("智能预检与冲突检测", "智能預檢與衝突檢測") }}
                                </cdx-button>
                                <cdx-button type="button" :disabled="isRunning" @click="addRow">{{ uls("+ 新增一行", "+ 新增一行") }}</cdx-button>
                                <cdx-button v-if="!isRunning && failedRowsCount > 0" type="button" @click="retryFailed">{{ uls("重试失败页面", "重試失敗頁面") }}</cdx-button>
                            </div>
                            <div class="bm-hint">{{ policyHintText }}</div>
                        </div>
                    </div>

                    <div v-if="isRunning" class="bm-progress-card">
                        <div class="bm-progress-top">
                            <span>{{ uls("正在执行批量移动，请勿关闭页面…", "正在執行批量移動，請勿關閉頁面…") }}</span>
                            <span>{{ stepCount }} / {{ totalCount }} ({{ progressPercent }}%)</span>
                        </div>
                        <div class="bm-progress-track">
                            <div class="bm-progress-fill" :style="{ width: progressPercent + '%' }"></div>
                        </div>
                        <cdx-progress-bar :inline="true" aria-label="Batch move progress"></cdx-progress-bar>
                    </div>

                    <div class="bm-card">
                        <div class="bm-card-header">
                            <h3 class="bm-card-title">
                                <span>{{ uls("移动页面明细与冲突检测", "移動頁面明細與衝突檢測") }}</span>
                                <cdx-info-chip status="notice">{{ moveRows.length }}</cdx-info-chip>
                            </h3>
                            <div class="bm-btn-group">
                                <cdx-button v-if="lastReportText" size="small" type="button" @click="copyReport">{{ uls("复制执行报告", "複製執行報告") }}</cdx-button>
                            </div>
                        </div>

                        <div v-if="hasRunOnce" class="bm-kpi-grid">
                            <div class="bm-kpi"><div class="bm-kpi-label">{{ uls("总页面对数", "總頁面對數") }}</div><div class="bm-kpi-val">{{ totalCount }}</div></div>
                            <div class="bm-kpi"><div class="bm-kpi-label">{{ uls("移动成功", "移動成功") }}</div><div class="bm-kpi-val bm-kpi-val--success">{{ kpiSuccess }}</div></div>
                            <div class="bm-kpi"><div class="bm-kpi-label">{{ uls("移动失败", "移動失敗") }}</div><div class="bm-kpi-val bm-kpi-val--error">{{ kpiFailed }}</div></div>
                            <div class="bm-kpi"><div class="bm-kpi-label">{{ uls("附带子页面数", "附帶子頁面數") }}</div><div class="bm-kpi-val">{{ kpiSubpages }}</div></div>
                        </div>

                        <div v-if="moveRows.length === 0" class="bm-empty-state">
                            {{ uls("请在上方多行输入框中输入移动列表，此处将展示源页面、目标页面、讨论页/子页面判定及状态。", "請在上方多行輸入框中輸入移動列表，此處將展示源頁面、目標頁面、討論頁/子頁面判定及狀態。") }}
                        </div>

                        <div v-else class="bm-table-wrap">
                            <table class="bm-table">
                                <thead>
                                    <tr>
                                        <th style="width:40px;text-align:center;">#</th>
                                        <th>{{ uls("源页面 (From)", "源頁面 (From)") }}</th>
                                        <th>{{ uls("目标页面 (To)", "目標頁面 (To)") }}</th>
                                        <th>{{ uls("讨论页 / 子页面判定", "討論頁 / 子頁面判定") }}</th>
                                        <th>{{ uls("自定义移动理由（前缀自动附加不可修改）", "自定義移動理由（前綴自動附加不可修改）") }}</th>
                                        <th>{{ uls("状态 / 返回值", "狀態 / 返回值") }}</th>
                                        <th style="width:70px;text-align:center;">{{ uls("操作", "操作") }}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr v-for="(row, idx) in moveRows" :key="row.id" :data-row-id="row.id">
                                        <td style="width:40px;text-align:center;color:var(--bm-text-subtle);">{{ idx + 1 }}</td>
                                        <td style="min-width:180px;">
                                            <cdx-text-input
                                                v-model="row.from"
                                                class="bm-table-input"
                                                :disabled="isRunning"
                                                @input="onRowFieldInput(row, 'from')"
                                                @paste="onTablePaste(idx, $event)"
                                            ></cdx-text-input>
                                            <div v-if="row.from" style="margin-top:3px;font-size:11px;">
                                                <a target="_blank" :href="getPageUrl(row.from)">{{ uls("查看源页面", "查看源頁面") }}</a>
                                            </div>
                                        </td>
                                        <td style="min-width:180px;">
                                            <cdx-text-input
                                                v-model="row.to"
                                                class="bm-table-input"
                                                :disabled="isRunning"
                                                :placeholder="uls('目标页面标题…', '目標頁面標題…')"
                                                @input="onRowFieldInput(row, 'to')"
                                                @paste="onTablePaste(idx, $event)"
                                            ></cdx-text-input>
                                            <div v-if="row.to" style="margin-top:3px;font-size:11px;">
                                                <a target="_blank" :href="getPageUrl(row.to)">{{ uls("查看目标页面", "查看目標頁面") }}</a>
                                            </div>
                                        </td>
                                        <td style="min-width:160px;">
                                            <div class="bm-precheck-pill">
                                                <cdx-info-chip
                                                    v-for="(badge, bIdx) in getPrecheckBadges(row.precheck)"
                                                    :key="bIdx"
                                                    :status="badge.status"
                                                >{{ badge.text }}</cdx-info-chip>
                                            </div>
                                        </td>
                                        <td style="min-width:200px;">
                                            <cdx-text-input
                                                v-model="row.customReason"
                                                class="bm-table-input"
                                                :class="{ 'bm-table-input--custom': row.isCustomReason }"
                                                maxlength="255"
                                                :disabled="isRunning"
                                                :placeholder="uls('自定义理由（前缀自动附加）…', '自定義理由（前綴自動附加）…')"
                                                @input="onRowFieldInput(row, 'customReason')"
                                            ></cdx-text-input>
                                        </td>
                                        <td style="min-width:180px;">
                                            <div class="bm-status-wrap">
                                                <cdx-info-chip
                                                    :status="row.status === 'success' ? 'success' : row.status === 'failed' ? 'error' : 'notice'"
                                                >
                                                    {{ row.status === 'running' ? uls('移动中…', '移動中…')
                                                        : row.status === 'success' ? uls('成功', '成功')
                                                        : row.status === 'failed' ? uls('失败', '失敗')
                                                        : uls('待处理', '待處理') }}
                                                </cdx-info-chip>
                                                <span
                                                    v-if="row.message"
                                                    class="bm-return-msg"
                                                    :class="{ 'bm-return-msg--error': row.status === 'failed' }"
                                                >{{ row.message }}</span>
                                            </div>
                                        </td>
                                        <td style="width:70px;text-align:center;">
                                            <cdx-button size="small" type="button" :disabled="isRunning" :title="uls('删除此行', '刪除此行')" @click="removeRow(row.id)">✕</cdx-button>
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
                        :primary-action="{ label: dialog.primaryLabel, actionType: 'progressive' }"
                        :default-action="dialog.defaultLabel ? { label: dialog.defaultLabel } : null"
                        @primary="onDialogPrimary"
                        @default="onDialogDefault"
                        @update:open="onDialogOpenChange"
                    >
                        <p class="bm-dialog-text">{{ dialog.text }}</p>
                    </cdx-dialog>
                </div>
            `,
        });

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
    },
]);
