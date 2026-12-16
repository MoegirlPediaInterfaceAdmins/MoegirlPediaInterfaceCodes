"use strict";

(window.RLQ ||= []).push([
    ["jquery", "mediawiki.api", "mediawiki.base", "mediawiki.util", "mediawiki.Title"],
    async () => {
        const pageName = mw.config.get("wgPageName");
        if (pageName !== "MediaWiki:BatchUndelete") {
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

        // 隐藏可能存在的旧版加载占位元素
        const $legacyLoading = $("#loading").removeAttr("class").addClass("bu-legacy-hidden").hide();
        const $legacyProgress = $("#progress").hide();
        const $legacyCurrent = $("#step");
        const $legacyTotal = $("#total");
        $("#ellipsis").hide();

        const api = new mw.Api();
        const userGroups = mw.config.get("wgUserGroups") || [];

        // 权限判定：仅限管理员（sysop）和站务（staff）使用
        const isSysopOrStaff = userGroups.includes("sysop") || userGroups.includes("staff");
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
                console.warn("BatchUndelete: @wikimedia/codex 加载失败", err);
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

        // 注入基于 Codex Design Tokens 的响应式样式（完整适配日间 / 夜间模式）
        const codexStyles = "/* WIDGET:JS-CSS */";
        mw.util.addCSS(codexStyles);

        // 无权限拦截：仅限管理员（sysop）与站务（staff）
        if (!isSysopOrStaff) {
            try {
                await api.loadMessagesIfMissing([
                    "Permissionserrors",
                    "Permissionserrorstext-withaction",
                    "Badaccess-groups",
                ]);
            } catch {}
            const permTitle = mw.message("Permissionserrors").exists() ? mw.msg("Permissionserrors") : "权限错误";
            $("#firstHeading").text(permTitle);
            document.title = permTitle;
            $("#siteSub").remove();
            $container.html(
                "<div class=\"bu-app\"><div class=\"bu-msg-error\">"
                + `<p style="margin:0 0 8px;font-weight:700;">${escapeHTML(uls("您不是管理员或STAFF，无权使用批量恢复工具！", "您不是管理員或STAFF，無權使用批量恢復工具！"))}</p>`
                + `<p style="margin:0;">${escapeHTML(uls("本工具仅限STAFF（staff）或管理员（sysop）使用。", "本工具僅限STAFF（staff）或管理員（sysop）使用。"))}</p>`
                + "</div></div>",
            );
            return;
        }

        const toolName = uls("批量恢复工具", "批量恢復工具");

        // 解析 MediaWiki:Undelete-comment-dropdown（同时兼容 ** 二级项与纯 * 一级项）
        const parseReasonDropdown = (rawText, defaultGroupTitle = uls("预设原因", "預設原因")) => {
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

        const rawUndeleteDropdown = await fetchSystemMessageText("Undelete-comment-dropdown");
        const reasonGroups = parseReasonDropdown(rawUndeleteDropdown, uls("常见恢复原因", "常見恢復原因"));

        const normalizePageTitles = (rawValue) => [
            ...new Set(
                `${rawValue || ""}`
                    .split(/\r*\n+/)
                    .map((line) => line.trim())
                    .filter(Boolean)
                    .map((line) =>
                        line
                            .replace(/^\[\[:?|\|.*\]\]$|\]\]$/g, "")
                            .replace(/^(?:cm|en|ja):/i, "")
                            .trim())
                    .filter(Boolean),
            ),
        ];

        const navigationLinks = [
            { href: mw.util.getUrl("Special:Undelete"), title: "Special:Undelete", text: uls("Special:恢复被删页面", "Special:恢復被刪頁面") },
            { href: mw.util.getUrl("Special:日志/delete"), title: "Special:日志/delete", text: uls("Special:删除日志", "Special:刪除日誌") },
            { href: mw.util.getUrl("MediaWiki:Undelete-comment-dropdown"), title: "MediaWiki:Undelete-comment-dropdown", text: uls("恢复理由下拉配置", "恢復理由下拉配置") },
        ];

        if (!Vue || !Codex) {
            $container.prepend(
                `<div class="bu-app"><div class="bu-msg-error">${escapeHTML(uls("当前环境未加载 @wikimedia/codex 模块，无法渲染界面。", "當前環境未載入 @wikimedia/codex 模組，無法渲染介面。"))}</div></div>`,
            );
            return;
        }

        const mountEl = document.createElement("div");
        $container.prepend(mountEl);

        const FallbackInfoChip = {
            props: { status: { type: String, "default": "notice" } },
            template: "<span class=\"bu-chip\" :class=\"'bu-chip--' + status\"><slot /></span>",
        };
        const FallbackProgressBar = { template: "<div></div>" };

        const postWithCsrf = (payload, client = api) =>
            new Promise((resolve) => {
                client.postWithToken("csrf", payload)
                    .done((data) => resolve({ ok: true, data }))
                    .fail((code, obj) => resolve({ ok: false, code, obj }));
            });

        const getApiWithRetry = async (params, retryCount = 10) => {
            let lastErr = null;
            for (let i = 0; i <= retryCount; i++) {
                try {
                    return await api.post(params);
                } catch (err) {
                    lastErr = err;
                }
            }
            throw lastErr;
        };

        // 判断页面是否为 File 命名空间
        const isFileNamespace = (title) => {
            try {
                const t = mw.Title.newFromText(title);
                if (t) {
                    return t.getNamespaceId() === 6;
                }
            } catch {}
            return /^(?:File|Image|文件|檔案|图像|圖像)\s*:/i.test(String(title || "").trim());
        };

        const getCanonicalTitleText = (title) => {
            try {
                const t = mw.Title.newFromText(title);
                if (t) {
                    return t.getPrefixedText();
                }
            } catch {}
            return String(title || "").trim();
        };

        const getFileArchiveMainName = (title) => {
            try {
                const t = mw.Title.newFromText(title);
                if (t && t.getNamespaceId() === 6) {
                    return t.getMain();
                }
            } catch {}
            return String(title || "")
                .replace(/^(?:File|Image|文件|檔案|图像|圖像)\s*:/i, "")
                .trim()
                .replace(/\s+/g, "_");
        };

        // 安全检查：检测页面历史已删除版本与日志中的 版本刪除 / 监督，以及媒体文件存档的监督状态
        // 注意：媒体文件（而非页面）被版本删除（filehidden/userhidden/commenthidden/descriptionhidden）不影响恢复，但媒体文件被监督（suppressed）应阻止恢复。
        const inspectSafetyAndFiles = async (rawTitle, { restoreLatestOnly = false, restoreLatestFileOnly = true } = {}) => {
            const title = getCanonicalTitleText(rawTitle);
            const reasons = [];
            const deletedRevs = [];
            const fileEntries = [];

            // 1. 检查 deletedrevisions（勾选“恢复最后版本”时仅查最新 1 条版本，不拉取全部历史）
            let drvContinue = {};
            while (true) {
                const res = await getApiWithRetry({
                    action: "query",
                    format: "json",
                    formatversion: "2",
                    titles: title,
                    prop: "deletedrevisions",
                    drvprop: "ids|flags|timestamp|user|comment",
                    drvlimit: restoreLatestOnly ? 1 : "max",
                    ...drvContinue,
                });
                const pageObj = res?.query?.pages?.[0];
                const revs = pageObj?.deletedrevisions || [];
                for (const rev of revs) {
                    if (rev.suppressed) {
                        reasons.push(`页面版本 #${rev.revid || "?"} 已被监督`);
                    }
                    if (rev.texthidden || rev.userhidden || rev.commenthidden || rev.sha1hidden) {
                        reasons.push(`页面版本 #${rev.revid || "?"} 存在版本删除`);
                    }
                    if (rev.timestamp) {
                        deletedRevs.push({ revid: rev.revid || 0, timestamp: rev.timestamp });
                    }
                }
                if (!restoreLatestOnly && res?.continue?.drvcontinue) {
                    drvContinue = { drvcontinue: res.continue.drvcontinue };
                } else {
                    break;
                }
            }

            // 按时间戳降序找到最新被删页面版本
            deletedRevs.sort((a, b) => {
                if (a.timestamp !== b.timestamp) {
                    return b.timestamp.localeCompare(a.timestamp);
                }
                return (b.revid || 0) - (a.revid || 0);
            });
            const latestTimestamp = deletedRevs[0]?.timestamp || "";

            // 2. 仅在恢复全部历史版本时，检查页面历史 logevents 中的监督与版本删除记录；
            //    勾选“恢复最后版本”时，直接以最新一条 deletedrevisions 及待恢复 filearchive 的实际状态为准，不被历史旧日志误拦
            if (!restoreLatestOnly) {
                let leContinue = {};
                while (true) {
                    const logRes = await getApiWithRetry({
                        action: "query",
                        format: "json",
                        formatversion: "2",
                        list: "logevents",
                        letitle: title,
                        lelimit: "max",
                        ...leContinue,
                    });
                    const logs = logRes?.query?.logevents || [];
                    for (const log of logs) {
                        if (log.type === "suppress") {
                            reasons.push(`存在监督日志 (${log.type}/${log.action || "?"} #${log.logid || "?"})`);
                        } else if (log.type === "delete" && (log.action === "revision" || log.action === "event")) {
                            reasons.push(`存在页面版本/日志删除记录 (${log.type}/${log.action} #${log.logid || "?"})`);
                        } else if (log.actionhidden || log.suppressed) {
                            reasons.push(`存在受限隐藏日志 (#${log.logid || "?"})`);
                        }
                    }
                    if (logRes?.continue?.lecontinue) {
                        leContinue = { lecontinue: logRes.continue.lecontinue };
                    } else {
                        break;
                    }
                }
            }

            // 3. 如果是 File 命名空间，获取 filearchive 文件存档：
            //    媒体文件被版本删除不影响批量恢复，但待恢复的媒体文件被监督（suppressed）必须阻止恢复
            if (isFileNamespace(title)) {
                const fileMain = getFileArchiveMainName(title);
                let faContinue = {};
                while (true) {
                    const faRes = await getApiWithRetry({
                        action: "query",
                        format: "json",
                        formatversion: "2",
                        list: "filearchive",
                        faprefix: fileMain,
                        faprop: "sha1|timestamp|user|size|metadata|description",
                        falimit: "max",
                        ...faContinue,
                    });
                    const archives = faRes?.query?.filearchive || [];
                    for (const fa of archives) {
                        if (fa.name !== fileMain) {
                            continue;
                        }
                        if (fa.id !== undefined && fa.id !== null) {
                            fileEntries.push({
                                id: String(fa.id),
                                timestamp: fa.timestamp || "",
                                suppressed: Boolean(fa.suppressed),
                            });
                        }
                    }
                    if (faRes?.continue?.facontinue) {
                        faContinue = { facontinue: faRes.continue.facontinue };
                    } else {
                        break;
                    }
                }
            }

            // 按时间戳 / ID 降序排列文件存档，仅检查待恢复的媒体文件版本是否被监督
            fileEntries.sort((a, b) => {
                if (a.timestamp !== b.timestamp) {
                    return b.timestamp.localeCompare(a.timestamp);
                }
                return Number(b.id) - Number(a.id);
            });
            const filesToCheck = restoreLatestFileOnly ? fileEntries.slice(0, 1) : fileEntries;
            for (const fa of filesToCheck) {
                if (fa.suppressed) {
                    reasons.push(`媒体文件存档 #${fa.id || "?"} 已被监督`);
                }
            }

            return {
                title,
                blocked: reasons.length > 0,
                reasons: [...new Set(reasons)],
                latestTimestamp,
                latestDeletedId: deletedRevs[0]?.revid,
                fileIds: [...new Set(fileEntries.map((f) => f.id))],
                latestFileId: fileEntries[0]?.id || "",
            };
        };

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

                // 若系统消息 Undelete-comment-dropdown 未配置任何条目，提供基础回退预设
                if (reasonMenuItems.length === 1) {
                    reasonMenuItems.push(
                        { label: uls("常见恢复原因", "常見恢復原因"), value: "__group__fallback", disabled: true },
                        { label: uls("用户申请", "用戶申請"), value: "用户申请" },
                        { label: uls("误删除恢复", "誤刪除恢復"), value: "误删除恢复" },
                    );
                }

                return {
                    userGroups,
                    isSysopOrStaff,
                    isBotOrFlood,
                    navigationLinks,

                    pagesText: "",
                    selectedReason: null,
                    extraReason: "",
                    fromBoard: false,
                    restoreLatestOnly: false,
                    autoUndoDeleteTag: true,
                    restoreLatestFileOnly: true,
                    watchlist: "preferences",

                    reasonMenuItems,
                    watchMenuItems: [
                        { label: uls("与参数设置同步", "與參數設置同步"), value: "preferences" },
                        { label: uls("不更改", "不更改"), value: "nochange" },
                        { label: uls("加入监视列表", "加入監視列表"), value: "watch" },
                        { label: uls("取消监视", "取消監視"), value: "unwatch" },
                    ],

                    pageRows: [], // { title, reason, isCustomReason, status, message }
                    isRunning: false,
                    stepCount: 0,
                    totalCount: 0,
                    hasRunOnce: false,
                    kpiSuccess: 0,
                    kpiFailed: 0,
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
                        list.push({ text: "Sysop 管理员", status: "error" });
                    }
                    if (this.isBotOrFlood) {
                        list.push({ text: "Bot / Flood", status: "warning" });
                    }
                    return list;
                },
                globalReason() {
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
                    if (!this.globalReason) {
                        return uls("当前全局恢复理由：（待选择或填写）", "當前全域恢復理由：（待選擇或填寫）");
                    }
                    return `${uls("当前全局恢复理由：", "當前全域恢復理由：")}${this.globalReason}`;
                },
                pageCountText() {
                    return `${this.pageRows.length} ${uls("个页面", "個頁面")}`;
                },
                progressPercent() {
                    if (!this.totalCount) {
                        return 0;
                    }
                    return Math.round(this.stepCount / this.totalCount * 100);
                },
                failedCount() {
                    return this.pageRows.filter((r) => r.status === "failed").length;
                },
                policyHintText() {
                    return this.isBotOrFlood
                        ? uls("已识别到 flood/bot 权限：提交时将自动启用 bot 标记并附加 tag:BatchTool", "已識別到 flood/bot 權限：提交時將自動啟用 bot 標記並附加 tag:BatchTool")
                        : uls("提示：下方表格中可对每个页面单独修改恢复理由", "提示：下方表格中可對每個頁面單獨修改恢復理由");
                },
            },
            watch: {
                globalReason(newVal) {
                    for (const r of this.pageRows) {
                        if (!r.isCustomReason) {
                            r.reason = newVal;
                        }
                    }
                },
                restoreLatestOnly(val) {
                    if (val) {
                        this.autoUndoDeleteTag = false;
                    }
                },
                autoUndoDeleteTag(val) {
                    if (val) {
                        this.restoreLatestOnly = false;
                    }
                },
            },
            mounted: () => {
                $legacyLoading.removeAttr("class").addClass("bu-legacy-hidden").hide();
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
                syncPagesFromTextarea() {
                    const titles = normalizePageTitles(this.pagesText);
                    const oldMap = new Map(this.pageRows.map((r) => [r.title, r]));
                    const globalReason = this.globalReason;
                    this.pageRows = titles.map((title) => {
                        const existing = oldMap.get(title);
                        if (existing) {
                            return existing;
                        }
                        return {
                            title,
                            reason: globalReason,
                            isCustomReason: false,
                            status: "pending",
                            message: "",
                        };
                    });
                },
                cleanPages() {
                    const cleaned = normalizePageTitles(this.pagesText);
                    this.pagesText = cleaned.join("\n");
                    this.syncPagesFromTextarea();
                },
                applyAllReasons() {
                    const globalReason = this.globalReason;
                    if (!globalReason) {
                        mw.notify(uls("请先在下拉框选择或手动输入全局理由！", "請先在下拉框選擇或手動輸入全域理由！"), {
                            title: toolName,
                            type: "warn",
                        });
                        return;
                    }
                    for (const r of this.pageRows) {
                        r.reason = globalReason;
                        r.isCustomReason = false;
                    }
                    mw.notify(
                        uls(`已将全局理由一键覆盖至全部 ${this.pageRows.length} 个页面。`, `已將全域理由一鍵覆蓋至全部 ${this.pageRows.length} 個頁面。`),
                        { title: toolName, type: "info" },
                    );
                },
                onRowReasonInput(row) {
                    row.isCustomReason = String(row.reason || "") !== this.globalReason;
                },
                getPageUrl: (title) => {
                    try {
                        const t = mw.Title.newFromText(title);
                        if (t) {
                            return t.getUrl();
                        }
                    } catch {}
                    return mw.util.getUrl(title);
                },
                async removeDeleteTag(title, watchlist, latestDeletedId) {
                    try {
                        // 清理不是恢复的必要步骤。单次查询失败后交由人工处理，不立即重试。
                        const cleanupApi = new mw.Api({ ajax: { timeout: 15000 } });
                        const response = await cleanupApi.post({
                            action: "query",
                            format: "json",
                            formatversion: "2",
                            prop: "revisions",
                            titles: title,
                            rvprop: "content|ids|contentmodel",
                            rvslots: "main",
                            rvlimit: 1,
                        });
                        const revision = response?.query?.pages?.[0]?.revisions?.[0];
                        const slot = revision?.slots?.main;
                        if (!latestDeletedId || revision?.revid !== latestDeletedId || slot?.contentmodel !== "wikitext" || typeof slot.content !== "string") {
                            return uls("无法确认当前版本为刚恢复的维基文本，请手动检查挂删状态", "無法確認目前版本為剛恢復的維基文字，請手動檢查掛刪狀態");
                        }

                        // 只处理页首独立模板及其专用的 noinclude 包装，不猜测嵌套或多处挂删的边界。
                        const { content } = slot;
                        const tag = /\{\{\s*(?:(?:Template|T|模板|样板|樣板):\s*)?即[将將][刪删]除\s*(?=\||\}\})/i;
                        const match = tag.exec(content);
                        if (!match) {
                            return "";
                        }
                        const manual = uls("无法安全移除挂删模板，请手动检查", "無法安全移除掛刪模板，請手動檢查");
                        const prefix = /^(\s*)(\x3cnoinclude>\s*)?$/i.exec(content.slice(0, match.index));
                        const tail = content.slice(match.index + match[0].length);
                        const closing = /^(?:\|(?:[^{}<>[\]]|\[\[[^{}<>[\]]+\]\])*)?\}\}(?!\})/.exec(tail);
                        if (!prefix || !closing) {
                            return manual;
                        }
                        let rest = tail.slice(closing[0].length);
                        if (prefix[2]) {
                            const end = /^\s*\x3c\/noinclude>/i.exec(rest);
                            if (!end) {
                                return manual;
                            }
                            rest = rest.slice(end[0].length);
                        }
                        if (!rest.trim() || tag.test(rest)) {
                            return manual;
                        }

                        const result = await postWithCsrf({
                            format: "json",
                            formatversion: "2",
                            action: "edit",
                            title,
                            baserevid: revision.revid,
                            text: prefix[1] + rest,
                            summary: "[[MediaWiki:BatchUndelete|批量恢复]]：移除即将删除模板",
                            nocreate: true,
                            minor: true,
                            watchlist,
                            tags: this.isBotOrFlood ? "BatchTool|Bot" : "BatchTool",
                            ...this.isBotOrFlood ? { bot: true } : {},
                        }, cleanupApi);
                        if (result.ok && result.data?.edit?.result === "Success" && result.data.edit.newrevid) {
                            return uls("已自动移除挂删模板", "已自動移除掛刪模板");
                        }
                        if (result.code === "http") {
                            return uls("未能确认挂删清理结果，请手动检查", "未能確認掛刪清理結果，請手動檢查");
                        }
                        const detail = result.obj?.error?.info || result.code;
                        return detail ? `${manual}（${detail}）` : manual;
                    } catch (err) {
                        return uls("请手动检查挂删状态：", "請手動檢查掛刪狀態：") + (err?.message || String(err));
                    }
                },
                async executeSinglePage(rawTitle, reasonText, watchlist) {
                    // 1. 安全检查（RevisionDelete / Suppression）与时间戳/文件存档 ID 收集
                    let safetyInfo;
                    try {
                        safetyInfo = await inspectSafetyAndFiles(rawTitle, { restoreLatestOnly: this.restoreLatestOnly, restoreLatestFileOnly: this.restoreLatestFileOnly });
                    } catch (err) {
                        return {
                            ok: false,
                            message: `[安全校验失败] 无法读取页面历史或日志：${err?.message || String(err)}`,
                        };
                    }

                    if (safetyInfo.blocked) {
                        return {
                            ok: false,
                            message: `[已阻止] 检测到存在版本删除或监督，只能手动操作！（${safetyInfo.reasons.slice(0, 2).join("；")}）`,
                        };
                    }

                    const title = safetyInfo.title;
                    const targetFileIds = this.restoreLatestFileOnly
                        ? safetyInfo.latestFileId ? [safetyInfo.latestFileId] : []
                        : safetyInfo.fileIds;

                    // 不能把“仅恢复最新”意外退化为不指定任何版本的整页恢复。
                    if (this.restoreLatestOnly && !safetyInfo.latestTimestamp && !targetFileIds.length) {
                        return { ok: false, message: "[已阻止] 未找到可恢复的最新页面版本或文件存档" };
                    }
                    const payload = {
                        format: "json",
                        formatversion: "2",
                        action: "undelete",
                        title,
                        reason: `[[MediaWiki:BatchUndelete|批量恢复]]：${reasonText}`,
                        watchlist,
                        tags: this.isBotOrFlood ? "BatchTool|Bot" : "BatchTool",
                    };
                    if (this.restoreLatestOnly && safetyInfo.latestTimestamp) {
                        payload.timestamps = safetyInfo.latestTimestamp;
                    }
                    if (targetFileIds.length > 0) {
                        payload.fileids = targetFileIds.join("|");
                    }

                    const attempt = await postWithCsrf(payload);

                    if (!attempt.ok) {
                        const finalCode = attempt.obj?.error?.code || String(attempt.code || "error");
                        const finalInfo
                            = attempt.obj?.error?.info
                                || (attempt.code instanceof Error ? attempt.code.message : String(attempt.code || "未知错误"));
                        return { ok: false, message: `[${finalCode}] ${finalInfo}` };
                    }

                    const undelInfo = attempt.data?.undelete || {};
                    const revCount = undelInfo.revisions ?? 0;
                    const fileCount = undelInfo.fileversions ?? 0;
                    const parts = [`[已恢复] 已恢复页面版本数：${revCount}`];
                    if (fileCount > 0 || targetFileIds.length > 0) {
                        parts.push(`已恢复媒体文件版本数：${fileCount}`);
                    }

                    if (this.autoUndoDeleteTag && !this.restoreLatestOnly) {
                        const notice = await this.removeDeleteTag(title, watchlist, safetyInfo.latestDeletedId);
                        if (notice) {
                            parts.push(notice);
                        }
                    }

                    return { ok: true, message: parts.join(" | ") };
                },
                async runBatchTask(targetRows) {
                    if (this.isRunning) {
                        return;
                    }
                    if (targetRows.length === 0) {
                        await this.showAlert(uls("请至少输入一个页面标题！", "請至少輸入一個頁面標題！"));
                        return;
                    }

                    const globalReason = this.globalReason;
                    const missingReasonPages = [];
                    for (const r of targetRows) {
                        const pageReason = String(r.reason ?? globalReason ?? "").trim();
                        if (!pageReason) {
                            missingReasonPages.push(r.title);
                        } else { r.reason = pageReason; }
                    }

                    if (missingReasonPages.length > 0) {
                        await this.showAlert(
                            uls(
                                `有 ${missingReasonPages.length} 个页面未填写恢复理由（如：${missingReasonPages[0]}），请选择或填写理由！`,
                                `有 ${missingReasonPages.length} 個頁面未填寫恢復理由（如：${missingReasonPages[0]}），請選擇或填寫理由！`,
                            ),
                        );
                        return;
                    }

                    const watchlist = String(this.watchlist || "preferences");
                    const extraWarning = !this.restoreLatestOnly
                        ? uls(
                            "\n注意：当前未勾选「恢复最后版本」，将恢复全部历史版本，请在恢复后自行检查页面版本内容。",
                            "\n注意：當前未勾選「恢復最後版本」，將恢復全部歷史版本，請在恢復後自行檢查頁面版本內容。",
                        )
                        : uls(
                            "\n当前已勾选「恢复最后版本」，将仅恢复每个页面的最后一个被删版本。",
                            "\n當前已勾選「恢復最後版本」，將僅恢復每個頁面的最後一個被刪版本。",
                        );

                    const confirmed = await this.showConfirm(
                        uls(
                            `请确认是否要执行【批量恢复】？\n本次共涉及 ${targetRows.length} 个页面。${extraWarning}\n（若检测到页面存在版本删除/监督记录，或媒体文件存在监督记录，将自动阻止恢复并提示手动操作）`,
                            `請確認是否要執行【批量還原】？\n本次共涉及 ${targetRows.length} 個頁面。${extraWarning}\n（若檢測到頁面存在版本刪除/監督記錄，或媒體檔案存在監督記錄，將自動阻止恢復並提示手動操作）`,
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
                    $legacyTotal.text(targetRows.length);
                    $legacyCurrent.text(0);

                    const reportLines = [`=== ${toolName}报告（共 ${targetRows.length} 个页面） ===`];

                    try {
                        for (const row of targetRows) {
                            row.status = "running";
                            row.message = "";

                            const outcome = await this.executeSinglePage(row.title, row.reason, watchlist);
                            this.stepCount += 1;
                            $legacyCurrent.text(this.stepCount);

                            if (outcome.ok) {
                                this.kpiSuccess += 1;
                                row.status = "success";
                            } else {
                                this.kpiFailed += 1;
                                row.status = "failed";
                            }
                            row.message = outcome.message;
                            reportLines.push(`* [[${row.title}]]（理由：${row.reason}）：${outcome.ok ? "成功" : "失败"} — ${outcome.message}`);
                        }

                        this.lastReportText = reportLines.join("\n");
                        mw.notify(
                            uls(
                                `批量恢复已完成：成功 ${this.kpiSuccess} 个，失败 ${this.kpiFailed} 个。`,
                                `批量恢復已完成：成功 ${this.kpiSuccess} 個，失敗 ${this.kpiFailed} 個。`,
                            ),
                            { title: toolName, type: this.kpiFailed > 0 ? "warn" : "info" },
                        );
                    } finally {
                        this.isRunning = false;
                        $legacyLoading.removeAttr("class").addClass("bu-legacy-hidden").hide();
                        $legacyProgress.hide();
                    }
                },
                submitAll() {
                    this.syncPagesFromTextarea();
                    this.runBatchTask([...this.pageRows]);
                },
                retryFailed() {
                    const failedRows = this.pageRows.filter((r) => r.status === "failed");
                    if (failedRows.length === 0) {
                        mw.notify(uls("没有需要重试的失败页面。", "沒有需要重試的失敗頁面。"), { title: toolName, type: "info" });
                        return;
                    }
                    this.runBatchTask(failedRows);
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
                    mw.notify(uls("执行结果报告已复制到剪贴板。", "執行結果報告已複製到剪貼簿。"), { title: toolName, type: "info" });
                },
            },
            template: `
                <div class="bu-app" id="buAppRoot">
                    <nav class="bu-nav">
                        <div class="bu-nav-links">
                            <span class="bu-nav-label">{{ uls("快捷导航：", "快捷導航：") }}</span>
                            <a v-for="item in navigationLinks" :key="item.title" class="bu-nav-link" target="_blank" :href="item.href" :title="item.title">{{ item.text }}</a>
                        </div>
                        <div class="bu-role-badges">
                            <cdx-info-chip v-for="badge in roleBadges" :key="badge.text" :status="badge.status">{{ badge.text }}</cdx-info-chip>
                        </div>
                    </nav>

                    <div class="bu-card">
                        <div class="bu-form-grid">
                            <div class="bu-safety-banner">
                                {{ uls("安全提示：恢复前会自动检测页面历史版本与日志中的版本删除/监督记录，以及媒体文件的监督记录，若存在则自动阻止恢复并报失败（需手动处理）；媒体文件本身的版本删除不影响批量恢复。", "安全提示：恢復前會自動檢測頁面歷史版本與日誌中的版本刪除/監督記錄，以及媒體檔案的監督記錄，若存在則自動阻止恢復並報失敗（需手動處理）；媒體檔案本身的版本刪除不影響批量恢復。") }}
                            </div>

                            <cdx-field>
                                <template #label>
                                    <div class="bu-field-top">
                                        <span>
                                            {{ uls("待恢复页面列表", "待恢復頁面列表") }}
                                            <span class="bu-hint">（{{ uls("一行一个页面，无需添加 [[]] 括号；File: 页面将连同媒体文件一并恢复", "一行一個頁面，無需添加 [[]] 括號；File: 頁面將連同媒體檔案一併恢復") }}）</span>
                                        </span>
                                        <div class="bd-field-controls bu-field-controls">
                                            <cdx-info-chip status="notice">{{ pageCountText }}</cdx-info-chip>
                                            <cdx-button size="small" type="button" :disabled="isRunning" @click="cleanPages">{{ uls("去重整理", "去重整理") }}</cdx-button>
                                        </div>
                                    </div>
                                </template>
                                <cdx-text-area
                                    v-model="pagesText"
                                    :rows="6"
                                    :disabled="isRunning"
                                    :placeholder="uls('请输入需要恢复的页面标题，每行一个…', '請輸入需要恢復的頁面標題，每行一個…')"
                                    @input="syncPagesFromTextarea"
                                ></cdx-text-area>
                            </cdx-field>

                            <cdx-field>
                                <template #label>
                                    <div class="bu-field-top">
                                        <span>{{ uls("统一恢复理由", "統一恢復理由") }}</span>
                                        <div class="bu-field-controls">
                                            <cdx-button size="small" action="progressive" weight="primary" type="button" :disabled="isRunning" @click="applyAllReasons">{{ uls("一键覆盖所有页面理由", "一鍵覆蓋所有頁面理由") }}</cdx-button>
                                        </div>
                                    </div>
                                </template>
                                <div class="bu-reason-combo">
                                    <div class="bu-reason-select-wrap">
                                        <cdx-select
                                            v-model:selected="selectedReason"
                                            :menu-items="reasonMenuItems"
                                            :default-label="uls('其他原因', '其他原因')"
                                            :disabled="isRunning"
                                        ></cdx-select>
                                    </div>
                                    <span class="bu-reason-sep">：</span>
                                    <div class="bu-reason-extra-wrap">
                                        <cdx-text-input
                                            v-model="extraReason"
                                            input-type="search"
                                            maxlength="255"
                                            :disabled="isRunning"
                                            :placeholder="uls('手动填写或补充说明…', '手動填寫或補充說明…')"
                                        ></cdx-text-input>
                                    </div>
                                </div>
                                <template #help-text>
                                    <div class="bu-reason-preview">{{ reasonPreviewText }}</div>
                                </template>
                            </cdx-field>

                            <div class="bu-options-row">
                                <cdx-field>
                                    <template #label>{{ uls("恢复选项", "恢復選項") }}</template>
                                    <div class="bu-checkbox-col">
                                        <cdx-checkbox v-model="restoreLatestOnly" :inline="true" :disabled="isRunning" :title="uls('仅恢复最后一个被删版本', '僅恢復最後一個被刪版本')">{{ uls("恢复最后版本", "恢復最後版本") }}</cdx-checkbox>
                                        <cdx-checkbox v-model="autoUndoDeleteTag" :inline="true" :disabled="isRunning" :title="uls('恢复全部历史版本后，仅移除可确认的页首挂删模板', '恢復全部歷史版本後，僅移除可確認的頁首掛刪模板')">{{ uls("恢复所有版本后自动移除挂删模板", "恢復所有版本後自動移除掛刪模板") }}</cdx-checkbox>
                                        <cdx-checkbox v-model="restoreLatestFileOnly" :inline="true" :disabled="isRunning" :title="uls('恢复 File: 页面时，仅一并恢复最新一条媒体文件版本；取消勾选则恢复全部历史媒体文件版本', '恢復 File: 頁面時，僅一併恢復最新一條媒體檔案版本；取消勾選則恢復全部歷史媒體檔案版本')">{{ uls("只恢复最新媒体文件", "只恢復最新媒體檔案") }}</cdx-checkbox>
                                    </div>
                                </cdx-field>

                                <div class="bu-options-right">
                                    <cdx-field>
                                        <template #label>{{ uls("理由前缀选项", "理由前綴選項") }}</template>
                                        <div class="bu-checkbox-row" :title="uls('勾选后将自动在理由最前面附加【讨论版申请：】', '勾選後將自動在理由最前面附加【討論版申請：】')">
                                            <cdx-checkbox v-model="fromBoard" :inline="true" :disabled="isRunning">{{ uls("讨论版申请（理由自动增加前缀）", "討論版申請（理由自動增加前綴）") }}</cdx-checkbox>
                                        </div>
                                    </cdx-field>

                                    <cdx-field>
                                        <template #label>{{ uls("监视列表设置", "監視列表設置") }}</template>
                                        <cdx-select v-model:selected="watchlist" :menu-items="watchMenuItems" :disabled="isRunning"></cdx-select>
                                    </cdx-field>
                                </div>
                            </div>
                        </div>

                        <div class="bu-actions-bar">
                            <div class="bu-btn-group">
                                <cdx-button
                                    action="progressive"
                                    weight="primary"
                                    type="button"
                                    :disabled="isRunning"
                                    @click="submitAll"
                                >
                                    {{ isRunning ? uls("恢复中…", "恢復中…") : uls("提交批量恢复", "提交批量恢復") }}
                                </cdx-button>
                                <cdx-button v-if="!isRunning && failedCount > 0" type="button" @click="retryFailed">{{ uls("重试失败页面", "重試失敗頁面") }}</cdx-button>
                            </div>
                            <div class="bu-hint">{{ policyHintText }}</div>
                        </div>
                    </div>

                    <div v-if="isRunning" class="bu-progress-card">
                        <div class="bu-progress-top">
                            <span>{{ uls("正在执行批量恢复，请勿关闭页面…", "正在執行批量恢復，請勿關閉頁面…") }}</span>
                            <span>{{ stepCount }} / {{ totalCount }} ({{ progressPercent }}%)</span>
                        </div>
                        <div class="bu-progress-track">
                            <div class="bu-progress-fill" :style="{ width: progressPercent + '%' }"></div>
                        </div>
                        <cdx-progress-bar :inline="true" aria-label="Batch undelete progress"></cdx-progress-bar>
                    </div>

                    <div class="bu-card">
                        <div class="bu-card-header">
                            <h3 class="bu-card-title">
                                <span>{{ uls("页面明细与独立理由配置", "頁面明細與獨立理由配置") }}</span>
                                <cdx-info-chip status="notice">{{ pageRows.length }}</cdx-info-chip>
                            </h3>
                            <div class="bu-btn-group">
                                <cdx-button v-if="lastReportText" size="small" type="button" @click="copyReport">{{ uls("复制执行结果", "複製執行結果") }}</cdx-button>
                            </div>
                        </div>

                        <div v-if="hasRunOnce" class="bu-kpi-grid">
                            <div class="bu-kpi"><div class="bu-kpi-label">{{ uls("总页面数", "總頁面數") }}</div><div class="bu-kpi-val">{{ totalCount }}</div></div>
                            <div class="bu-kpi"><div class="bu-kpi-label">{{ uls("成功数量", "成功數量") }}</div><div class="bu-kpi-val bu-kpi-val--success">{{ kpiSuccess }}</div></div>
                            <div class="bu-kpi"><div class="bu-kpi-label">{{ uls("失败数量", "失敗數量") }}</div><div class="bu-kpi-val bu-kpi-val--error">{{ kpiFailed }}</div></div>
                        </div>

                        <div v-if="pageRows.length === 0" class="bu-empty-state">
                            {{ uls("请在上方多行输入框中输入需要恢复的页面名称（每行一个），此处将自动生成可单独修改理由的页面列表。", "請在上方多行輸入框中輸入需要恢復的頁面名稱（每行一個），此處將自動生成可單獨修改理由的頁面列表。") }}
                        </div>

                        <div v-else class="bu-table-wrap">
                            <table class="bu-table">
                                <thead>
                                    <tr>
                                        <th style="width:48px;text-align:center;">#</th>
                                        <th>{{ uls("页面标题", "頁面標題") }}</th>
                                        <th>{{ uls("恢复理由（可针对单个页面独立修改）", "恢復理由（可針對單個頁面獨立修改）") }}</th>
                                        <th>{{ uls("状态 / 返回值", "狀態 / 返回值") }}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr v-for="(row, idx) in pageRows" :key="row.title" :data-title="row.title">
                                        <td style="width:48px;text-align:center;color:var(--bu-text-subtle);">{{ idx + 1 }}</td>
                                        <td style="min-width:180px;word-break:break-all;font-weight:600;">
                                            <a target="_blank" :href="getPageUrl(row.title)">{{ row.title }}</a>
                                        </td>
                                        <td>
                                            <cdx-text-input
                                                v-model="row.reason"
                                                class="bu-page-reason-input"
                                                :class="{ 'bu-page-reason-input--custom': row.isCustomReason }"
                                                maxlength="255"
                                                :disabled="isRunning"
                                                :placeholder="uls('可单独填写该页面的恢复理由…', '可單獨填寫該頁面的恢復理由…')"
                                                @input="onRowReasonInput(row)"
                                            ></cdx-text-input>
                                        </td>
                                        <td style="min-width:200px;">
                                            <div class="bu-status-wrap">
                                                <cdx-info-chip
                                                    :status="row.status === 'success' ? 'success' : row.status === 'failed' ? 'error' : 'notice'"
                                                >
                                                    {{ row.status === 'running' ? uls('处理中…', '處理中…')
                                                        : row.status === 'success' ? uls('成功', '成功')
                                                        : row.status === 'failed' ? uls('失败', '失敗')
                                                        : uls('待提交', '待提交') }}
                                                </cdx-info-chip>
                                                <span
                                                    v-if="row.message"
                                                    class="bu-return-msg"
                                                    :class="{ 'bd-return-msg--error': row.status === 'failed', 'bu-return-msg--error': row.status === 'failed' }"
                                                >{{ row.message }}</span>
                                            </div>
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
                        <p class="bu-dialog-text">{{ dialog.text }}</p>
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
