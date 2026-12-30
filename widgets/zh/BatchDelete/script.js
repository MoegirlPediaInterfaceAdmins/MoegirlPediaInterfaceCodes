"use strict";

(window.RLQ ||= []).push([
    ["jquery", "mediawiki.api", "mediawiki.base", "mediawiki.util", "mediawiki.Title", "ext.gadget.site-lib"],
    async () => {
        const pageName = mw.config.get("wgPageName");
        if (pageName !== "MediaWiki:BatchDelete") {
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
        const $legacyLoading = $("#loading").removeAttr("class").addClass("bd-legacy-hidden").hide();
        const $legacyProgress = $("#progress").hide();
        const $legacyCurrent = $("#step");
        const $legacyTotal = $("#total");
        $("#ellipsis").hide();

        const api = new mw.Api();
        const userGroups = mw.config.get("wgUserGroups") || [];
        const userName = mw.config.get("wgUserName") || "";

        // 权限判定：管理员/STAFF可直接删除，维护姬可挂删或自助删除，自动确认用户可自助删除本人用户页及子页面
        const isSysopOrStaff = userGroups.includes("sysop") || userGroups.includes("staff");
        const isPatrollerOnly = userGroups.includes("patroller") && !isSysopOrStaff;
        const isAutoconfirmed = userGroups.includes("autoconfirmed");
        const isAutoconfirmedOnly = !isSysopOrStaff && !isPatrollerOnly && isAutoconfirmed;
        const canSelfDelete = !isSysopOrStaff && (isPatrollerOnly || isAutoconfirmed);
        const canFetchPrefix = isSysopOrStaff || isPatrollerOnly;
        const isBotOrFlood = userGroups.includes("flood") || userGroups.includes("bot");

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
                console.warn("BatchDelete: @wikimedia/codex 加载失败", err);
            }
        }

        const { wgULS: uls } = window;

        const escapeHTML = (str) => mw.html.escape(String(str ?? ""));

        // 注入基于 Codex Design Tokens 的响应式样式（完整适配日间 / 夜间模式）
        const codexStyles = "/* WIDGET:JS-CSS */";
        mw.util.addCSS(codexStyles);

        // 无权限拦截（管理员/STAFF、维护姬、自动确认用户皆可进入）
        if (!isSysopOrStaff && !isPatrollerOnly && !isAutoconfirmed) {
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
                "<div class=\"bd-app\"><div class=\"bd-msg-error\">"
                + `<p style="margin:0 0 8px;font-weight:700;">${escapeHTML(uls("您不是自动确认用户、维护人员或STAFF，无权使用批量删除/挂删工具！", "您不是自動確認使用者、維護人員或STAFF，無權使用批量刪除/掛刪工具！"))}</p>`
                + `<p style="margin:0;">${escapeHTML(uls("本工具仅限STAFF（staff）、管理员（sysop）、维护姬（patroller）或自动确认用户（autoconfirmed）使用。", "本工具僅限STAFF（staff）、管理員（sysop）、維護姬（patroller）或自動確認使用者（autoconfirmed）使用。"))}</p>`
                + "</div></div>",
            );
            return;
        }

        const toolName = isSysopOrStaff
            ? uls("批量删除工具", "批量刪除工具")
            : isPatrollerOnly
                ? uls("批量挂删工具", "批量掛刪工具")
                : uls("用户页自助删除工具", "使用者頁面自助刪除工具");

        const deleteDetailsMap = {
            "en.moegirl.org.cn": { t: "Awaiting deletion", s: "Batch Flag for Deletion：" },
            "ja.moegirl.org.cn": { t: "Sakujo", s: "複数のページを一括削除：" },
        };
        const currentSiteDetail = deleteDetailsMap[location.hostname] || {
            t: "即将删除",
            s: "批量挂删：",
        };

        // 解析 MediaWiki:Deletereason-dropdown（同时兼容 ** 二级项与纯 * 一级项）
        const parseDeleteReasonDropdown = (rawText, defaultGroupTitle = uls("预设原因", "預設原因")) => {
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

        const rawDeleteDropdown = await fetchSystemMessageText("Deletereason-dropdown");
        const reasonGroups = parseDeleteReasonDropdown(rawDeleteDropdown, uls("常见删除原因", "常見刪除原因"));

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

        // 解析页面标题的命名空间与主标题（优先兼容 Parser.normalizeTitle，回退至 mw.Title）
        const normalizeTitleForPrefix = (rawTitle) => {
            const cleaned = String(rawTitle || "").trim();
            if (typeof window.Parser?.normalizeTitle === "function") {
                try {
                    const norm = window.Parser.normalizeTitle(cleaned);
                    if (norm && typeof norm.main === "string" && typeof norm.ns === "number") {
                        return { main: norm.main, ns: norm.ns };
                    }
                } catch {}
            }
            try {
                const t = mw.Title.newFromText(cleaned);
                if (t) {
                    return {
                        main: t.getMainText(),
                        ns: t.getNamespaceId(),
                    };
                }
            } catch {}
            return { main: cleaned, ns: 0 };
        };

        // 判定页面是否为当前登录用户本人的用户页（User:xxx）或其子页面（User:xxx/...）
        const isOwnUserPageOrSubpage = (rawTitle) => {
            if (!userName) {
                return false;
            }
            const cleaned = String(rawTitle || "").trim();
            if (!cleaned) {
                return false;
            }
            try {
                const targetTitle = mw.Title.newFromText(cleaned);
                const userTitle = mw.Title.newFromText(userName, 2);
                if (targetTitle && userTitle) {
                    if (targetTitle.getNamespaceId() !== 2) {
                        return false;
                    }
                    const targetMain = targetTitle.getMainText();
                    const userMain = userTitle.getMainText();
                    return targetMain === userMain || targetMain.startsWith(`${userMain}/`);
                }
            } catch {}
            const normalizedUser = userName.replace(/_/g, " ").trim();
            const match = cleaned.match(/^(?:User|用户|用戶|使用者)\s*:\s*(.+)$/i);
            if (!match) {
                return false;
            }
            const rest = match[1].replace(/_/g, " ").trim();
            return rest === normalizedUser || rest.startsWith(`${normalizedUser}/`);
        };

        // 带重试的 API POST 请求：仅对前缀查询的临时限流或数据库延迟退避，不重试删除或编辑。
        const queryPrefix = async (params) => {
            for (let attempt = 0; ; attempt++) {
                try {
                    const res = await api.post({ ...params, action: "query", list: "allpages", format: "json", formatversion: "2", aplimit: "max" });
                    return res?.data ?? res;
                } catch (err) {
                    if (attempt >= 2 || !["maxlag", "ratelimited"].includes(err?.code ?? err)) {
                        throw err;
                    }
                    await new Promise((resolve) => {
                        setTimeout(resolve, 5000 * 2 ** attempt);
                    });
                }
            }
        };

        const collectPrefixPages = async (titles, apfilterredir) => {
            const maxPages = 2000;
            const maxQueries = 50;
            let queries = 0;
            const pages = new Set();
            for (const title of titles) {
                const { main, ns } = normalizeTitleForPrefix(title);
                if (!main) {
                    continue;
                }
                const seen = new Set();
                let next;
                do {
                    if (++queries > maxQueries) {
                        throw new Error(uls(
                            `查询超过 ${maxQueries} 批，请减少前缀或缩小范围后重试。`,
                            `查詢超過 ${maxQueries} 批，請減少前綴或縮小範圍後重試。`,
                        ));
                    }
                    const result = await queryPrefix({ ...next, apprefix: main, apnamespace: ns, apfilterredir });
                    const rows = result?.query?.allpages;
                    if (!Array.isArray(rows) || rows.some((row) => typeof row?.title !== "string" || !row.title)) {
                        throw new Error(uls("页面列表无效", "頁面列表無效"));
                    }
                    for (const row of rows) {
                        pages.add(row.title);
                        if (pages.size > maxPages) {
                            throw new Error(uls(
                                `匹配页面超过 ${maxPages} 个，请缩小前缀范围后重试。`,
                                `符合的頁面超過 ${maxPages} 個，請縮小前綴範圍後重試。`,
                            ));
                        }
                    }
                    next = result.continue;
                    if (next !== undefined) {
                        if (typeof next?.apcontinue !== "string" || !next.apcontinue || seen.has(next.apcontinue)) {
                            throw new Error(uls("分页参数无效或重复", "分頁參數無效或重複"));
                        }
                        seen.add(next.apcontinue);
                    }
                } while (next);
            }
            return [...pages];
        };

        const navigationLinks = [
            { href: mw.util.getUrl("Special:日志/delete"), title: "Special:日志/delete", text: uls("Special:删除日志", "Special:刪除日誌") },
            ...isSysopOrStaff || isPatrollerOnly
                ? [{ href: mw.util.getUrl("Category:即将删除的页面"), title: "Category:即将删除的页面", text: uls("Category:即将删除的页面", "Category:即將刪除的頁面") }]
                : [],
            ...isSysopOrStaff
                ? [{ href: mw.util.getUrl("MediaWiki:Deletereason-dropdown"), title: "MediaWiki:Deletereason-dropdown", text: uls("删除理由下拉配置", "刪除理由下拉配置") }]
                : [],
        ];

        if (!Vue || !Codex) {
            $container.prepend(
                `<div class="bd-app"><div class="bd-msg-error">${escapeHTML(uls("当前环境未加载 @wikimedia/codex 模块，无法渲染界面。", "當前環境未載入 @wikimedia/codex 模組，無法渲染介面。"))}</div></div>`,
            );
            return;
        }

        const mountEl = document.createElement("div");
        $container.prepend(mountEl);

        const FallbackInfoChip = {
            props: { status: { type: String, "default": "notice" } },
            template: "<span class=\"bd-chip\" :class=\"'bd-chip--' + status\"><slot /></span>",
        };
        const FallbackProgressBar = { template: "<div></div>" };

        // 挂删前固定各页面的修订版本，不跟随重定向。
        const fetchBaseRevisions = async (titles) => {
            const revisions = new Map();
            for (let i = 0; i < titles.length; i += 50) {
                const chunk = titles.slice(i, i + 50);
                const { query } = await api.post({
                    action: "query",
                    prop: "info",
                    titles: chunk.join("|"),
                    formatversion: "2",
                });
                const normalized = new Map((query.normalized || []).map(({ from, fromencoded, to }) => [fromencoded ? decodeURIComponent(from) : from, to]));
                const pages = new Map(query.pages.map((page) => [page.title, page]));
                for (const title of chunk) {
                    const page = pages.get(normalized.get(title) ?? title);
                    if (page && !page.missing && !page.invalid && Number.isSafeInteger(page.lastrevid) && page.lastrevid > 0) {
                        revisions.set(title, page.lastrevid);
                    }
                }
            }
            return revisions;
        };

        const postWithCsrf = (payload) =>
            new Promise((resolve) => {
                api.postWithToken("csrf", payload)
                    .done((data) => resolve({ ok: true, data }))
                    .fail((code, obj) => resolve({ ok: false, code, obj }));
            });

        // 这些标签只写进待提交的维基文本，不能出现在 Widget 输出的标签层。
        const noinclude = (closing = false) => `${String.fromCodePoint(60)}${closing ? "/" : ""}noinclude>`;
        const buildTagWikitext = (reasonText) =>
            `${noinclude()}{{${currentSiteDetail.t}|1=${reasonText}|user=${userName}}}${noinclude(true)}`;

        const buildSelfDeleteWikitext = () => `${noinclude()}{{ns2d}}${noinclude(true)}`;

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
                    userName,
                    userGroups,
                    isSysopOrStaff,
                    isPatrollerOnly,
                    isAutoconfirmed,
                    isAutoconfirmedOnly,
                    canSelfDelete,
                    canFetchPrefix,
                    isBotOrFlood,
                    navigationLinks,

                    pagesText: "",
                    apfilterredir: "all",
                    isFetchingPrefix: false,
                    selfDeleteMode: isAutoconfirmedOnly,
                    selfDeleteTag: buildSelfDeleteWikitext(),
                    selfDeleteShortTag: "{" + "{ns2d}" + "}",
                    selectedReason: null,
                    extraReason: "",
                    fromBoard: false,
                    watchlist: "preferences",

                    redirMenuItems: [
                        { label: uls("获取全部页面", "獲取全部頁面"), value: "all" },
                        { label: uls("仅非重定向", "僅非重定向"), value: "nonredirects" },
                        { label: uls("仅重定向", "僅重定向"), value: "redirects" },
                    ],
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
                    kpiIgnored: 0,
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
                isSelfDeleteActive() {
                    return this.canSelfDelete && this.selfDeleteMode;
                },
                roleBadges() {
                    const list = [];
                    if (this.userGroups.includes("staff")) {
                        list.push({ text: "Staff 站务", status: "error" });
                    }
                    if (this.userGroups.includes("sysop")) {
                        list.push({ text: "Sysop 管理员", status: "error" });
                    }
                    if (this.isPatrollerOnly) {
                        list.push({ text: "Patroller 维护姬", status: "notice" });
                    }
                    if (this.isAutoconfirmedOnly) {
                        list.push({ text: uls("Autoconfirmed 自动确认用户", "Autoconfirmed 自動確認使用者"), status: "notice" });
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
                    if (this.canSelfDelete && this.selfDeleteMode) {
                        return `${uls("自助删除写入内容预览：", "自助刪除寫入內容預覽：")}${buildSelfDeleteWikitext()}（${uls(`仅对 User:${this.userName} 及其子页面生效，其他页面自动忽略`, `僅對 User:${this.userName} 及其子頁面生效，其他頁面自動忽略`)}）`;
                    }
                    if (!this.globalReason) {
                        return uls("当前全局理由：（待选择或填写）", "當前全域理由：（待選擇或填寫）");
                    }
                    if (this.isPatrollerOnly) {
                        return `${uls("全局挂删模板预览：", "全域掛刪模板預覽：")}${buildTagWikitext(this.globalReason)}`;
                    }
                    return `${uls("当前全局删除理由：", "當前全域刪除理由：")}${this.globalReason}`;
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
                    if (this.canSelfDelete && this.selfDeleteMode) {
                        return uls(
                            `自助删除模式：仅允许替换 User:${this.userName} 及其子页面为 ${buildSelfDeleteWikitext()}，其他页面一律自动忽略`,
                            `自助刪除模式：僅允許替換 User:${this.userName} 及其子頁面為 ${buildSelfDeleteWikitext()}，其他頁面一律自動忽略`,
                        );
                    }
                    return this.isBotOrFlood
                        ? uls("已识别到 flood/bot 权限：提交时将自动启用 bot 标记并附加 tag:BatchTool", "已識別到 flood/bot 權限：提交時將自動啟用 bot 標記並附加 tag:BatchTool")
                        : uls("提示：下方表格中可对每个页面单独修改理由", "提示：下方表格中可對每個頁面單獨修改理由");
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
            },
            mounted: () => {
                $legacyLoading.removeAttr("class").addClass("bd-legacy-hidden").hide();
                $legacyProgress.hide();
            },
            methods: {
                uls,
                isOwnUserPageOrSubpage,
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
                async fetchPrefixPages() {
                    if (!this.canFetchPrefix || this.isRunning || this.isFetchingPrefix) {
                        return;
                    }
                    const titles = normalizePageTitles(this.pagesText);
                    if (titles.length === 0) {
                        await this.showAlert(
                            uls(
                                "请先在待处理页面列表中输入至少一个页面前缀（每行一个）！",
                                "請先在待處理頁面列表中輸入至少一個頁面前綴（每行一個）！",
                            ),
                        );
                        return;
                    }

                    // 检查是否有不以 / 结尾的前缀，若有则弹窗提醒
                    const nonSlashPrefixes = titles.filter((t) => !t.endsWith("/"));
                    if (nonSlashPrefixes.length > 0) {
                        const confirmed = await this.showConfirm(
                            uls(
                                `检测到以下前缀未以“/”结尾：\n${nonSlashPrefixes.join("\n")}\n\n若前缀不以“/”结尾，将会获取所有以该文本开头的页面（而不仅是子页面）。是否仍要继续获取页面？`,
                                `檢測到以下前綴未以「/」結尾：\n${nonSlashPrefixes.join("\n")}\n\n若前綴不以「/」結尾，將會獲取所有以該文本開頭的頁面（而不僅是子頁面）。是否仍要繼續獲取頁面？`,
                            ),
                        );
                        if (!confirmed) {
                            return;
                        }
                    }

                    this.isFetchingPrefix = true;
                    try {
                        const apfilterredir = this.apfilterredir || "all";
                        const fetchedPages = await collectPrefixPages(titles, apfilterredir);

                        if (fetchedPages.length === 0) {
                            await this.showAlert(
                                uls("未找到指定前缀下的任何页面！", "未找到指定前綴下的任何頁面！"),
                            );
                            return;
                        }

                        this.pagesText = fetchedPages.join("\n");
                        this.syncPagesFromTextarea();
                        mw.notify(
                            uls(
                                `已成功获取前缀下的 ${fetchedPages.length} 个页面。`,
                                `已成功獲取前綴下的 ${fetchedPages.length} 個頁面。`,
                            ),
                            { title: toolName, type: "info" },
                        );
                    } catch (err) {
                        await this.showAlert(
                            uls(
                                `获取前缀下页面失败：${err?.message || String(err)}`,
                                `獲取前綴下頁面失敗：${err?.message || String(err)}`,
                            ),
                        );
                    } finally {
                        this.isFetchingPrefix = false;
                    }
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
                async executeSinglePage(title, reasonText, watchlist, useSelfDelete = false, baserevid = null) {
                    if ((useSelfDelete || !this.isSysopOrStaff) && (!Number.isSafeInteger(baserevid) || baserevid <= 0)) {
                        return { ok: false, message: uls("无法获取页面修订版本，已跳过", "無法取得頁面修訂版本，已跳過") };
                    }
                    const payload = (() => {
                        if (useSelfDelete) {
                            const selfEditPayload = {
                                format: "json",
                                formatversion: "2",
                                action: "edit",
                                title,
                                baserevid,
                                text: buildSelfDeleteWikitext(),
                                summary: "[[MediaWiki:BatchDelete|自助删除]]：用户页自助挂删",
                                watchlist,
                                nocreate: true,
                                tags: this.isBotOrFlood ? "BatchTool|Bot" : "BatchTool",
                            };
                            if (this.isBotOrFlood) {
                                selfEditPayload.bot = true;
                            }
                            return selfEditPayload;
                        }

                        if (this.isSysopOrStaff) {
                            const delPayload = {
                                format: "json",
                                formatversion: "2",
                                action: "delete",
                                title,
                                reason: `[[MediaWiki:BatchDelete|批量删除]]：${reasonText}`,
                                watchlist,
                                tags: this.isBotOrFlood ? "BatchTool|Bot" : "BatchTool",
                            };
                            if (this.isBotOrFlood) {
                                delPayload.bot = true;
                            }
                            return delPayload;
                        }

                        const editPayload = {
                            format: "json",
                            formatversion: "2",
                            action: "edit",
                            title,
                            baserevid,
                            text: buildTagWikitext(reasonText),
                            summary: `[[MediaWiki:BatchDelete|批量挂删]]：${currentSiteDetail.s}${reasonText}`,
                            watchlist,
                            nocreate: true,
                            tags: this.isBotOrFlood ? "BatchTool|Bot" : "BatchTool",
                        };
                        if (this.isBotOrFlood) {
                            editPayload.bot = true;
                        }
                        return editPayload;
                    })();

                    const attempt = await postWithCsrf(payload);

                    if (attempt.ok) {
                        const res = attempt.data;
                        if (!useSelfDelete && this.isSysopOrStaff) {
                            const delInfo = res?.delete || {};
                            return { ok: true, message: `[已删除] ${delInfo.logid ? `logid: #${delInfo.logid}` : "已删除"}` };
                        }
                        const editInfo = res?.edit || {};
                        if (editInfo.result && editInfo.result !== "Success") {
                            return { ok: false, message: `[edit-${editInfo.result}] ${JSON.stringify(editInfo)}` };
                        }
                        const revDetail
                            = editInfo.nochange !== undefined
                                ? "内容无变化 (nochange)"
                                : editInfo.newrevid
                                    ? `revid: #${editInfo.newrevid}`
                                    : useSelfDelete
                                        ? "已写入 {{ns2d}}"
                                        : "已写入挂删模板";
                        return { ok: true, message: `[${useSelfDelete ? "已自助挂删" : "已挂删"}] ${revDetail}` };
                    }

                    const finalCode = attempt.obj?.error?.code || String(attempt.code || "error");
                    const finalInfo
                        = attempt.obj?.error?.info
                            || (attempt.code instanceof Error ? attempt.code.message : String(attempt.code || "未知错误"));
                    return { ok: false, message: `[${finalCode}] ${finalInfo}` };
                },
                async runBatchTask(targetRows, forceSelfDelete = null) {
                    if (this.isRunning || this.isFetchingPrefix) {
                        return;
                    }
                    if (targetRows.length === 0) {
                        await this.showAlert(uls("请至少输入一个页面标题！", "請至少輸入一個頁面標題！"));
                        return;
                    }

                    const useSelfDelete
                        = this.canSelfDelete && (forceSelfDelete !== null ? forceSelfDelete : this.selfDeleteMode);

                    const globalReason = this.globalReason;
                    if (!useSelfDelete) {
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
                                    `有 ${missingReasonPages.length} 个页面未填写理由（如：${missingReasonPages[0]}），请选择或填写理由！`,
                                    `有 ${missingReasonPages.length} 個頁面未填寫理由（如：${missingReasonPages[0]}），請選擇或填寫理由！`,
                                ),
                            );
                            return;
                        }
                    } else {
                        for (const r of targetRows) {
                            r.reason = String(r.reason ?? globalReason ?? "").trim();
                        }
                    }

                    // 自助删除模式下预先校验是否包含至少一个本人用户页或子页面
                    if (useSelfDelete) {
                        const validSelfRows = targetRows.filter((r) => isOwnUserPageOrSubpage(r.title));
                        if (validSelfRows.length === 0) {
                            for (const r of targetRows) {
                                r.status = "ignored";
                                r.message = uls(
                                    `[已忽略] 仅允许本人用户页及子页面（User:${this.userName}）`,
                                    `[已忽略] 僅允許本人用戶頁及子頁面（User:${this.userName}）`,
                                );
                            }
                            this.hasRunOnce = true;
                            this.totalCount = targetRows.length;
                            this.stepCount = targetRows.length;
                            this.kpiSuccess = 0;
                            this.kpiFailed = 0;
                            this.kpiIgnored = targetRows.length;
                            await this.showAlert(
                                uls(
                                    `自助删除仅允许对您本人的用户页及其子页面（User:${this.userName} 及 User:${this.userName}/...）悬挂 {{ns2d}}，其他页面已一律忽略！`,
                                    `自助刪除僅允許對您本人的用戶頁及其子頁面（User:${this.userName} 及 User:${this.userName}/...）懸掛 {{ns2d}}，其他頁面已一律忽略！`,
                                ),
                            );
                            return;
                        }
                    }

                    const watchlist = String(this.watchlist || "preferences");
                    const actionName = useSelfDelete
                        ? uls(`用户页自助删除（写入 ${buildSelfDeleteWikitext()}）`, `用戶頁自助刪除（寫入 ${buildSelfDeleteWikitext()}）`)
                        : this.isSysopOrStaff
                            ? uls("批量删除", "批量刪除")
                            : uls("批量挂删（写入 {{即将删除}}）", "批量掛刪（寫入 {{即将删除}}）");

                    const confirmText = useSelfDelete
                        ? uls(
                            `请确认是否要执行【${actionName}】？\n本次共提交 ${targetRows.length} 个页面（仅对 User:${this.userName} 及其子页面生效，其他页面将一律忽略）。`,
                            `請確認是否要執行【${actionName}】？\n本次共提交 ${targetRows.length} 個頁面（僅對 User:${this.userName} 及其子頁面生效，其他頁面將一律忽略）。`,
                        )
                        : uls(
                            `请确认是否要执行【${actionName}】？\n本次共涉及 ${targetRows.length} 个页面。`,
                            `請確認是否要執行【${actionName}】？\n本次共涉及 ${targetRows.length} 個頁面。`,
                        );

                    this.isRunning = true;
                    try {
                        let baseRevisions;
                        if (useSelfDelete || !this.isSysopOrStaff) {
                            try {
                                baseRevisions = await fetchBaseRevisions(targetRows
                                    .filter(({ title }) => !useSelfDelete || isOwnUserPageOrSubpage(title))
                                    .map(({ title }) => title));
                            } catch (err) {
                                await this.showAlert(uls(
                                    `获取页面修订版本失败：${err?.message || String(err)}`,
                                    `取得頁面修訂版本失敗：${err?.message || String(err)}`,
                                ));
                                return;
                            }
                        }

                        const confirmed = await this.showConfirm(`${confirmText}\n\n${targetRows.map(({ title }) => title).join("\n")}`);
                        if (!confirmed) {
                            return;
                        }

                        this.hasRunOnce = true;
                        this.stepCount = 0;
                        this.totalCount = targetRows.length;
                        this.kpiSuccess = 0;
                        this.kpiFailed = 0;
                        this.kpiIgnored = 0;
                        $legacyTotal.text(targetRows.length);
                        $legacyCurrent.text(0);

                        const reportLines = [`=== ${actionName}报告（共 ${targetRows.length} 个页面） ===`];

                        for (const row of targetRows) {
                            if (useSelfDelete && !isOwnUserPageOrSubpage(row.title)) {
                                this.stepCount += 1;
                                this.kpiIgnored += 1;
                                $legacyCurrent.text(this.stepCount);
                                row.status = "ignored";
                                row.message = uls(
                                    "[已忽略] 非本人用户页或子页面",
                                    "[已忽略] 非本人用戶頁或子頁面",
                                );
                                reportLines.push(`* [[${row.title}]]：已忽略 — ${row.message}`);
                                continue;
                            }

                            row.status = "running";
                            row.message = "";

                            const outcome = await this.executeSinglePage(row.title, row.reason, watchlist, useSelfDelete, baseRevisions?.get(row.title));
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
                            const reasonLabel = !useSelfDelete && row.reason ? `（理由：${row.reason}）` : "";
                            reportLines.push(`* [[${row.title}]]${reasonLabel}：${outcome.ok ? "成功" : "失败"} — ${outcome.message}`);
                        }

                        this.lastReportText = reportLines.join("\n");
                        const ignoredSummary = this.kpiIgnored > 0 ? `，忽略 ${this.kpiIgnored} 个` : "";
                        const ignoredSummaryHant = this.kpiIgnored > 0 ? `，忽略 ${this.kpiIgnored} 個` : "";
                        mw.notify(
                            uls(
                                `${actionName}已完成：成功 ${this.kpiSuccess} 个，失败 ${this.kpiFailed} 个${ignoredSummary}。`,
                                `${actionName}已完成：成功 ${this.kpiSuccess} 個，失敗 ${this.kpiFailed} 個${ignoredSummaryHant}。`,
                            ),
                            { title: toolName, type: this.kpiFailed > 0 ? "warn" : "info" },
                        );
                    } finally {
                        this.isRunning = false;
                        $legacyLoading.removeAttr("class").addClass("bd-legacy-hidden").hide();
                        $legacyProgress.hide();
                    }
                },
                submitAll() {
                    this.syncPagesFromTextarea();
                    this.runBatchTask([...this.pageRows], null);
                },
                submitSelfDelete() {
                    this.selfDeleteMode = true;
                    this.syncPagesFromTextarea();
                    this.runBatchTask([...this.pageRows], true);
                },
                retryFailed() {
                    const failedRows = this.pageRows.filter((r) => r.status === "failed");
                    if (failedRows.length === 0) {
                        mw.notify(uls("没有需要重试的失败页面。", "沒有需要重試的失敗頁面。"), { title: toolName, type: "info" });
                        return;
                    }
                    this.runBatchTask(failedRows, null);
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
                <div class="bd-app" id="bdAppRoot">
                    <nav class="bd-nav">
                        <div class="bd-nav-links">
                            <span class="bd-nav-label">{{ uls("快捷导航：", "快捷導航：") }}</span>
                            <a v-for="item in navigationLinks" :key="item.title" class="bd-nav-link" target="_blank" :href="item.href" :title="item.title">{{ item.text }}</a>
                        </div>
                        <div class="bd-role-badges">
                            <cdx-info-chip v-for="badge in roleBadges" :key="badge.text" :status="badge.status">{{ badge.text }}</cdx-info-chip>
                        </div>
                    </nav>

                    <div class="bd-card">
                        <div class="bd-form-grid">
                            <div v-if="isAutoconfirmedOnly" class="bd-self-banner">
                                {{ uls("您当前以自动确认用户身份使用【自助删除】功能：仅支持将本人用户页（User:" + userName + "）及其子页面全页替换为 " + selfDeleteTag + "，其他页面将一律自动忽略。", "您當前以自動確認使用者身份使用【自助刪除】功能：僅支援將本人用戶頁（User:" + userName + "）及其子頁面全頁替換為 " + selfDeleteTag + "，其他頁面將一律自動忽略。") }}
                            </div>

                            <cdx-field>
                                <template #label>
                                    <div class="bd-field-top">
                                        <span>
                                            {{ canFetchPrefix ? uls("待处理页面列表 / 页面前缀", "待處理頁面列表 / 頁面前綴") : uls("待处理页面列表", "待處理頁面列表") }}
                                            <span class="bd-hint">（{{ canFetchPrefix ? uls("一行一个页面或前缀，无需添加 [[]] 括号", "一行一個頁面或前綴，無需添加 [[]] 括號") : uls("一行一个页面，无需添加 [[]] 括号", "一行一個頁面，無需添加 [[]] 括號") }}）</span>
                                        </span>
                                        <div class="bd-field-controls">
                                            <cdx-info-chip status="notice">{{ pageCountText }}</cdx-info-chip>
                                            <div v-if="canFetchPrefix" class="bd-redir-select-wrap" :title="uls('按前缀获取页面时的重定向过滤条件', '按前綴獲取頁面時的重定向過濾條件')">
                                                <cdx-select
                                                    v-model:selected="apfilterredir"
                                                    :menu-items="redirMenuItems"
                                                    :disabled="isRunning || isFetchingPrefix"
                                                ></cdx-select>
                                            </div>
                                            <cdx-button v-if="canFetchPrefix" size="small" type="button" :disabled="isRunning || isFetchingPrefix" @click="fetchPrefixPages">
                                                {{ isFetchingPrefix ? uls("获取中…", "獲取中…") : uls("获取前缀下页面", "獲取前綴下頁面") }}
                                            </cdx-button>
                                            <cdx-button size="small" type="button" :disabled="isRunning || isFetchingPrefix" @click="cleanPages">{{ uls("去重整理", "去重整理") }}</cdx-button>
                                        </div>
                                    </div>
                                </template>
                                <cdx-text-area
                                    v-model="pagesText"
                                    :rows="6"
                                    :disabled="isRunning || isFetchingPrefix"
                                    :placeholder="canFetchPrefix ? uls('请输入页面标题或前缀，每行一个…', '請輸入頁面標題或前綴，每行一個…') : uls('请输入您的用户页或子页面（如 User:' + userName + '/sandbox），每行一个…', '請輸入您的用戶頁或子頁面（如 User:' + userName + '/sandbox），每行一個…')"
                                    @input="syncPagesFromTextarea"
                                ></cdx-text-area>
                            </cdx-field>

                            <cdx-field v-if="!isSelfDeleteActive">
                                <template #label>
                                    <div class="bd-field-top">
                                        <span>{{ uls("统一理由", "統一理由") }}</span>
                                        <div class="bd-field-controls">
                                            <cdx-button size="small" action="progressive" weight="primary" type="button" :disabled="isRunning" @click="applyAllReasons">{{ uls("一键覆盖所有页面理由", "一鍵覆蓋所有頁面理由") }}</cdx-button>
                                        </div>
                                    </div>
                                </template>
                                <div class="bd-reason-combo">
                                    <div class="bd-reason-select-wrap">
                                        <cdx-select
                                            v-model:selected="selectedReason"
                                            :menu-items="reasonMenuItems"
                                            :default-label="uls('其他原因', '其他原因')"
                                            :disabled="isRunning"
                                        ></cdx-select>
                                    </div>
                                    <span class="bd-reason-sep">：</span>
                                    <div class="bd-reason-extra-wrap">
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
                                    <div class="bd-reason-preview">{{ reasonPreviewText }}</div>
                                </template>
                            </cdx-field>

                            <div class="bd-options-row">
                                <cdx-field v-if="!isSelfDeleteActive">
                                    <template #label>{{ uls("理由前缀选项", "理由前綴選項") }}</template>
                                    <div class="bd-checkbox-row" :title="uls('勾选后将自动在理由最前面附加【讨论版申请：】', '勾選後將自動在理由最前面附加【討論版申請：】')">
                                        <cdx-checkbox v-model="fromBoard" :inline="true" :disabled="isRunning">{{ uls("讨论版申请（理由自动增加前缀）", "討論版申請（理由自動增加前綴）") }}</cdx-checkbox>
                                    </div>
                                </cdx-field>

                                <cdx-field v-if="canSelfDelete">
                                    <template #label>{{ uls("自助删除选项", "自助刪除選項") }}</template>
                                    <div class="bd-checkbox-row" :title="uls('仅允许给自己用户页及其子页面悬挂 ' + selfDeleteTag + '，其他页面一律忽略', '僅允許給自己用戶頁及其子頁面懸掛 ' + selfDeleteTag + '，其他頁面一律忽略')">
                                        <cdx-checkbox v-model="selfDeleteMode" :inline="true" :disabled="isRunning || isAutoconfirmedOnly">
                                            {{ uls("自助删除模式（替换全页为 " + selfDeleteTag + "，仅限本人用户页及子页面）", "自助刪除模式（替換全頁為 " + selfDeleteTag + "，僅限本人用戶頁及子頁面）") }}
                                        </cdx-checkbox>
                                    </div>
                                </cdx-field>

                                <cdx-field>
                                    <template #label>{{ uls("监视列表设置", "監視列表設置") }}</template>
                                    <cdx-select v-model:selected="watchlist" :menu-items="watchMenuItems" :disabled="isRunning"></cdx-select>
                                </cdx-field>
                            </div>
                        </div>

                        <div class="bd-actions-bar">
                            <div class="bd-btn-group">
                                <cdx-button
                                    :action="isSysopOrStaff ? 'destructive' : 'progressive'"
                                    weight="primary"
                                    type="button"
                                    :disabled="isRunning || isFetchingPrefix"
                                    @click="submitAll"
                                >
                                    {{ isRunning
                                        ? uls("处理中…", "處理中…")
                                        : isSysopOrStaff
                                          ? uls("提交批量删除", "提交批量刪除")
                                          : isSelfDeleteActive
                                            ? uls("提交自助删除", "提交自助刪除")
                                            : uls("提交批量挂删", "提交批量掛刪") }}
                                </cdx-button>
                                <cdx-button v-if="!isRunning && failedCount > 0" type="button" :disabled="isFetchingPrefix" @click="retryFailed">{{ uls("重试失败页面", "重試失敗頁面") }}</cdx-button>
                            </div>
                            <div class="bd-hint">{{ policyHintText }}</div>
                        </div>
                    </div>

                    <div v-if="isRunning" class="bd-progress-card">
                        <div class="bd-progress-top">
                            <span>{{ uls("正在执行批量操作，请勿关闭页面…", "正在執行批量操作，請勿關閉頁面…") }}</span>
                            <span>{{ stepCount }} / {{ totalCount }} ({{ progressPercent }}%)</span>
                        </div>
                        <div class="bd-progress-track">
                            <div class="bd-progress-fill" :style="{ width: progressPercent + '%' }"></div>
                        </div>
                        <cdx-progress-bar :inline="true" aria-label="Batch delete progress"></cdx-progress-bar>
                    </div>

                    <div class="bd-card">
                        <div class="bd-card-header">
                            <h3 class="bd-card-title">
                                <span>{{ isSelfDeleteActive ? uls("待自助删除页面明细", "待自助刪除頁面明細") : uls("页面明细与独立理由配置", "頁面明細與獨立理由配置") }}</span>
                                <cdx-info-chip status="notice">{{ pageRows.length }}</cdx-info-chip>
                            </h3>
                            <div class="bd-btn-group">
                                <cdx-button v-if="lastReportText" size="small" type="button" @click="copyReport">{{ uls("复制执行结果", "複製執行結果") }}</cdx-button>
                            </div>
                        </div>

                        <div v-if="hasRunOnce" class="bd-kpi-grid">
                            <div class="bd-kpi"><div class="bd-kpi-label">{{ uls("总页面数", "總頁面數") }}</div><div class="bd-kpi-val">{{ totalCount }}</div></div>
                            <div class="bd-kpi"><div class="bd-kpi-label">{{ uls("成功数量", "成功數量") }}</div><div class="bd-kpi-val bd-kpi-val--success">{{ kpiSuccess }}</div></div>
                            <div class="bd-kpi"><div class="bd-kpi-label">{{ uls("失败数量", "失敗數量") }}</div><div class="bd-kpi-val bd-kpi-val--error">{{ kpiFailed }}</div></div>
                            <div v-if="kpiIgnored > 0" class="bd-kpi"><div class="bd-kpi-label">{{ uls("忽略数量", "忽略數量") }}</div><div class="bd-kpi-val bd-kpi-val--warn">{{ kpiIgnored }}</div></div>
                        </div>

                        <div v-if="pageRows.length === 0" class="bd-empty-state">
                            {{ isSelfDeleteActive ? uls("请在上方多行输入框中输入本人用户页或子页面（每行一个），此处将自动生成待处理列表。", "請在上方多行輸入框中輸入本人用戶頁或子頁面（每行一個），此處將自動生成待處理列表。") : uls("请在上方多行输入框中输入页面名称或前缀（每行一个），此处将自动生成可单独修改理由的页面列表。", "請在上方多行輸入框中輸入頁面名稱或前綴（每行一個），此處將自動生成可單獨修改理由的頁面列表。") }}
                        </div>

                        <div v-else class="bd-table-wrap">
                            <table class="bd-table">
                                <thead>
                                    <tr>
                                        <th style="width:48px;text-align:center;">#</th>
                                        <th>{{ uls("页面标题", "頁面標題") }}</th>
                                        <th v-if="!isSelfDeleteActive">{{ uls("执行理由（可针对单个页面独立修改）", "執行理由（可針對單個頁面獨立修改）") }}</th>
                                        <th>{{ uls("状态 / 返回值", "狀態 / 返回值") }}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr v-for="(row, idx) in pageRows" :key="row.title" :data-title="row.title">
                                        <td style="width:48px;text-align:center;color:var(--bd-text-subtle);">{{ idx + 1 }}</td>
                                        <td style="min-width:180px;word-break:break-all;font-weight:600;">
                                            <a target="_blank" :href="getPageUrl(row.title)">{{ row.title }}</a>
                                        </td>
                                        <td v-if="!isSelfDeleteActive">
                                            <cdx-text-input
                                                v-model="row.reason"
                                                class="bd-page-reason-input"
                                                :class="{ 'bd-page-reason-input--custom': row.isCustomReason }"
                                                maxlength="255"
                                                :disabled="isRunning"
                                                :placeholder="uls('可单独填写该页面的理由…', '可單獨填寫該頁面的理由…')"
                                                @input="onRowReasonInput(row)"
                                            ></cdx-text-input>
                                        </td>
                                        <td style="min-width:200px;">
                                            <div class="bd-status-wrap">
                                                <cdx-info-chip
                                                    :status="row.status === 'success' ? 'success' : row.status === 'failed' ? 'error' : row.status === 'ignored' ? 'warning' : 'notice'"
                                                >
                                                    {{ row.status === 'running' ? uls('处理中…', '處理中…')
                                                        : row.status === 'success' ? uls('成功', '成功')
                                                        : row.status === 'failed' ? uls('失败', '失敗')
                                                        : row.status === 'ignored' ? uls('已忽略', '已忽略')
                                                        : uls('待提交', '待提交') }}
                                                </cdx-info-chip>
                                                <span
                                                    v-if="row.message"
                                                    class="bd-return-msg"
                                                    :class="{ 'bd-return-msg--error': row.status === 'failed', 'bd-return-msg--warn': row.status === 'ignored' }"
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
                        <p class="bd-dialog-text">{{ dialog.text }}</p>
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
