"use strict";

(window.RLQ ||= []).push([
    [
        "jquery",
        "mediawiki.api",
        "mediawiki.ForeignApi",
        "mediawiki.base",
        "mediawiki.util",
        "mediawiki.Title",
        "mediawiki.user",
        "ext.gadget.site-lib",
    ],
    async () => {
        const pageName = mw.config.get("wgPageName");
        if (pageName !== "MediaWiki:BatchUpload" && pageName !== "MediaWiki:Uploader") {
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
        const $legacyLoading = $("#loading").removeAttr("class").addClass("bu-legacy-hidden").hide();
        const $legacyProgress = $("#progress").hide();
        const $legacyCurrent = $("#step");
        const $legacyTotal = $("#total");
        $("#ellipsis").hide();

        const localApi = new mw.Api();
        const userGroups = mw.config.get("wgUserGroups") || [];

        const { wgULS: uls } = window;

        const escapeHTML = (str) => mw.html.escape(String(str ?? ""));

        // 获取用户权限并判断 upload 权限
        const userRights = await mw.user.getRights();
        const canUpload = userRights.includes("upload");

        // 1. 无权限拦截：未持有 upload 权限时直接中断并提示
        if (!canUpload) {
            try {
                await localApi.loadMessagesIfMissing([
                    "Permissionserrors",
                    "Permissionserrorstext-withaction",
                    "Badaccess-groups",
                    "Action-upload",
                ]);
            } catch {}
            const permTitle = mw.message("Permissionserrors").exists()
                ? mw.msg("Permissionserrors")
                : uls("权限错误", "權限錯誤");
            $("#firstHeading").text(permTitle);
            document.title = permTitle;
            $("#siteSub, #contentSub").remove();
            $container.html(
                "<div class=\"cdx-message cdx-message--block cdx-message--error\" style=\"margin:16px 0;\" role=\"alert\">"
                + "<div class=\"cdx-message__content\">"
                + `<p style="margin:0 0 6px;font-weight:700;">${escapeHTML(uls("您当前无权上传文件，无法使用批量上传工具！", "您當前無權上傳文件，無法使用批次上傳工具！"))}</p>`
                + `<p style="margin:0;">${escapeHTML(uls("使用本工具需要具备上传文件（upload）权限。请确认您已登录且账号具备相应权限。", "使用本工具需要具備上傳文件（upload）權限。請確認您已登入且帳號具備相應權限。"))}</p>`
                + "</div></div>",
            );
            return;
        }

        if (mw.loader.getState("vue") === null || mw.loader.getState("@wikimedia/codex") === null) {
            $container.html(
                "<div class=\"cdx-message cdx-message--block cdx-message--error\" style=\"margin:16px 0;\">"
                + `<div class="cdx-message__content">${escapeHTML(uls("当前站点未注册 Vue 或 Codex 模块，无法加载批量上传界面。", "當前站點未註冊 Vue 或 Codex 模組，無法載入批次上傳介面。"))}</div>`
                + "</div>",
            );
            return;
        }

        // 3. 共享站地址为 commons.moegirl.org.cn（适当放宽超时以应对多分类/后置任务处理）
        const isCommonsSite = /^commons\.moegirl\.org\.cn$/i.test(location.hostname);
        const commonsOrigin = "https://commons.moegirl.org.cn";
        const commonsApiUrl = `${commonsOrigin}/api.php`;
        const commonsApi = isCommonsSite
            ? new mw.Api({ ajax: { timeout: 60000 } })
            : new mw.ForeignApi(commonsApiUrl, { ajax: { timeout: 60000 } });

        // 共享站的上传限流对整个批次生效，而非只影响当前文件。
        let nextUploadAt = 0;
        const waitForUploadSlot = async () => {
            while (nextUploadAt > Date.now()) {
                const delay = nextUploadAt - Date.now();
                await new Promise((resolve) => {
                    setTimeout(resolve, delay);
                });
            }
            if (nextUploadAt !== 0) {
                // 恢复上传时错开并发请求，避免冷却结束后再次集中触发限流。
                nextUploadAt = Date.now() + 1000;
            }
        };

        // 2. 覆盖权限判定
        const reuploadGroups = [
            "techeditor",
            "file-maintainer",
            "patroller",
            "sysop",
            "staff",
            "interface-admin",
            "bot",
        ];
        const reuploadOwnGroups = ["goodeditor", "honoredmaintainer"];
        const canReuploadAny = reuploadGroups.some((g) => userGroups.includes(g));
        const canReuploadOwnOnly = !canReuploadAny && reuploadOwnGroups.some((g) => userGroups.includes(g));
        const hasReuploadCapability = canReuploadAny || canReuploadOwnOnly;
        const isBotOrFlood = userGroups.includes("flood") || userGroups.includes("bot");
        const canBatchQuery = ["sysop", "staff", "bot", "flood"].some((g) => userGroups.includes(g));

        const toolName = uls("批量上传工具", "批次上傳工具");

        const allowedFileTypes = [
            "png",
            "gif",
            "jpg",
            "jpeg",
            "webp",
            "svg",
            "pdf",
            "jp2",
            "mp3",
            "ttf",
            "woff2",
            "ogg",
            "ogv",
            "oga",
            "flac",
            "opus",
            "wav",
            "webm",
            "midi",
            "mid",
            "mpg",
            "mpeg",
        ];
        const previewableImageTypes = ["jpg", "png", "jpeg", "gif", "webp", "svg"];

        // 解析 MediaWiki:Licenses 格式文本
        const parseMediaWikiLicenses = (rawText) => {
            const lines = String(rawText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            const groups = [];
            let currentGroup = {
                group: uls("常用协议", "常用協議"),
                items: [],
            };

            for (const line of lines) {
                if (line.startsWith("**")) {
                    const clean = line.replace(/^\*+\s*/, "").trim();
                    if (!clean) {
                        continue;
                    }
                    let templateName = clean;
                    let displayLabel = clean;
                    if (clean.includes("|")) {
                        const parts = clean.split("|");
                        templateName = parts[0].trim();
                        displayLabel = parts.slice(1).join("|").trim();
                    }
                    if (templateName) {
                        currentGroup.items.push({
                            value: templateName,
                            label: displayLabel || templateName,
                        });
                    }
                } else if (line.startsWith("*")) {
                    const groupName = line.replace(/^\*+\s*/, "").trim();
                    if (groupName) {
                        if (currentGroup.items.length > 0) {
                            groups.push(currentGroup);
                        }
                        currentGroup = {
                            group: groupName,
                            items: [],
                        };
                    }
                }
            }
            if (currentGroup.items.length > 0) {
                groups.push(currentGroup);
            }
            return groups;
        };

        // 从 commons.moegirl.org.cn 动态读取 MediaWiki:Licenses
        const fetchCommonsLicensesText = async () => {
            try {
                const res = await commonsApi.get({
                    action: "query",
                    meta: "allmessages",
                    ammessages: "Licenses",
                    amlang: mw.config.get("wgUserLanguage") || "zh-cn",
                    formatversion: "2",
                });
                const content = res?.query?.allmessages?.[0]?.content;
                if (content && content.includes("*")) {
                    return content;
                }
            } catch (e) {
                console.warn("BatchUpload: failed to load allmessages Licenses from Commons", e);
            }
            try {
                const pageRes = await commonsApi.get({
                    action: "query",
                    prop: "revisions",
                    titles: "MediaWiki:Licenses",
                    rvprop: "content",
                    rvslots: "main",
                    formatversion: "2",
                });
                const content = pageRes?.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content;
                if (content && content.includes("*")) {
                    return content;
                }
            } catch (e) {
                console.warn("BatchUpload: failed to load page MediaWiki:Licenses from Commons", e);
            }
            return "";
        };

        const rawLicensesText = await fetchCommonsLicensesText();
        const licenseGroups = parseMediaWikiLicenses(rawLicensesText);
        const defaultLicenseValue = "Copyright";

        // 构造兼容 Codex CdxSelect 的平铺分组菜单项
        const licenseMenuItems = (() => {
            const items = [];
            let hasDefault = false;
            licenseGroups.forEach((g, idx) => {
                items.push({
                    label: g.group,
                    value: `__group__${idx}`,
                    disabled: true,
                });
                for (const opt of g.items) {
                    if (opt.value.toLowerCase() === defaultLicenseValue.toLowerCase()) {
                        hasDefault = true;
                    }
                    items.push({
                        label: opt.label,
                        value: opt.value,
                    });
                }
            });
            if (!hasDefault) {
                items.unshift({
                    label: defaultLicenseValue,
                    value: defaultLicenseValue,
                });
            }
            return items;
        })();

        const navigationLinks = [
            {
                href: `${commonsOrigin}/Special:%E4%B8%8A%E4%BC%A0%E6%96%87%E4%BB%B6`,
                title: "commons:Special:上传文件",
                text: uls("共享站:上传文件", "共享站:上傳文件"),
            },
            {
                href: `${commonsOrigin}/Special:%E6%97%A5%E5%BF%97/upload`,
                title: "commons:Special:日志/upload",
                text: uls("共享站:上传日志", "共享站:上傳日誌"),
            },
            {
                href: `${commonsOrigin}/Special:%E6%96%87%E4%BB%B6%E5%88%97%E8%A1%A8`,
                title: "commons:Special:文件列表",
                text: uls("共享站:文件列表", "共享站:文件列表"),
            },
            {
                href: `${commonsOrigin}/Special:%E7%9B%91%E8%A7%86%E5%88%97%E8%A1%A8`,
                title: "commons:Special:监视列表",
                text: uls("共享站:监视列表", "共享站:監視列表"),
            },
        ];

        const codexStyles = "/* WIDGET:JS-CSS */";
        mw.util.addCSS(codexStyles);

        mw.loader.using(["vue", "@wikimedia/codex"], (require) => {
            const Vue = require("vue");
            const Codex = require("@wikimedia/codex");

            const FallbackInfoChip = {
                name: "FallbackInfoChip",
                props: { status: { type: String, "default": "notice" } },
                template: "<span class=\"bu-chip\" :class=\"'bu-chip--' + status\"><slot /></span>",
            };

            const mountNode = document.createElement("div");
            mountNode.id = "buAppMount";
            $container.prepend(mountNode);

            const app = Vue.createMwApp({
                data: () => ({
                    uls,
                    toolName,
                    isCommonsSite,
                    commonsOrigin,
                    navigationLinks,
                    userGroups,
                    canReuploadAny,
                    canReuploadOwnOnly,
                    hasReuploadCapability,
                    isBotOrFlood,
                    canBatchQuery,
                    licenseGroups,
                    licenseMenuItems,
                    defaultLicenseValue,

                    globalPrefix: "",
                    globalLicense: defaultLicenseValue,
                    globalChara: "",
                    globalAuthor: "",
                    globalSource: "",
                    categoryInput: "",
                    globalCategories: [],

                    charaHints: [],
                    charaFocusIdx: -1,
                    authorHints: [],
                    authorFocusIdx: -1,
                    categoryHints: [],
                    categoryFocusIdx: -1,

                    diffMode: true,
                    globalOverwrite: false,
                    isDragOver: false,

                    filesList: [],
                    focusedFileId: null,
                    fileIdCounter: 0,
                    isUploading: false,
                    isPrechecking: false,

                    showProgress: false,
                    progressLabel: "",
                    completedCount: 0,
                    totalUploadCount: 0,

                    showKpi: false,
                    kpiTotal: 0,
                    kpiSuccess: 0,
                    kpiSkipped: 0,
                    kpiFailed: 0,

                    lastReportText: "",
                    acceptStr: allowedFileTypes.map((ext) => `.${ext}`).join(","),

                    dialogOpen: false,
                    dialogMode: "alert",
                    dialogTitle: "",
                    dialogMessage: "",
                    dialogPromptValue: "",
                    dialogResolver: null,

                    // 图片预览弹窗状态
                    previewFileId: null,
                    previewDimensions: null,
                    previewLoadError: false,

                    // 批量外链弹窗状态
                    batchUrlOpen: false,
                    batchUrlText: "",
                    batchUrlBrowserFetch: true,
                }),
                computed: {
                    roleBadges() {
                        const list = [
                            {
                                text: this.isCommonsSite
                                    ? this.uls("当前站点：萌娘共享", "當前站點：萌娘共享")
                                    : "ForeignApi → commons.moegirl.org.cn",
                                status: "progressive",
                            },
                        ];
                        if (this.userGroups.includes("staff")) {
                            list.push({ text: "Staff 站务", status: "error" });
                        }
                        if (this.userGroups.includes("sysop")) {
                            list.push({ text: "Sysop 管理员", status: "error" });
                        }
                        if (this.userGroups.includes("patroller")) {
                            list.push({ text: "Patroller 维护姬", status: "progressive" });
                        }
                        if (this.userGroups.includes("file-maintainer")) {
                            list.push({ text: "File Maintainer 文件维护员", status: "progressive" });
                        }
                        if (this.canReuploadAny) {
                            list.push({
                                text: this.uls("持有覆盖文件权限 (reupload)", "持有覆蓋文件權限 (reupload)"),
                                status: "success",
                            });
                        } else if (this.canReuploadOwnOnly) {
                            list.push({
                                text: this.uls("持有覆盖自身文件权限 (reupload-own)", "持有覆蓋自身文件權限 (reupload-own)"),
                                status: "warning",
                            });
                        }
                        if (this.isBotOrFlood) {
                            list.push({ text: "Bot / Flood", status: "warning" });
                        }
                        return list;
                    },
                    progressPercent() {
                        if (!this.totalUploadCount) {
                            return 0;
                        }
                        return Math.round(this.completedCount / this.totalUploadCount * 100);
                    },
                    hasFailedFiles() {
                        return this.filesList.some((f) => f.status === "failed");
                    },
                    showPrecheckBtn() {
                        return this.canBatchQuery || this.globalOverwrite;
                    },
                    dialogPrimaryAction() {
                        return {
                            label: this.uls("确定", "確定"),
                            actionType: "progressive",
                        };
                    },
                    dialogDefaultAction() {
                        if (this.dialogMode === "alert") {
                            return undefined;
                        }
                        return {
                            label: this.uls("取消", "取消"),
                        };
                    },
                    previewIndex() {
                        if (!this.previewFileId) {
                            return -1;
                        }
                        return this.filesList.findIndex((f) => f.id === this.previewFileId);
                    },
                    previewItem() {
                        if (this.previewIndex < 0) {
                            return null;
                        }
                        return this.filesList[this.previewIndex] || null;
                    },
                    batchUrlPrimaryAction() {
                        return {
                            label: this.uls("解析并添加到列表", "解析並添加到列表"),
                            actionType: "progressive",
                        };
                    },
                    batchUrlDefaultAction() {
                        return {
                            label: this.uls("取消", "取消"),
                        };
                    },
                },
                mounted() {
                    this._clickTimer = null;
                    this._charaTimer = null;
                    this._authorTimer = null;
                    this._catTimer = null;
                    this._outsideClickHandler = (e) => {
                        const target = e.target;
                        if (!target.closest?.(".bu-chara-box")) {
                            this.charaHints = [];
                        }
                        if (!target.closest?.(".bu-author-box")) {
                            this.authorHints = [];
                        }
                        if (!target.closest?.(".bu-cat-box")) {
                            this.categoryHints = [];
                        }
                    };
                    this._previewKeyHandler = (e) => {
                        if (!this.previewItem) {
                            return;
                        }
                        if (e.key === "Escape") {
                            e.preventDefault();
                            this.closePreview();
                        } else if (e.key === "ArrowLeft") {
                            e.preventDefault();
                            this.stepPreview(-1);
                        } else if (e.key === "ArrowRight") {
                            e.preventDefault();
                            this.stepPreview(1);
                        }
                    };
                    document.addEventListener("click", this._outsideClickHandler);
                    document.addEventListener("keydown", this._previewKeyHandler);
                },
                beforeUnmount() {
                    document.removeEventListener("click", this._outsideClickHandler);
                    document.removeEventListener("keydown", this._previewKeyHandler);
                    for (const f of this.filesList) {
                        if (typeof f.body !== "string" && f.objectUrl) {
                            try {
                                URL.revokeObjectURL(f.objectUrl);
                            } catch {}
                        }
                    }
                },
                methods: {
                    openDialog(mode, message, title, defaultValue = "") {
                        return new Promise((resolve) => {
                            this.dialogMode = mode;
                            this.dialogTitle = title || this.toolName;
                            this.dialogMessage = String(message ?? "");
                            this.dialogPromptValue = defaultValue;
                            this.dialogResolver = resolve;
                            this.dialogOpen = true;
                        });
                    },
                    showAlert(message, title) {
                        return this.openDialog("alert", message, title);
                    },
                    showConfirm(message, title) {
                        return this.openDialog("confirm", message, title);
                    },
                    showPrompt(message, title, defaultValue = "") {
                        return this.openDialog("prompt", message, title, defaultValue);
                    },
                    onDialogPrimary() {
                        const resolver = this.dialogResolver;
                        const mode = this.dialogMode;
                        const val = String(this.dialogPromptValue || "").trim();
                        this.dialogOpen = false;
                        this.dialogResolver = null;
                        if (resolver) {
                            resolver(mode === "prompt" ? val : true);
                        }
                    },
                    onDialogDefault() {
                        const resolver = this.dialogResolver;
                        const mode = this.dialogMode;
                        this.dialogOpen = false;
                        this.dialogResolver = null;
                        if (resolver) {
                            resolver(mode === "prompt" ? "" : false);
                        }
                    },
                    onDialogUpdateOpen(open) {
                        if (!open && this.dialogResolver) {
                            this.onDialogDefault();
                        }
                    },

                    sanitizeSingleCategory: (rawCat) => String(rawCat || "")
                        .replace(/^\[\[:?(?:Category|Cat|分类|分類):|\|.*\]\]$|\]\]$/gi, "")
                        .trim()
                        .replace(/[\s\u00A0\u3000]+/g, "_"),
                    areCategoriesEqual: (a, b) => {
                        const arrA = Array.isArray(a) ? a : [];
                        const arrB = Array.isArray(b) ? b : [];
                        if (arrA.length !== arrB.length) {
                            return false;
                        }
                        return arrA.every((val, idx) => val === arrB[idx]);
                    },
                    isPreviewableImage: (fileBody, fileName) => {
                        const targets = [fileName, typeof fileBody === "string" ? fileBody : fileBody?.name].filter(Boolean);
                        for (const t of targets) {
                            const str = String(t);
                            const extMatch = str.match(/\.([^.?#]+)(?:[?#].*)?$/);
                            if (extMatch && previewableImageTypes.includes(extMatch[1].toLowerCase())) {
                                return true;
                            }
                            const qMatch = str.match(/[?&]format=([a-z0-9]+)/i);
                            if (qMatch && previewableImageTypes.includes(qMatch[1].toLowerCase())) {
                                return true;
                            }
                        }
                        return false;
                    },
                    extractFileNameFromUrl: (rawUrl, fallbackIdx) => {
                        let candidate;
                        try {
                            const u = new URL(rawUrl);
                            const lastSeg = u.pathname.split("/").filter(Boolean).pop() || "";
                            try {
                                candidate = decodeURIComponent(lastSeg);
                            } catch {
                                candidate = lastSeg;
                            }
                            if (candidate && !/\.[a-z0-9]{2,5}$/i.test(candidate)) {
                                const fmt = u.searchParams.get("format") || u.searchParams.get("ext");
                                if (fmt && allowedFileTypes.includes(fmt.toLowerCase())) {
                                    candidate = `${candidate}.${fmt.toLowerCase()}`;
                                }
                            }
                        } catch {
                            const seg = String(rawUrl).replace(/^.+\/([^/?#]+).*$/, "$1");
                            try {
                                candidate = decodeURIComponent(seg);
                            } catch {
                                candidate = seg;
                            }
                        }
                        return candidate || `url_file_${fallbackIdx}.png`;
                    },
                    formatFileSize: (bytes) => {
                        if (typeof bytes !== "number" || Number.isNaN(bytes)) {
                            return "";
                        }
                        if (bytes < 1024) {
                            return `${bytes} B`;
                        }
                        if (bytes < 1024 * 1024) {
                            return `${(bytes / 1024).toFixed(1)} KB`;
                        }
                        return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
                    },
                    getFinalFileName(item) {
                        return `${String(this.globalPrefix || "").trim()}${item.fileName}`;
                    },
                    getCommonsFileUrl(item) {
                        return `${this.commonsOrigin}/File:${encodeURIComponent(this.getFinalFileName(item))}`;
                    },

                    // 图片预览弹窗控制
                    openPreview(item) {
                        if (!item) {
                            return;
                        }
                        this.focusedFileId = item.id;
                        this.previewFileId = item.id;
                        this.previewDimensions = null;
                        this.previewLoadError = false;
                    },
                    closePreview() {
                        this.previewFileId = null;
                        this.previewDimensions = null;
                        this.previewLoadError = false;
                    },
                    stepPreview(delta) {
                        if (this.filesList.length === 0 || this.previewIndex < 0) {
                            return;
                        }
                        const nextIdx = this.previewIndex + delta;
                        if (nextIdx < 0 || nextIdx >= this.filesList.length) {
                            return;
                        }
                        this.openPreview(this.filesList[nextIdx]);
                    },
                    onPreviewImageLoad(e) {
                        const img = e.target;
                        if (img && img.naturalWidth && img.naturalHeight) {
                            this.previewDimensions = `${img.naturalWidth} × ${img.naturalHeight}`;
                        }
                    },
                    onPreviewImageError() {
                        this.previewLoadError = true;
                        this.previewDimensions = null;
                    },
                    async copyFileName(item) {
                        if (!item) {
                            return;
                        }
                        const fullFileName = this.getFinalFileName(item);
                        try {
                            await navigator.clipboard.writeText(fullFileName);
                            mw.notify(this.uls(`已复制文件名：${fullFileName}`, `已複製文件名：${fullFileName}`), {
                                type: "info",
                            });
                        } catch {}
                    },

                    checkSpecialLicense(val) {
                        if (val === "none:gotoCommons") {
                            this.showAlert(
                                this.uls(
                                    "该协议需要手动填写授权证明，请前往萌娘共享（commons.moegirl.org.cn）普通上传页面进行上传！",
                                    "該協議需要手動填寫授權證明，請前往萌娘共享（commons.moegirl.org.cn）普通上傳頁面進行上傳！",
                                ),
                                this.toolName,
                            );
                            window.open(`${this.commonsOrigin}/Special:%E4%B8%8A%E4%BC%A0%E6%96%87%E4%BB%B6`, "_blank");
                        }
                    },
                    syncNonCustomRowsWithGlobal() {
                        const globalCats = [...this.globalCategories];
                        const globalChara = String(this.globalChara || "").trim();
                        const globalAuthor = String(this.globalAuthor || "").trim();
                        const globalSource = String(this.globalSource || "").trim();
                        const globalLic = String(this.globalLicense || this.defaultLicenseValue).trim();

                        for (const item of this.filesList) {
                            if (!item.customFlags.categories) {
                                item.categories = [...globalCats];
                            }
                            if (!item.customFlags.charaName) {
                                item.charaName = globalChara;
                            }
                            if (!item.customFlags.author) {
                                item.author = globalAuthor;
                            }
                            if (!item.customFlags.source) {
                                item.source = globalSource;
                            }
                            if (!item.customFlags.license) {
                                item.license = globalLic;
                            }
                        }
                    },
                    onGlobalLicenseChange(val) {
                        this.globalLicense = val;
                        this.checkSpecialLicense(val);
                        this.syncNonCustomRowsWithGlobal();
                    },
                    onGlobalOverwriteChange(checked) {
                        this.globalOverwrite = Boolean(checked);
                        if (this.globalOverwrite) {
                            this.diffMode = false;
                        }
                        for (const item of this.filesList) {
                            item.isOverwrite = this.globalOverwrite;
                        }
                        if (this.globalOverwrite) {
                            mw.notify(
                                this.uls(
                                    "已开启整体覆盖上传模式：将覆盖萌娘共享上的现有同名文件，无需填写分类等信息。",
                                    "已開啟整體覆蓋上傳模式：將覆蓋萌娘共享上的現有同名文件，無需填寫分類等信息。",
                                ),
                                { type: "info" },
                            );
                        }
                    },

                    fetchCommonsCategoryHints: async (keyword) => {
                        const res = await commonsApi.get({
                            action: "query",
                            list: "search",
                            srsearch: keyword,
                            srnamespace: 14,
                            srlimit: 20,
                            formatversion: "2",
                        });
                        const list = res?.query?.search || [];
                        return list
                            .map((item) => String(item.title || "").replace(/^(?:Category|分类|分類):/i, ""))
                            .filter(Boolean);
                    },
                    onGlobalCharaInput() {
                        this.syncNonCustomRowsWithGlobal();
                        clearTimeout(this._charaTimer);
                        const val = String(this.globalChara || "").trim();
                        if (!val) {
                            this.charaHints = [];
                            this.charaFocusIdx = -1;
                            return;
                        }
                        this._charaTimer = setTimeout(async () => {
                            try {
                                this.charaHints = await this.fetchCommonsCategoryHints(val);
                                this.charaFocusIdx = -1;
                            } catch {}
                        }, 350);
                    },
                    onCharaKeydown(e) {
                        if (e.key === "ArrowDown" && this.charaHints.length > 0) {
                            e.preventDefault();
                            this.charaFocusIdx = (this.charaFocusIdx + 1) % this.charaHints.length;
                        } else if (e.key === "ArrowUp" && this.charaHints.length > 0) {
                            e.preventDefault();
                            this.charaFocusIdx = (this.charaFocusIdx - 1 + this.charaHints.length) % this.charaHints.length;
                        } else if (e.key === "Enter" && this.charaFocusIdx >= 0 && this.charaHints[this.charaFocusIdx]) {
                            e.preventDefault();
                            this.selectCharaHint(this.charaHints[this.charaFocusIdx]);
                        } else if (e.key === "Escape") {
                            this.charaHints = [];
                        }
                    },
                    selectCharaHint(name) {
                        this.globalChara = name;
                        this.charaHints = [];
                        this.charaFocusIdx = -1;
                        this.syncNonCustomRowsWithGlobal();
                    },

                    onGlobalAuthorInput() {
                        this.syncNonCustomRowsWithGlobal();
                        clearTimeout(this._authorTimer);
                        const val = String(this.globalAuthor || "").trim();
                        if (!val) {
                            this.authorHints = [];
                            this.authorFocusIdx = -1;
                            return;
                        }
                        this._authorTimer = setTimeout(async () => {
                            try {
                                const list = await this.fetchCommonsCategoryHints(val.startsWith("作者:") ? val : `作者:${val}`);
                                this.authorHints = [
                                    ...new Set(list.map((c) => String(c).replace(/^作者:/i, "").trim()).filter(Boolean)),
                                ];
                                this.authorFocusIdx = -1;
                            } catch {}
                        }, 350);
                    },
                    onAuthorKeydown(e) {
                        if (e.key === "ArrowDown" && this.authorHints.length > 0) {
                            e.preventDefault();
                            this.authorFocusIdx = (this.authorFocusIdx + 1) % this.authorHints.length;
                        } else if (e.key === "ArrowUp" && this.authorHints.length > 0) {
                            e.preventDefault();
                            this.authorFocusIdx = (this.authorFocusIdx - 1 + this.authorHints.length) % this.authorHints.length;
                        } else if (e.key === "Enter" && this.authorFocusIdx >= 0 && this.authorHints[this.authorFocusIdx]) {
                            e.preventDefault();
                            this.selectAuthorHint(this.authorHints[this.authorFocusIdx]);
                        } else if (e.key === "Escape") {
                            this.authorHints = [];
                        }
                    },
                    selectAuthorHint(name) {
                        this.globalAuthor = name;
                        this.authorHints = [];
                        this.authorFocusIdx = -1;
                        this.syncNonCustomRowsWithGlobal();
                    },

                    onCategoryInput() {
                        clearTimeout(this._catTimer);
                        const val = String(this.categoryInput || "").trim();
                        if (!val) {
                            this.categoryHints = [];
                            this.categoryFocusIdx = -1;
                            return;
                        }
                        this._catTimer = setTimeout(async () => {
                            try {
                                this.categoryHints = await this.fetchCommonsCategoryHints(val);
                                this.categoryFocusIdx = -1;
                            } catch {}
                        }, 350);
                    },
                    onCategoryKeydown(e) {
                        if (e.key === "ArrowDown" && this.categoryHints.length > 0) {
                            e.preventDefault();
                            this.categoryFocusIdx = (this.categoryFocusIdx + 1) % this.categoryHints.length;
                        } else if (e.key === "ArrowUp" && this.categoryHints.length > 0) {
                            e.preventDefault();
                            this.categoryFocusIdx = (this.categoryFocusIdx - 1 + this.categoryHints.length) % this.categoryHints.length;
                        } else if (e.key === "Enter") {
                            e.preventDefault();
                            if (this.categoryFocusIdx >= 0 && this.categoryHints[this.categoryFocusIdx]) {
                                this.addGlobalCategory(this.categoryHints[this.categoryFocusIdx]);
                            } else {
                                this.addGlobalCategory(this.categoryInput);
                            }
                        } else if (e.key === "Escape") {
                            this.categoryHints = [];
                        }
                    },
                    addGlobalCategory(rawCat) {
                        if (this.isUploading || this.globalOverwrite) {
                            return;
                        }
                        const sanitized = this.sanitizeSingleCategory(rawCat);
                        if (!sanitized) {
                            return;
                        }
                        if (!this.globalCategories.includes(sanitized)) {
                            this.globalCategories.push(sanitized);
                        }
                        this.categoryInput = "";
                        this.categoryHints = [];
                        this.categoryFocusIdx = -1;
                        this.syncNonCustomRowsWithGlobal();
                    },
                    removeGlobalCategory(idx) {
                        if (this.isUploading || this.globalOverwrite) {
                            return;
                        }
                        this.globalCategories.splice(idx, 1);
                        this.syncNonCustomRowsWithGlobal();
                    },

                    addRowCategory(item) {
                        if (this.isUploading || item.isOverwrite) {
                            return;
                        }
                        const sanitized = this.sanitizeSingleCategory(item.catInput);
                        if (!sanitized) {
                            return;
                        }
                        if (!Array.isArray(item.categories)) {
                            item.categories = [];
                        }
                        if (!item.categories.includes(sanitized)) {
                            item.categories.push(sanitized);
                        }
                        item.catInput = "";
                        item.customFlags.categories = !this.areCategoriesEqual(item.categories, this.globalCategories);
                    },
                    removeRowCategory(item, idx) {
                        if (this.isUploading || item.isOverwrite) {
                            return;
                        }
                        item.categories.splice(idx, 1);
                        item.customFlags.categories = !this.areCategoriesEqual(item.categories, this.globalCategories);
                    },

                    createFileEntry(fileBody, options = {}) {
                        this.fileIdCounter += 1;
                        const rawName
                            = options.customFileName
                                || (typeof fileBody === "string"
                                    ? this.extractFileNameFromUrl(fileBody, this.fileIdCounter)
                                    : fileBody.name);
                        const globalSource = String(this.globalSource || "").trim();
                        const item = {
                            id: this.fileIdCounter,
                            body: fileBody,
                            objectUrl: typeof fileBody === "string" ? fileBody : URL.createObjectURL(fileBody),
                            fileName: rawName || `file_${this.fileIdCounter}.png`,
                            isOverwrite: Boolean(this.globalOverwrite),
                            useBrowserFetch: Boolean(options.useBrowserFetch),
                            categories: [...this.globalCategories],
                            catInput: "",
                            charaName: String(this.globalChara || "").trim(),
                            author: String(this.globalAuthor || "").trim(),
                            source: globalSource,
                            license: String(this.globalLicense || this.defaultLicenseValue).trim(),
                            customFlags: {
                                categories: false,
                                charaName: false,
                                author: false,
                                source: false,
                                license: false,
                            },
                            status: "pending",
                            message: "",
                            isExistsError: false,
                        };
                        if (!this.focusedFileId) {
                            this.focusedFileId = item.id;
                        }
                        return item;
                    },
                    triggerFilePicker() {
                        if (!this.isUploading) {
                            this.$refs.fileInput?.click();
                        }
                    },
                    async onFileInputChange(e) {
                        const input = e.target;
                        await this.appendLocalFiles(input.files);
                        input.value = "";
                    },
                    async onDropFiles(e) {
                        this.isDragOver = false;
                        if (this.isUploading) {
                            return;
                        }
                        const dtFiles = e.dataTransfer?.files;
                        if (dtFiles && dtFiles.length > 0) {
                            await this.appendLocalFiles(dtFiles);
                        }
                    },
                    async appendLocalFiles(rawFiles) {
                        const list = Array.from(rawFiles || []);
                        for (const file of list) {
                            if (this.filesList.length >= 99) {
                                mw.notify(this.uls("一次最多上传 99 个文件！", "一次最多上傳 99 個文件！"), { type: "warn" });
                                break;
                            }
                            const extMatch = String(file.name || "").match(/\.([^.]+)$/);
                            const ext = extMatch ? extMatch[1].toLowerCase() : "";
                            if (!allowedFileTypes.includes(ext)) {
                                await this.showAlert(
                                    this.uls(`文件【${file.name}】格式不支持上传！`, `文件【${file.name}】格式不支持上傳！`),
                                    this.toolName,
                                );
                                continue;
                            }
                            if (file.size / 1024 / 1024 > 20) {
                                await this.showAlert(
                                    this.uls(`文件【${file.name}】大小超过 20MB，无法上传！`, `文件【${file.name}】大小超過 20MB，無法上傳！`),
                                    this.toolName,
                                );
                                continue;
                            }
                            this.filesList.push(this.createFileEntry(file));
                        }
                    },
                    openBatchUrlModal() {
                        if (this.isUploading) {
                            return;
                        }
                        if (this.filesList.length >= 99) {
                            mw.notify(this.uls("一次最多上传 99 个文件！", "一次最多上傳 99 個文件！"), { type: "warn" });
                            return;
                        }
                        this.batchUrlText = "";
                        this.batchUrlOpen = true;
                    },
                    submitBatchUrls() {
                        const lines = String(this.batchUrlText || "")
                            .split(/\r?\n/)
                            .map((l) => l.trim())
                            .filter(Boolean);
                        if (lines.length === 0) {
                            mw.notify(this.uls("请先输入至少一条外链地址！", "請先輸入至少一條外鏈地址！"), { type: "warn" });
                            return;
                        }

                        const existingUrls = new Set(
                            this.filesList.filter((f) => typeof f.body === "string").map((f) => f.body),
                        );
                        let addedCount = 0;
                        let skippedInvalid = 0;
                        let skippedDuplicate = 0;
                        let reachedLimit = false;

                        for (const line of lines) {
                            if (this.filesList.length >= 99) {
                                reachedLimit = true;
                                break;
                            }
                            let url = line;
                            let customFileName = "";
                            const pipeIdx = line.indexOf("|");
                            if (pipeIdx > 0) {
                                url = line.slice(0, pipeIdx).trim();
                                customFileName = line.slice(pipeIdx + 1).trim();
                            }
                            if (!/^https?:\/\/\S+/i.test(url)) {
                                skippedInvalid += 1;
                                continue;
                            }
                            if (existingUrls.has(url)) {
                                skippedDuplicate += 1;
                                continue;
                            }
                            existingUrls.add(url);
                            this.filesList.push(
                                this.createFileEntry(url, {
                                    customFileName,
                                    useBrowserFetch: this.batchUrlBrowserFetch,
                                }),
                            );
                            addedCount += 1;
                        }

                        this.batchUrlOpen = false;
                        const summary = [
                            this.uls(`已添加 ${addedCount} 个外链文件`, `已添加 ${addedCount} 個外鏈文件`),
                            skippedDuplicate > 0
                                ? this.uls(`跳过重复 ${skippedDuplicate} 条`, `跳過重複 ${skippedDuplicate} 條`)
                                : "",
                            skippedInvalid > 0
                                ? this.uls(`忽略无效格式 ${skippedInvalid} 条`, `忽略無效格式 ${skippedInvalid} 條`)
                                : "",
                            reachedLimit
                                ? this.uls("（已达单次 99 个文件上限）", "（已達單次 99 個文件上限）")
                                : "",
                        ]
                            .filter(Boolean)
                            .join("，");
                        mw.notify(summary, { type: addedCount > 0 ? "info" : "warn" });
                    },
                    async onCardClick(item) {
                        this.focusedFileId = item.id;
                        if (this._clickTimer) {
                            clearTimeout(this._clickTimer);
                            this._clickTimer = null;
                            await this.copyFileName(item);
                        } else {
                            this._clickTimer = setTimeout(() => {
                                this._clickTimer = null;
                            }, 300);
                        }
                    },
                    removeFileById(id) {
                        if (this.isUploading) {
                            return;
                        }
                        const target = this.filesList.find((f) => f.id === id);
                        if (target && typeof target.body !== "string" && target.objectUrl) {
                            try {
                                URL.revokeObjectURL(target.objectUrl);
                            } catch {}
                        }
                        this.filesList = this.filesList.filter((f) => f.id !== id);
                        if (this.focusedFileId === id) {
                            this.focusedFileId = this.filesList[0]?.id || null;
                        }
                        if (this.previewFileId === id) {
                            this.closePreview();
                        }
                    },
                    async clearAllFiles() {
                        if (this.isUploading || this.filesList.length === 0) {
                            return;
                        }
                        const ok = await this.showConfirm(
                            this.uls("确定要清空当前所有待上传文件吗？", "確定要清空當前所有待上傳文件嗎？"),
                            this.toolName,
                        );
                        if (!ok) {
                            return;
                        }
                        for (const f of this.filesList) {
                            if (typeof f.body !== "string" && f.objectUrl) {
                                try {
                                    URL.revokeObjectURL(f.objectUrl);
                                } catch {}
                            }
                        }
                        this.filesList = [];
                        this.focusedFileId = null;
                        this.closePreview();
                        this.showKpi = false;
                        this.lastReportText = "";
                    },
                    onRowFieldChange(item, field) {
                        const val = String(item[field] || "").trim();
                        item[field] = val;
                        if (field === "license") {
                            this.checkSpecialLicense(val);
                        }
                        const globalDefaults = {
                            charaName: String(this.globalChara || "").trim(),
                            author: String(this.globalAuthor || "").trim(),
                            source: String(this.globalSource || "").trim(),
                            license: String(this.globalLicense || this.defaultLicenseValue).trim(),
                        };
                        item.customFlags[field] = val !== globalDefaults[field];
                    },
                    applyGlobalToAll() {
                        if (this.filesList.length === 0) {
                            mw.notify(this.uls("请先添加待上传的文件！", "請先添加待上傳的文件！"), { type: "warn" });
                            return;
                        }
                        const globalCats = [...this.globalCategories];
                        const globalChara = String(this.globalChara || "").trim();
                        const globalAuthor = String(this.globalAuthor || "").trim();
                        const globalSource = String(this.globalSource || "").trim();
                        const globalLic = String(this.globalLicense || this.defaultLicenseValue).trim();

                        for (const item of this.filesList) {
                            item.categories = [...globalCats];
                            item.catInput = "";
                            item.charaName = globalChara;
                            item.author = globalAuthor;
                            item.source = globalSource;
                            item.license = globalLic;
                            item.customFlags = {
                                categories: false,
                                charaName: false,
                                author: false,
                                source: false,
                                license: false,
                            };
                        }
                        mw.notify(
                            this.uls(
                                `已将全局预设信息覆盖至全部 ${this.filesList.length} 个文件。`,
                                `已將全域預設信息覆蓋至全部 ${this.filesList.length} 個文件。`,
                            ),
                            { type: "info" },
                        );
                    },
                    async syncFocusedToAll() {
                        if (this.filesList.length === 0) {
                            mw.notify(this.uls("当前未添加任何文件！", "當前未添加任何文件！"), { type: "warn" });
                            return;
                        }
                        const currentFile = this.filesList.find((f) => f.id === this.focusedFileId) || this.filesList[0];
                        if (!currentFile) {
                            mw.notify(this.uls("当前未选中文件！", "當前未選中文件！"), { type: "warn" });
                            return;
                        }
                        const ok = await this.showConfirm(
                            this.uls(
                                `确定要将当前选中文件【${currentFile.fileName}】的信息（覆盖设置、分类、角色名、作者、源地址、授权协议，不含文件名）同步到全部 ${this.filesList.length} 个文件中吗？`,
                                `確定要將當前選中文件【${currentFile.fileName}】的信息（覆蓋設置、分類、角色名、作者、源地址、授權協議，不含文件名）同步到全部 ${this.filesList.length} 個文件中嗎？`,
                            ),
                            this.toolName,
                        );
                        if (!ok) {
                            return;
                        }
                        const globalChara = String(this.globalChara || "").trim();
                        const globalAuthor = String(this.globalAuthor || "").trim();
                        const globalSource = String(this.globalSource || "").trim();
                        const globalLic = String(this.globalLicense || this.defaultLicenseValue).trim();
                        for (const item of this.filesList) {
                            item.isOverwrite = currentFile.isOverwrite;
                            item.categories = [...currentFile.categories || []];
                            item.catInput = "";
                            item.charaName = currentFile.charaName;
                            item.author = currentFile.author;
                            item.source = currentFile.source;
                            item.license = currentFile.license;
                            item.customFlags = {
                                categories: !this.areCategoriesEqual(item.categories, this.globalCategories),
                                charaName: item.charaName !== globalChara,
                                author: item.author !== globalAuthor,
                                source: item.source !== globalSource,
                                license: item.license !== globalLic,
                            };
                        }
                        mw.notify(
                            this.uls("已同步当前选中文件信息至全部文件。", "已同步當前選中文件信息至全部文件。"),
                            { type: "info" },
                        );
                    },
                    showManual() {
                        const manualText = [
                            this.uls(
                                "1. 本工具通过 MediaWiki ForeignApi 直接将文件从主站跨域上传至萌娘共享（commons.moegirl.org.cn），支持本地拖拽、批量选择、单个/批量外链 URL 上传及大图预览。",
                                "1. 本工具通過 MediaWiki ForeignApi 直接將文件從主站跨域上傳至萌娘共享（commons.moegirl.org.cn），支持本地拖拽、批量選擇、單個/批量外鏈 URL 上傳及大圖預覽。",
                            ),
                            this.uls(
                                "2. 图片预览：点击缩略图右上角放大镜按钮或表格中的「预览」按钮即可大图查看图片（支持透明棋盘格底纹、原图尺寸显示及方向键切换）。",
                                "2. 圖片預覽：點擊縮略圖右上角放大鏡按鈕或表格中的「預覽」按鈕即可大圖查看圖片（支持透明棋盤格底紋、原圖尺寸顯示及方向鍵切換）。",
                            ),
                            this.uls(
                                "3. 批量外链上传：点击「+ 批量添加外链」可一次粘贴多条图片直链（每行一条，支持「URL | 自定义文件名」格式）。若当前账号无服务器外链抓取权限（upload_by_url），可勾选由浏览器跨域拉取后上传（需目标图床允许 CORS）。",
                                "3. 批量外鏈上傳：點擊「+ 批量添加外鏈」可一次貼上多條圖片直鏈（每行一條，支持「URL | 自定義文件名」格式）。若當前賬號無伺服器外鏈抓取權限（upload_by_url），可勾選由瀏覽器跨域拉取後上傳（需目標圖床允許 CORS）。",
                            ),
                            this.uls(
                                "4. 上传权限与覆盖文件：仅限持有上传权限（upload）的用户使用批量上传；techeditor、file-maintainer、patroller、sysop、staff、interface-admin 持有 reupload 权限，goodeditor、honoredmaintainer 持有 reupload-own 权限。支持在整体操作栏或下方表格单独勾选「覆盖上传」，覆盖文件时无需且不更新分类等页面文本。",
                                "4. 上傳權限與覆蓋文件：僅限持有上傳權限（upload）的用戶使用批次上傳；techeditor、file-maintainer、patroller、sysop、staff、interface-admin 持有 reupload 權限，goodeditor、honoredmaintainer 持有 reupload-own 權限。支持在整體操作欄或下方表格單獨勾選「覆蓋上傳」，覆蓋文件時無需且不更新分類等頁面文本。",
                            ),
                            this.uls(
                                "5. 什么是「差分上传」（默认勾选）：当萌娘共享已存在同名文件时，自动跳过已存在的文件，仅上传新文件；若需要覆盖现有文件，请取消差分上传并勾选覆盖复选框。",
                                "5. 什麼是「差分上傳」（默認勾選）：當萌娘共享已存在同名文件時，自動跳過已存在的文件，僅上傳新文件；若需要覆蓋現有文件，請取消差分上傳並勾選覆蓋複選框。",
                            ),
                        ].join("\n\n");
                        this.showAlert(manualText, this.uls("批量上传工具使用说明", "批次上傳工具使用說明"));
                    },

                    async checkCommonsFileNames(fileNames) {
                        const resultMap = new Map();
                        const stripNs = /^(?:File|文件|檔案|图像|圖像):/i;
                        const queryChunk = async (chunk) => {
                            const res = await commonsApi.post({
                                action: "query",
                                titles: chunk.map((n) => `File:${n}`).join("|"),
                                formatversion: "2",
                            });

                            const aliasMap = new Map();
                            if (Array.isArray(res?.query?.normalized)) {
                                for (const item of res.query.normalized) {
                                    aliasMap.set(item.from, item.to);
                                }
                            }

                            const pageMap = new Map();
                            for (const page of res?.query?.pages || []) {
                                const cleanTitle = String(page.title || "").replace(stripNs, "");
                                const exists = !page.missing && !page.invalid;
                                pageMap.set(cleanTitle, exists);
                                pageMap.set(cleanTitle.replace(/ /g, "_"), exists);
                            }

                            for (const rawName of chunk) {
                                const ucFirst = rawName.replace(/^./, (s) => s.toUpperCase());
                                const normTarget
                                    = aliasMap.get(`File:${rawName}`)?.replace(stripNs, "") || ucFirst;
                                const exists = Boolean(
                                    pageMap.get(rawName)
                                    || pageMap.get(ucFirst)
                                    || pageMap.get(normTarget)
                                    || pageMap.get(normTarget.replace(/_/g, " ")),
                                );
                                resultMap.set(rawName, exists);
                            }
                        };

                        if (this.canBatchQuery) {
                            const chunkSize = 99;
                            for (let i = 0; i < fileNames.length; i += chunkSize) {
                                await queryChunk(fileNames.slice(i, i + chunkSize));
                            }
                        } else {
                            // 非 sysop/staff/bot/flood 逐个单标题查询（每批 3 个并发），规避多标题限制
                            const concurrency = 3;
                            for (let i = 0; i < fileNames.length; i += concurrency) {
                                const batch = fileNames.slice(i, i + concurrency);
                                await Promise.all(batch.map((name) => queryChunk([name])));
                            }
                        }
                        return resultMap;
                    },
                    async precheckExistence() {
                        if (this.filesList.length === 0) {
                            mw.notify(this.uls("请先添加待上传的文件！", "請先添加待上傳的文件！"), { type: "warn" });
                            return;
                        }
                        this.isPrechecking = true;
                        try {
                            const fullNames = this.filesList.map((f) => this.getFinalFileName(f));
                            const existsMap = await this.checkCommonsFileNames(fullNames);
                            let existCount = 0;
                            for (const item of this.filesList) {
                                const fullName = this.getFinalFileName(item);
                                if (existsMap.get(fullName)) {
                                    existCount += 1;
                                    item.message = item.isOverwrite
                                        ? this.uls("[预检] 共享站已存在（将执行覆盖上传）", "[預檢] 共享站已存在（將執行覆蓋上傳）")
                                        : this.uls("[预检] 共享站已存在同名文件", "[預檢] 共享站已存在同名文件");
                                } else {
                                    item.message = this.uls("[预检] 文件名可用（新文件）", "[預檢] 文件名可用（新文件）");
                                }
                            }
                            mw.notify(
                                this.uls(
                                    `预检完成：共 ${this.filesList.length} 个文件，其中 ${existCount} 个在萌娘共享已存在同名文件。`,
                                    `預檢完成：共 ${this.filesList.length} 個文件，其中 ${existCount} 個在萌娘共享已存在同名文件。`,
                                ),
                                { type: existCount > 0 ? "warn" : "info" },
                            );
                        } catch (e) {
                            console.error("BatchUpload precheck error", e);
                            mw.notify(
                                this.uls("预检共享站同名状态失败，请检查网络连接。", "預檢共享站同名狀態失敗，請檢查網路連接。"),
                                { type: "error" },
                            );
                        } finally {
                            this.isPrechecking = false;
                        }
                    },

                    // 按 UTF-8 字节长度安全截断编辑摘要，防止超出 MediaWiki comment 表 500 字节上限
                    truncateCommentByBytes: (str, maxBytes = 460) => {
                        const raw = String(str || "");
                        if (typeof TextEncoder !== "undefined") {
                            const encoder = new TextEncoder();
                            if (encoder.encode(raw).length <= maxBytes) {
                                return raw;
                            }
                            let bytesUsed = 0;
                            let result = "";
                            for (const ch of raw) {
                                const chBytes = encoder.encode(ch).length;
                                if (bytesUsed + chBytes > maxBytes) {
                                    return `${result}…`;
                                }
                                result += ch;
                                bytesUsed += chBytes;
                            }
                            return result;
                        }
                        return raw.length > 150 ? `${raw.slice(0, 150)}…` : raw;
                    },
                    buildFileUploadPayloadData(item, prefix) {
                        const finalFileName = `${prefix}${item.fileName}`;

                        if (item.isOverwrite) {
                            return {
                                item,
                                body: item.body,
                                fileName: finalFileName,
                                comment: "上传新版本文件（覆盖现有版本）",
                                pageContent: undefined,
                                ignorewarnings: 1,
                            };
                        }

                        const itemCategories = Array.isArray(item.categories) ? item.categories : [];
                        const metaCategories = `${item.charaName ? `[[分类:${item.charaName}]]` : ""}${item.author ? `[[分类:作者:${item.author}]]` : ""}`;
                        const sourceLine = item.source ? `源地址：${item.source}` : "";

                        const commentParts = [];
                        if (item.license) {
                            commentParts.push(`协议：${item.license}`);
                        }
                        if (item.charaName) {
                            commentParts.push(`人物：[[分类:${item.charaName}|${item.charaName}]]`);
                        }
                        if (item.author) {
                            commentParts.push(`作者：[[分类:作者:${item.author}|${item.author}]]`);
                        }
                        if (item.source) {
                            commentParts.push(`源地址：${item.source}`);
                        }
                        if (itemCategories.length > 0) {
                            if (itemCategories.length > 3) {
                                const previewCats = itemCategories.slice(0, 3).map((c) => `[[分类:${c}]]`).join("、");
                                commentParts.push(`其他分类：${previewCats}等${itemCategories.length}个分类`);
                            } else {
                                commentParts.push(`其他分类：[[分类:${itemCategories.join("]]、[[分类:")}]]`);
                            }
                        }

                        const rawComment = commentParts.length > 0 ? commentParts.join("，") : "批量上传";
                        const comment = this.truncateCommentByBytes(rawComment, 460);
                        const pageContent = [
                            "== 文件说明 ==",
                            metaCategories + itemCategories.map((c) => `[[分类:${c}]]`).join(""),
                            sourceLine,
                            "== 授权协议 ==",
                            item.license ? `{{${item.license}}}` : "{{Copyright}}",
                        ].join("\n");

                        return {
                            item,
                            body: item.body,
                            fileName: finalFileName,
                            comment,
                            pageContent,
                            ignorewarnings: undefined,
                        };
                    },
                    formatUploadError(errCode, errObj) {
                        const rawCode = String(
                            errObj?.error?.code || errCode?.code || (typeof errCode === "string" ? errCode : "") || "",
                        );
                        const rawInfo = String(
                            errObj?.error?.info || errCode?.info || (errCode instanceof Error ? errCode.message : "") || "",
                        );
                        const combined = `${rawCode} ${rawInfo}`;

                        if (combined.includes("110")) {
                            return this.uls(
                                "上传失败：图片尺寸或文件体积过大（触发规则 110）",
                                "上傳失敗：圖片尺寸或文件體積過大（觸發規則 110）",
                            );
                        }
                        if (combined.includes("84")) {
                            return this.uls(
                                "上传失败：萌娘百科版权所有仅限管理员更改（触发规则 84）",
                                "上傳失敗：萌娘百科版權所有僅限管理員更改（觸發規則 84）",
                            );
                        }

                        if (errObj?.error?.code && errObj?.error?.info) {
                            return `[${errObj.error.code}] ${errObj.error.info}`;
                        }
                        if (errCode instanceof Error) {
                            return errCode.message || String(errCode);
                        }
                        if (typeof errObj?.xhr?.status === "number" && errObj.xhr.status > 0) {
                            return `[HTTP ${errObj.xhr.status}] ${errObj.xhr.statusText || ""}`;
                        }
                        if (typeof errCode === "object" && errCode !== null) {
                            if (errCode.code && errCode.info) {
                                return `[${errCode.code}] ${errCode.info}`;
                            }
                            return JSON.stringify(errCode);
                        }
                        return String(errCode || "未知上传错误");
                    },
                    async fetchExternalUrlAsFile(url, fileName) {
                        let resp;
                        try {
                            resp = await fetch(url, { mode: "cors" });
                        } catch (e) {
                            throw new Error(
                                this.uls(
                                    "浏览器跨域拉取外链失败（目标服务器可能未开启 CORS 允许跨域）",
                                    "瀏覽器跨域拉取外鏈失敗（目標伺服器可能未開啟 CORS 允許跨域）",
                                ),
                                { cause: e },
                            );
                        }
                        if (!resp.ok) {
                            throw new Error(
                                this.uls(
                                    `拉取外链失败（HTTP ${resp.status}）`,
                                    `拉取外鏈失敗（HTTP ${resp.status}）`,
                                ),
                            );
                        }
                        const blob = await resp.blob();
                        if (blob.size / 1024 / 1024 > 20) {
                            throw new Error(
                                this.uls("外链文件大小超过 20MB，无法上传", "外鏈文件大小超過 20MB，無法上傳"),
                            );
                        }
                        return new File([blob], fileName, { type: blob.type || "application/octet-stream" });
                    },
                    async uploadSingleToCommons({ item, body, fileName, comment, pageContent, ignorewarnings, filekey = null }) {
                        let effectiveBody = body;
                        if (typeof body === "string" && item?.useBrowserFetch) {
                            effectiveBody = await this.fetchExternalUrlAsFile(body, fileName);
                        }

                        const uploadError = (errCode, errObj) => {
                            const code = errObj?.error?.code || errCode?.code || errCode;
                            const message = this.formatUploadError(errCode, errObj);
                            if (!["ratelimited", "ratelimit"].includes(code) && errObj?.xhr?.status !== 429) {
                                return message;
                            }
                            const retryAfter = errObj?.xhr?.getResponseHeader?.("Retry-After");
                            let retryAfterMs = 0;
                            if (retryAfter) {
                                retryAfterMs = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
                            }
                            return { type: "ratelimited", message, retryAfterMs };
                        };

                        const attemptRawUpload = (uploadBody, useIgnoreWarnings, useFilekey) => {
                            if (!useFilekey && typeof uploadBody !== "string" && typeof commonsApi.upload === "function") {
                                return new Promise((resolve, reject) => {
                                    const opts = {
                                        filename: fileName,
                                        comment,
                                        tags: this.isBotOrFlood ? "BatchTool|Bot" : "BatchTool",
                                        format: "json",
                                    };
                                    if (useIgnoreWarnings) {
                                        opts.ignorewarnings = 1;
                                    }
                                    if (pageContent !== undefined) {
                                        opts.text = pageContent;
                                    }
                                    commonsApi.upload(uploadBody, opts).fail((errCode, errObj) => {
                                        const code = errObj?.error?.code || errCode?.code || errCode;
                                        if (code === "moderation-image-queued") {
                                            resolve({ queued: true });
                                            return;
                                        }
                                        reject(uploadError(errCode, errObj));
                                    }).done(
                                        (res) => {
                                            if (res?.error) {
                                                if (res.error.code === "moderation-image-queued") {
                                                    resolve({ queued: true, ...res });
                                                    return;
                                                }
                                                reject(uploadError(res.error, res));
                                            } else {
                                                resolve(res);
                                            }
                                        },
                                    );
                                });
                            }

                            return new Promise((resolve, reject) => {
                                const params = {
                                    action: "upload",
                                    filename: fileName,
                                    comment,
                                    tags: this.isBotOrFlood ? "BatchTool|Bot" : "BatchTool",
                                    format: "json",
                                };
                                if (useIgnoreWarnings) {
                                    params.ignorewarnings = 1;
                                }
                                if (pageContent !== undefined) {
                                    params.text = pageContent;
                                }
                                if (useFilekey) {
                                    params.filekey = useFilekey;
                                } else if (typeof uploadBody === "string") {
                                    params.url = uploadBody;
                                } else {
                                    params.file = uploadBody;
                                }
                                commonsApi.postWithToken("csrf", params).fail((errCode, errObj) => {
                                    const code = errObj?.error?.code || errCode;
                                    if (code === "moderation-image-queued") {
                                        resolve({ queued: true });
                                        return;
                                    }
                                    reject(uploadError(errCode, errObj));
                                }).done(
                                    (res) => {
                                        if (res?.error) {
                                            if (res.error.code === "moderation-image-queued") {
                                                resolve({ queued: true, ...res });
                                                return;
                                            }
                                            reject(uploadError(res.error, res));
                                        } else {
                                            resolve(res);
                                        }
                                    },
                                );
                            });
                        };

                        const doRawUpload = async (...args) => {
                            const maxRetries = 5;
                            for (let attempt = 0; ; attempt++) {
                                await waitForUploadSlot();
                                try {
                                    return await attemptRawUpload(...args);
                                } catch (error) {
                                    if (error?.type !== "ratelimited") {
                                        throw error;
                                    }
                                    // 只重试服务端明确拒绝的限流请求；不自动重传结果不明的网络失败。
                                    const serverDelay = Number.isFinite(error.retryAfterMs) ? error.retryAfterMs : 0;
                                    const delay = Math.max(5000 * 2 ** Math.min(attempt, maxRetries - 1), serverDelay);
                                    nextUploadAt = Math.max(nextUploadAt, Date.now() + delay);
                                    if (attempt === maxRetries) {
                                        throw this.uls(
                                            `上传限流，已达自动重试上限：${error.message}`,
                                            `上傳頻率受限，已達自動重試上限：${error.message}`,
                                        );
                                    }
                                    if (item) {
                                        item.message = this.uls(
                                            `上传限流，等待后自动重试（${attempt + 1}/${maxRetries}）…`,
                                            `上傳頻率受限，等待後自動重試（${attempt + 1}/${maxRetries}）…`,
                                        );
                                    }
                                }
                            }
                        };

                        let res;
                        try {
                            res = await doRawUpload(effectiveBody, Boolean(ignorewarnings), filekey);
                        } catch (errStr) {
                            const errMsg = String(errStr || "");
                            const isCopyUploadDisabled
                                = typeof effectiveBody === "string"
                                    && /copyuploaddisabled|upload_by_url|permissiondenied|mustbeloggedin|badaccess/i.test(errMsg);
                            if (isCopyUploadDisabled) {
                                // 若服务器未开放外链直传权限，自动降级尝试浏览器 CORS 拉取转传
                                effectiveBody = await this.fetchExternalUrlAsFile(effectiveBody, fileName);
                                res = await doRawUpload(effectiveBody, Boolean(ignorewarnings), null);
                            } else {
                                throw errStr;
                            }
                        }

                        if (res?.upload?.result === "Warning" && !ignorewarnings) {
                            const warnings = res.upload.warnings || {};
                            if (warnings.exists !== undefined || warnings["exists-normalized"] !== undefined) {
                                throw {
                                    type: "exists",
                                    message: this.uls("共享站已存在同名文件", "共享站已存在同名文件"),
                                };
                            }
                            if (warnings.duplicate !== undefined) {
                                const dupList = Array.isArray(warnings.duplicate)
                                    ? warnings.duplicate
                                    : [warnings.duplicate].filter(Boolean);
                                throw {
                                    type: "duplicate",
                                    message: this.uls(
                                        `存在重复文件：${dupList.join("、")}`,
                                        `存在重複文件：${dupList.join("、")}`,
                                    ),
                                };
                            }
                            // 其他警告（如 was-deleted 等）：携带 ignorewarnings: 1 重传一次（优先复用 filekey）
                            const retryKey = res.upload.filekey || null;
                            const retryRes = await doRawUpload(effectiveBody, true, retryKey);
                            if (retryRes?.upload?.result === "Warning") {
                                throw new Error(
                                    this.uls(
                                        `上传警告：${JSON.stringify(retryRes.upload.warnings || {})}`,
                                        `上傳警告：${JSON.stringify(retryRes.upload.warnings || {})}`,
                                    ),
                                );
                            }
                            return retryRes;
                        }
                        return res;
                    },

                    async runBatchUpload(onlyFailed = false) {
                        if (this.isUploading) {
                            return;
                        }
                        const targetItems = onlyFailed
                            ? this.filesList.filter((f) => f.status === "failed")
                            : [...this.filesList];

                        if (targetItems.length === 0) {
                            mw.notify(this.uls("没有需要上传的文件！", "沒有需要上傳的文件！"), { type: "warn" });
                            return;
                        }

                        const prefix = String(this.globalPrefix || "").trim();
                        const diffMode = Boolean(this.diffMode);

                        if (targetItems.some((item) => !String(item.fileName || "").trim())) {
                            await this.showAlert(
                                this.uls("存在文件名为空的文件，请补充完整！", "存在文件名為空的文件，請補充完整！"),
                                this.toolName,
                            );
                            return;
                        }

                        const seenNames = new Set();
                        const duplicateNames = new Set();
                        for (const item of targetItems) {
                            const fullName = `${prefix}${item.fileName.trim()}`;
                            if (seenNames.has(fullName)) {
                                duplicateNames.add(fullName);
                            }
                            seenNames.add(fullName);
                        }
                        if (duplicateNames.size > 0) {
                            await this.showAlert(
                                [
                                    this.uls("以下文件名在待上传列表中发生了重复，请设置不同的文件名称：", "以下文件名在待上傳列表中發生了重複，請設置不同的文件名稱："),
                                    ...[...duplicateNames].map((n) => `- ${n}`),
                                ].join("\n"),
                                this.toolName,
                            );
                            return;
                        }

                        const noInfoFiles = [];
                        for (const item of targetItems) {
                            if (item.isOverwrite) {
                                continue;
                            }
                            const itemCats = Array.isArray(item.categories) ? item.categories : [];
                            if (itemCats.length === 0 && `${item.author}${item.charaName}${item.source}`.trim() === "") {
                                noInfoFiles.push(`${prefix}${item.fileName}`);
                            }
                        }
                        if (noInfoFiles.length > 0) {
                            await this.showAlert(
                                [
                                    this.uls("以下非覆盖文件未填写任何分类，也未设置角色名、作者或源地址，请至少补充其中一项信息（或勾选覆盖文件）：", "以下非覆蓋文件未填寫任何分類，也未設置角色名、作者或源地址，請至少補充其中一項信息（或勾選覆蓋文件）："),
                                    ...noInfoFiles.map((n) => `- ${n}`),
                                ].join("\n"),
                                this.toolName,
                            );
                            return;
                        }

                        const gotoCommonsFiles = targetItems.filter((item) => !item.isOverwrite && item.license === "none:gotoCommons");
                        if (gotoCommonsFiles.length > 0) {
                            await this.showAlert(
                                [
                                    this.uls("以下文件的授权协议（原作者授权萌百使用）不允许使用批量上传工具，请移除或更改协议，或前往共享站普通上传页面手动填写授权证明：", "以下文件的授權協議（原作者授權萌百使用）不允許使用批次上傳工具，請移除或更改協議，或前往共享站普通上傳頁面手動填寫授權證明："),
                                    ...gotoCommonsFiles.map((item) => `- ${prefix}${item.fileName}`),
                                ].join("\n"),
                                this.toolName,
                            );
                            return;
                        }

                        const overwriteFiles = targetItems.filter((item) => item.isOverwrite);
                        if (overwriteFiles.length > 0 && !this.hasReuploadCapability) {
                            const proceedAnyway = await this.showConfirm(
                                this.uls(
                                    `您本次勾选了覆盖上传 ${overwriteFiles.length} 个文件，但当前账户群组可能未持有 reupload 权限（techeditor/file-maintainer/patroller/sysop/staff 等）或 reupload-own 权限（仅可覆盖自身文件）。\n\n是否仍尝试提交？`,
                                    `您本次勾選了覆蓋上傳 ${overwriteFiles.length} 個文件，但當前賬戶群組可能未持有 reupload 權限（techeditor/file-maintainer/patroller/sysop/staff 等）或 reupload-own 權限（僅可覆蓋自身文件）。\n\n是否仍嘗試提交？`,
                                ),
                                this.toolName,
                            );
                            if (!proceedAnyway) {
                                return;
                            }
                        }

                        const confirmed = await this.showConfirm(
                            this.uls(
                                `确定要开始向萌娘共享（commons.moegirl.org.cn）上传吗？\n本次共涉及 ${targetItems.length} 个文件（含 ${overwriteFiles.length} 个覆盖上传，${diffMode ? "已开启差分过滤" : "未开启差分过滤"}）。`,
                                `確定要開始向萌娘共享（commons.moegirl.org.cn）上傳嗎？\n本次共涉及 ${targetItems.length} 個文件（含 ${overwriteFiles.length} 個覆蓋上傳，${diffMode ? "已開啟差分過濾" : "未開啟差分過濾"}）。`,
                            ),
                            this.toolName,
                        );
                        if (!confirmed) {
                            return;
                        }

                        this.isUploading = true;
                        this.lastReportText = "";

                        const postData = targetItems.map((item) => this.buildFileUploadPayloadData(item, prefix));

                        this.completedCount = 0;
                        this.totalUploadCount = targetItems.length;
                        this.kpiTotal = targetItems.length;
                        this.kpiSuccess = 0;
                        this.kpiSkipped = 0;
                        this.kpiFailed = 0;
                        this.showProgress = true;

                        $legacyTotal.text(targetItems.length);
                        $legacyCurrent.text(0);

                        try {
                            const overwriteData = postData.filter((d) => d.item.isOverwrite);
                            if (overwriteData.length > 0) {
                                this.progressLabel = this.uls(
                                    "正在检查待覆盖文件是否已存在于萌娘共享…",
                                    "正在檢查待覆蓋文件是否已存在于萌娘共享…",
                                );
                                const checkedMap = await this.checkCommonsFileNames(overwriteData.map((d) => d.fileName));
                                const notExistedOverwrite = overwriteData.filter((d) => !checkedMap.get(d.fileName));
                                if (notExistedOverwrite.length > 0) {
                                    await this.showAlert(
                                        [
                                            this.uls("以下文件勾选了「覆盖上传」，但在萌娘共享上并不存在现有文件，禁止覆盖！请取消其覆盖勾选或检查文件名：", "以下文件勾選了「覆蓋上傳」，但在萌娘共享上並不存在現有文件，禁止覆蓋！請取消其覆蓋勾選或檢查文件名："),
                                            ...notExistedOverwrite.map((d) => `- ${d.fileName}`),
                                        ].join("\n"),
                                        this.toolName,
                                    );
                                    return;
                                }
                            }

                            this.showKpi = true;

                            // 当单批文件含大量分类时，降低并发度以避免数据库分类链接更新锁竞争及超时
                            const maxCatCount = postData.reduce(
                                (max, d) => Math.max(max, Array.isArray(d.item.categories) ? d.item.categories.length : 0),
                                0,
                            );
                            const batchConcurrency = maxCatCount >= 8 ? 1 : maxCatCount >= 4 ? 2 : 3;

                            if (postData.length > batchConcurrency) {
                                mw.notify(
                                    this.uls(
                                        `待上传文件共 ${postData.length} 个，将按每批 ${batchConcurrency} 个分段上传，请耐心等待…`,
                                        `待上傳文件共 ${postData.length} 個，將按每批 ${batchConcurrency} 個分段上傳，請耐心等待…`,
                                    ),
                                    { type: "info" },
                                );
                            }

                            const segments = [];
                            for (let i = 0; i < postData.length; i += batchConcurrency) {
                                segments.push(postData.slice(i, i + batchConcurrency));
                            }

                            for (let segIdx = 0; segIdx < segments.length; segIdx++) {
                                const segment = segments[segIdx];
                                this.progressLabel = this.uls(
                                    `正在上传第 ${segIdx + 1} / ${segments.length} 分段（已完成 ${this.completedCount} / ${targetItems.length}）…`,
                                    `正在上傳第 ${segIdx + 1} / ${segments.length} 分段（已完成 ${this.completedCount} / ${targetItems.length}）…`,
                                );

                                for (const d of segment) {
                                    d.item.status = "running";
                                    d.item.message = d.item.isOverwrite
                                        ? this.uls("正在覆盖上传…", "正在覆蓋上傳…")
                                        : this.uls("正在上传…", "正在上傳…");
                                }

                                await Promise.all(
                                    segment.map(async (d) => {
                                        const { item } = d;
                                        item.isExistsError = false;
                                        try {
                                            const res = await this.uploadSingleToCommons(d);
                                            this.completedCount += 1;
                                            this.kpiSuccess += 1;
                                            item.status = "success";
                                            item.message = res?.queued
                                                ? this.uls("（已提交审核队列）", "（已提交審核隊列）")
                                                : d.item.isOverwrite
                                                    ? this.uls("（新版本已覆盖上传）", "（新版本已覆蓋上傳）")
                                                    : this.uls("（已上传至萌娘共享）", "（已上傳至萌娘共享）");
                                            mw.notify(`【${d.fileName}】上传成功`, { type: "info" });
                                        } catch (err) {
                                            this.completedCount += 1;
                                            if (diffMode && !d.item.isOverwrite && err?.type === "exists") {
                                                this.kpiSkipped += 1;
                                                d.item.status = "skipped";
                                                d.item.isExistsError = true;
                                                d.item.message = this.uls("共享站已存在同名文件（已差分跳过）", "共享站已存在同名文件（已差分跳過）");
                                                mw.notify(`【${d.fileName}】已差分跳过`, { type: "warn" });
                                                return;
                                            }
                                            this.kpiFailed += 1;
                                            d.item.status = "failed";
                                            d.item.isExistsError = err?.type === "exists";
                                            const errMsg = err?.message ? String(err.message) : String(err);
                                            d.item.message = errMsg;
                                            mw.notify(`【${d.fileName}】上传失败：${errMsg}`, { type: "error" });
                                        } finally {
                                            $legacyCurrent.text(this.completedCount);
                                        }
                                    }),
                                );
                            }

                            const reportLines = [
                                this.uls(
                                    `全部上传结果：共计 ${targetItems.length} 个文件，其中 ${this.kpiSuccess} 个成功，${this.kpiSkipped} 个差分跳过，${this.kpiFailed} 个失败`,
                                    `全部上傳結果：共計 ${targetItems.length} 個文件，其中 ${this.kpiSuccess} 個成功，${this.kpiSkipped} 個差分跳過，${this.kpiFailed} 個失敗`,
                                ),
                                ...targetItems.map(
                                    (item, idx) =>
                                        `${idx + 1}. 【${prefix}${item.fileName}】${
                                            item.status === "success"
                                                ? item.isOverwrite
                                                    ? "覆盖上传成功"
                                                    : "成功"
                                                : item.status === "skipped"
                                                    ? "差分跳过"
                                                    : `失败：${item.message}`
                                        }`,
                                ),
                            ];

                            this.lastReportText = reportLines.join("\n");
                            await this.showAlert(this.lastReportText, this.uls("批量上传完成报告", "批次上傳完成報告"));
                        } catch (e) {
                            console.error("BatchUpload workflow error", e);
                            mw.notify(
                                this.uls("上传流程出现网络或接口异常，请重试！", "上傳流程出現網路或接口異常，請重試！"),
                                { type: "error" },
                            );
                        } finally {
                            this.isUploading = false;
                            this.showProgress = false;
                            $legacyLoading.removeAttr("class").addClass("bu-legacy-hidden").hide();
                            $legacyProgress.hide();
                        }
                    },
                    async copyReport() {
                        if (!this.lastReportText) {
                            return;
                        }
                        try {
                            await navigator.clipboard.writeText(this.lastReportText);
                            mw.notify(this.uls("上传结果报告已复制到剪贴板。", "上傳結果報告已複製到剪貼簿。"), {
                                type: "info",
                            });
                        } catch {
                            const $temp = $("<textarea>").val(this.lastReportText).appendTo(document.body).select();
                            document.execCommand("copy");
                            $temp.remove();
                            mw.notify(this.uls("上传结果报告已复制到剪贴板。", "上傳結果報告已複製到剪貼簿。"), {
                                type: "info",
                            });
                        }
                    },
                },
                template: `
<div class="bu-app" id="buAppRoot">
    <input
        ref="fileInput"
        type="file"
        multiple
        :accept="acceptStr"
        style="display:none;"
        @change="onFileInputChange"
    >

    <nav class="bu-nav">
        <div class="bu-nav-links">
            <span class="bu-nav-label">{{ uls("快捷导航：", "快捷導航：") }}</span>
            <a
                v-for="link in navigationLinks"
                :key="link.href"
                class="bu-nav-link"
                target="_blank"
                :href="link.href"
                :title="link.title"
            >{{ link.text }}</a>
        </div>
        <div class="bu-role-badges">
            <cdx-info-chip
                v-for="(badge, idx) in roleBadges"
                :key="idx"
                :status="badge.status"
            >{{ badge.text }}</cdx-info-chip>
        </div>
    </nav>

    <section class="bu-card">
        <div class="bu-card-header">
            <h3 class="bu-card-title">
                <span>{{ uls("文件选择与全局预设信息", "文件選擇與全域預設信息") }}</span>
                <cdx-info-chip status="notice">{{ filesList.length }} / 99</cdx-info-chip>
            </h3>
            <div class="bu-btn-group">
                <cdx-button size="small" :disabled="isUploading" @click="triggerFilePicker">
                    {{ uls("+ 选择本地文件", "+ 選擇本地文件") }}
                </cdx-button>
                <cdx-button size="small" action="progressive" :disabled="isUploading" @click="openBatchUrlModal">
                    {{ uls("+ 批量添加源地址文件", "+ 批量添加源地址文件") }}
                </cdx-button>
                <cdx-button size="small" @click="showManual">
                    {{ uls("使用说明", "使用說明") }}
                </cdx-button>
            </div>
        </div>

        <div
            class="bu-dropzone"
            :class="{ 'is-dragover': isDragOver }"
            @dragenter.prevent.stop="!isUploading && (isDragOver = true)"
            @dragover.prevent.stop="!isUploading && (isDragOver = true)"
            @dragleave.prevent.stop="isDragOver = false"
            @drop.prevent.stop="onDropFiles"
        >
            <div v-if="filesList.length === 0" class="bu-dropzone-empty" @click="triggerFilePicker">
                <div style="font-size:32px;line-height:1;">📁</div>
                <div style="font-size:15px;font-weight:700;color:var(--bu-text);">
                    {{ uls("点此选择文件，或将文件拖放至此区域", "點此選擇文件，或將文件拖放至此區域") }}
                </div>
                <div style="font-size:12px;">
                    {{ uls("支持批量选择与拖拽，单次最多 99 个文件（单个文件不超过 20MB），单击卡片选中、双击卡片复制「前缀+文件名」", "支持批量選擇與拖拽，單次最多 99 個文件（單個文件不超過 20MB），單擊卡片選中、雙擊卡片複製「前綴+文件名」") }}
                </div>
            </div>

            <div v-else class="bu-gallery-grid">
                <div
                    v-for="item in filesList"
                    :key="item.id"
                    class="bu-thumb-card"
                    :class="{ 'is-selected': item.id === focusedFileId }"
                    :title="uls('单击选中该文件，双击复制「前缀+文件名」', '單擊選中該文件，雙擊複製「前綴+文件名」')"
                    @click="onCardClick(item)"
                >
                    <span
                        v-if="item.isOverwrite"
                        class="bu-chip bu-chip--warning"
                        style="position:absolute;top:5px;left:5px;z-index:2;"
                    >{{ uls("覆盖", "覆蓋") }}</span>

                    <img
                        v-if="isPreviewableImage(item.body, item.fileName)"
                        :src="item.objectUrl"
                        :alt="getFinalFileName(item)"
                    >
                    <div v-else class="bu-thumb-nopreview">
                        <div style="font-weight:600;margin-bottom:4px;">{{ uls("不支持预览的文件", "不支持預覽的文件") }}</div>
                        <div style="font-size:11px;word-break:break-all;">
                            {{ typeof item.body === "string" ? "URL 文件" : item.body.type || "二进制文件" }}
                        </div>
                    </div>

                    <button
                        v-if="isPreviewableImage(item.body, item.fileName)"
                        type="button"
                        class="bu-thumb-preview-btn"
                        :title="uls('查看大图预览', '查看大圖預覽')"
                        @click.stop="openPreview(item)"
                    >🔍</button>
                    <button
                        type="button"
                        class="bu-thumb-remove"
                        :disabled="isUploading"
                        :title="uls('移除此文件', '移除此文件')"
                        @click.stop="removeFileById(item.id)"
                    >✕</button>
                    <div class="bu-thumb-caption">{{ getFinalFileName(item) }}</div>
                </div>

                <div
                    v-if="filesList.length < 99"
                    class="bu-thumb-card bu-thumb-add"
                    :title="uls('继续添加文件', '繼續添加文件')"
                    @click="triggerFilePicker"
                >
                    <span style="font-size:24px;line-height:1;">＋</span>
                    <span>{{ uls("添加文件", "添加文件") }}</span>
                </div>
            </div>
        </div>

        <div class="bu-form-grid">
            <div class="bu-field-wrap">
                <cdx-field>
                    <template #label>{{ uls("统一添加前缀", "統一添加前綴") }}</template>
                    <template #description>{{ uls("自动拼接在所有文件名前", "自動拼接在所有文件名前") }}</template>
                    <cdx-text-input
                        v-model="globalPrefix"
                        :disabled="isUploading"
                        :placeholder="uls('例如：角色名_ 或 作品名_', '例如：角色名_ 或 作品名_')"
                    />
                </cdx-field>
            </div>

            <div class="bu-field-wrap" :class="{ 'is-disabled-by-overwrite': globalOverwrite }">
                <cdx-field>
                    <template #label>{{ uls("预设授权协议", "預設授權協議") }}</template>
                    <template #description>{{ uls("默认：原作者保留权利", "默認：原作者保留權利") }}</template>
                    <cdx-select
                        class="bu-license-select"
                        :selected="globalLicense"
                        :menu-items="licenseMenuItems"
                        :disabled="isUploading || globalOverwrite"
                        @update:selected="onGlobalLicenseChange"
                    />
                </cdx-field>
            </div>

            <div class="bu-field-wrap bu-chara-box" :class="{ 'is-disabled-by-overwrite': globalOverwrite }">
                <cdx-field>
                    <template #label>{{ uls("预设角色名", "預設角色名") }}</template>
                    <template #description>{{ uls("生成 [[分类:角色名]]", "生成 [[分类:角色名]]") }}</template>
                    <cdx-text-input
                        v-model="globalChara"
                        :disabled="isUploading || globalOverwrite"
                        :placeholder="uls('可留空，或在下方表格逐个修改…', '可留空，或在下方表格逐個修改…')"
                        @input="onGlobalCharaInput"
                        @keydown="onCharaKeydown"
                    />
                </cdx-field>
                <div v-if="charaHints.length > 0" class="bu-cat-hints">
                    <div
                        v-for="(name, idx) in charaHints"
                        :key="name"
                        class="bu-cat-hint-item"
                        :class="{ 'is-active': idx === charaFocusIdx }"
                        @click="selectCharaHint(name)"
                    >{{ name }}</div>
                </div>
            </div>

            <div class="bu-field-wrap bu-author-box" :class="{ 'is-disabled-by-overwrite': globalOverwrite }">
                <cdx-field>
                    <template #label>{{ uls("预设作者", "預設作者") }}</template>
                    <template #description>{{ uls("生成 [[分类:作者:XXX]]", "生成 [[分类:作者:XXX]]") }}</template>
                    <cdx-text-input
                        v-model="globalAuthor"
                        :disabled="isUploading || globalOverwrite"
                        :placeholder="uls('可留空，或在下方表格逐个修改…', '可留空，或在下方表格逐個修改…')"
                        @input="onGlobalAuthorInput"
                        @keydown="onAuthorKeydown"
                    />
                </cdx-field>
                <div v-if="authorHints.length > 0" class="bu-cat-hints">
                    <div
                        v-for="(name, idx) in authorHints"
                        :key="name"
                        class="bu-cat-hint-item"
                        :class="{ 'is-active': idx === authorFocusIdx }"
                        @click="selectAuthorHint(name)"
                    >{{ name }}</div>
                </div>
            </div>

            <div class="bu-field-wrap bu-field-span-2" :class="{ 'is-disabled-by-overwrite': globalOverwrite }">
                <cdx-field>
                    <template #label>{{ uls("预设源地址", "預設源地址") }}</template>
                    <template #description>{{ uls("作品原链接或出处说明", "作品原連結或出處說明") }}</template>
                    <cdx-text-input
                        v-model="globalSource"
                        :disabled="isUploading || globalOverwrite"
                        :placeholder="uls('例如：https://www.pixiv.net/artworks/...', '例如：https://www.pixiv.net/artworks/...')"
                        @input="syncNonCustomRowsWithGlobal"
                    />
                </cdx-field>
            </div>

            <div class="bu-field-wrap bu-field-full bu-cat-box" :class="{ 'is-disabled-by-overwrite': globalOverwrite }">
                <cdx-field>
                    <template #label>{{ uls("预设其他分类", "預設其他分類") }}</template>
                    <template #description>{{ uls("点击标签删除，回车或点添加按钮确认", "點擊標籤刪除，回車或點添加按鈕確認") }}</template>
                    <div class="bu-cat-input-row">
                        <cdx-text-input
                            v-model="categoryInput"
                            :disabled="isUploading || globalOverwrite"
                            :placeholder="uls('输入分类名称后按回车或点击添加（勿带 Category: 前缀）…', '輸入分類名稱後按回車或點擊添加（勿帶 Category: 前綴）…')"
                            @input="onCategoryInput"
                            @keydown="onCategoryKeydown"
                        />
                        <cdx-button
                            action="progressive"
                            weight="primary"
                            :disabled="isUploading || globalOverwrite"
                            @click="categoryFocusIdx >= 0 && categoryHints[categoryFocusIdx] ? addGlobalCategory(categoryHints[categoryFocusIdx]) : addGlobalCategory(categoryInput)"
                        >{{ uls("添加", "添加") }}</cdx-button>
                        <div v-if="categoryHints.length > 0" class="bu-cat-hints">
                            <div
                                v-for="(cat, idx) in categoryHints"
                                :key="cat"
                                class="bu-cat-hint-item"
                                :class="{ 'is-active': idx === categoryFocusIdx }"
                                @click="addGlobalCategory(cat)"
                            >{{ cat }}</div>
                        </div>
                    </div>
                </cdx-field>
                <div class="bu-cat-chips">
                    <span v-if="globalCategories.length === 0" style="font-size:12px;color:var(--bu-text-subtle);">
                        {{ uls("暂无预设分类，输入上方文本框并回车添加", "暫無預設分類，輸入上方文本框並回車添加") }}
                    </span>
                    <span
                        v-for="(cat, idx) in globalCategories"
                        :key="cat"
                        class="bu-cat-chip"
                        :title="uls('点击删除该预设分类', '點擊刪除該預設分類')"
                        @click="removeGlobalCategory(idx)"
                    >{{ cat }} ✕</span>
                </div>
            </div>
        </div>

        <div class="bu-actions-bar">
            <div class="bu-btn-group">
                <cdx-button
                    action="progressive"
                    weight="primary"
                    :disabled="isUploading"
                    @click="runBatchUpload(false)"
                >{{ uls("开始上传至萌娘共享", "開始上傳至萌娘共享") }}</cdx-button>

                <div class="bu-checkbox-box" :title="uls('在发生文件名已存在的情况时，自动滤掉已存在的文件。', '在發生文件名已存在的情況時，自動濾掉已存在的文件。')">
                    <cdx-checkbox v-model="diffMode" :disabled="isUploading">
                        {{ uls("差分上传", "差分上傳") }}
                    </cdx-checkbox>
                </div>

                <div class="bu-checkbox-box" :class="{ 'is-warn': globalOverwrite }" :title="uls('整体覆盖模式：直接覆盖共享站同名文件，无需填写分类等信息。', '整體覆蓋模式：直接覆蓋共享站同名文件，無需填寫分類等信息。')">
                    <cdx-checkbox
                        :model-value="globalOverwrite"
                        :disabled="isUploading"
                        @update:model-value="onGlobalOverwriteChange"
                    >{{ uls("覆盖上传", "覆蓋上傳") }}</cdx-checkbox>
                </div>

                <cdx-button
                    v-if="hasFailedFiles && !isUploading"
                    @click="runBatchUpload(true)"
                >{{ uls("重试失败文件", "重試失敗文件") }}</cdx-button>
            </div>

            <div class="bu-btn-group">
                <cdx-button
                    size="small"
                    action="progressive"
                    :disabled="isUploading"
                    @click="applyGlobalToAll"
                >{{ uls("一键覆盖所有文件信息", "一鍵覆蓋所有文件信息") }}</cdx-button>
                <cdx-button
                    size="small"
                    :disabled="isUploading"
                    @click="syncFocusedToAll"
                >{{ uls("同步当前选中文件信息至全部", "同步當前選中文件信息至全部") }}</cdx-button>
            </div>
        </div>
    </section>

    <div v-if="showProgress" class="bu-progress-box">
        <div class="bu-progress-top">
            <span>{{ progressLabel }}</span>
            <span>{{ completedCount }} / {{ totalUploadCount }} ({{ progressPercent }}%)</span>
        </div>
        <div class="bu-fallback-progress">
            <div class="bu-fallback-progress-bar" :style="{ width: progressPercent + '%' }"></div>
        </div>
    </div>

    <section class="bu-card">
        <div class="bu-card-header">
            <h3 class="bu-card-title">
                <span>{{ uls("待上传文件明细与独立信息配置", "待上傳文件明細與獨立信息配置") }}</span>
                <cdx-info-chip status="notice">{{ filesList.length }}</cdx-info-chip>
            </h3>
            <div class="bu-btn-group">
                <cdx-button
                    v-if="showPrecheckBtn"
                    size="small"
                    :disabled="isUploading || isPrechecking"
                    @click="precheckExistence"
                >{{ isPrechecking ? uls("正在检查共享站…", "正在檢查共享站…") : uls("预检共享站同名状态", "預檢共享站同名狀態") }}</cdx-button>
                <cdx-button
                    v-if="lastReportText"
                    size="small"
                    @click="copyReport"
                >{{ uls("复制上传结果报告", "複製上傳結果報告") }}</cdx-button>
                <cdx-button
                    size="small"
                    action="destructive"
                    :disabled="isUploading || filesList.length === 0"
                    @click="clearAllFiles"
                >{{ uls("清空列表", "清空列表") }}</cdx-button>
            </div>
        </div>

        <div v-if="showKpi" class="bu-kpi-grid">
            <div class="bu-kpi">
                <div class="bu-kpi-label">{{ uls("总文件数", "總文件數") }}</div>
                <div class="bu-kpi-val">{{ kpiTotal }}</div>
            </div>
            <div class="bu-kpi">
                <div class="bu-kpi-label">{{ uls("上传成功", "上傳成功") }}</div>
                <div class="bu-kpi-val" style="color:var(--bu-success);">{{ kpiSuccess }}</div>
            </div>
            <div class="bu-kpi">
                <div class="bu-kpi-label">{{ uls("差分跳过", "差分跳過") }}</div>
                <div class="bu-kpi-val" style="color:var(--bu-warn);">{{ kpiSkipped }}</div>
            </div>
            <div class="bu-kpi">
                <div class="bu-kpi-label">{{ uls("上传失败", "上傳失敗") }}</div>
                <div class="bu-kpi-val" style="color:var(--bu-danger);">{{ kpiFailed }}</div>
            </div>
        </div>

        <div v-if="filesList.length === 0" class="bu-empty-state">
            {{ uls("请先在上方选择或拖入文件，此处将生成每个文件的独立配置行（可单独勾选覆盖文件、修改文件名、分类等信息）。", "請先在上方選擇或拖入文件，此處將生成每個文件的獨立配置行（可單獨勾選覆蓋文件、修改文件名、分類等信息）。") }}
        </div>

        <div v-else class="bu-table-wrap">
            <table class="bu-table">
                <thead>
                    <tr>
                        <th style="width:38px;text-align:center;">#</th>
                        <th style="width:72px;text-align:center;">{{ uls("覆盖", "覆蓋") }}</th>
                        <th>{{ uls("文件名（不含前缀）", "文件名（不含前綴）") }}</th>
                        <th>{{ uls("其他分类", "其他分類") }}</th>
                        <th>{{ uls("角色名", "角色名") }}</th>
                        <th>{{ uls("作者", "作者") }}</th>
                        <th>{{ uls("源地址", "源地址") }}</th>
                        <th>{{ uls("授权协议", "授權協議") }}</th>
                        <th>{{ uls("状态 / 返回值", "狀態 / 返回值") }}</th>
                        <th style="width:52px;text-align:center;">{{ uls("操作", "操作") }}</th>
                    </tr>
                </thead>
                <tbody>
                    <tr
                        v-for="(item, idx) in filesList"
                        :key="item.id"
                        :class="{ 'is-focused-row': item.id === focusedFileId, 'is-overwrite-row': item.isOverwrite }"
                        @click="focusedFileId = item.id"
                    >
                        <td class="bu-cell-fixed" style="width:38px;text-align:center;color:var(--bu-text-subtle);">{{ idx + 1 }}</td>
                        <td class="bu-cell-fixed" style="width:72px;text-align:center;">
                            <label style="cursor:pointer;display:inline-flex;align-items:center;gap:4px;font-size:12px;">
                                <input type="checkbox" v-model="item.isOverwrite" :disabled="isUploading">
                                <span :style="item.isOverwrite ? 'color:var(--bu-warn);font-weight:700;' : ''">{{ uls("覆盖", "覆蓋") }}</span>
                            </label>
                        </td>
                        <td class="bu-cell-fixed" style="min-width:210px;">
                            <div class="bu-filename-row">
                                <input
                                    type="text"
                                    class="bu-table-input"
                                    v-model="item.fileName"
                                    :disabled="isUploading"
                                    :placeholder="uls('文件名（含扩展名）…', '文件名（含擴展名）…')"
                                >
                                <cdx-button
                                    v-if="isPreviewableImage(item.body, item.fileName)"
                                    size="small"
                                    :title="uls('预览图片', '預覽圖片')"
                                    @click.stop="openPreview(item)"
                                >🔍</cdx-button>
                            </div>
                            <div v-if="globalPrefix.trim()" style="margin-top:3px;font-size:11px;color:var(--bu-text-subtle);word-break:break-all;">
                                {{ uls("实际名称：", "實際名稱：") }}{{ getFinalFileName(item) }}
                            </div>
                        </td>
                        <td style="min-width:210px;">
                            <div class="bu-row-cat-box" :class="{ 'is-custom': item.customFlags.categories }">
                                <div class="bu-row-cat-input-row">
                                    <input
                                        type="text"
                                        class="bu-table-input"
                                        v-model="item.catInput"
                                        :disabled="isUploading || item.isOverwrite"
                                        :placeholder="uls('输入分类后回车添加…', '輸入分類後回車添加…')"
                                        @keydown.enter.prevent="addRowCategory(item)"
                                    >
                                    <button
                                        type="button"
                                        class="bu-row-cat-add"
                                        :disabled="isUploading || item.isOverwrite"
                                        :title="uls('添加分类', '添加分類')"
                                        @click.stop="addRowCategory(item)"
                                    >+</button>
                                </div>
                                <div class="bu-row-cat-chips">
                                    <span v-if="!item.categories || item.categories.length === 0" style="font-size:11px;color:var(--bu-text-subtle);">
                                        {{ uls("无分类", "無分類") }}
                                    </span>
                                    <span
                                        v-for="(cat, cIdx) in item.categories"
                                        :key="cat"
                                        class="bu-cat-chip"
                                        :class="{ 'is-disabled': isUploading || item.isOverwrite }"
                                        :title="uls('点击删除该分类', '點擊刪除該分類')"
                                        @click.stop="removeRowCategory(item, cIdx)"
                                    >{{ cat }} ✕</span>
                                </div>
                            </div>
                        </td>
                        <td style="min-width:115px;">
                            <input
                                type="text"
                                class="bu-table-input"
                                :class="{ 'is-custom': item.customFlags.charaName }"
                                v-model="item.charaName"
                                :disabled="isUploading || item.isOverwrite"
                                :placeholder="uls('角色名…', '角色名…')"
                                @change="onRowFieldChange(item, 'charaName')"
                            >
                        </td>
                        <td style="min-width:115px;">
                            <input
                                type="text"
                                class="bu-table-input"
                                :class="{ 'is-custom': item.customFlags.author }"
                                v-model="item.author"
                                :disabled="isUploading || item.isOverwrite"
                                :placeholder="uls('作者…', '作者…')"
                                @change="onRowFieldChange(item, 'author')"
                            >
                        </td>
                        <td style="min-width:145px;">
                            <input
                                type="text"
                                class="bu-table-input"
                                :class="{ 'is-custom': item.customFlags.source }"
                                v-model="item.source"
                                :disabled="isUploading || item.isOverwrite"
                                :placeholder="uls('源地址…', '源地址…')"
                                @change="onRowFieldChange(item, 'source')"
                            >
                        </td>
                        <td style="min-width:155px;">
                            <select
                                class="bu-table-select"
                                :class="{ 'is-custom': item.customFlags.license }"
                                v-model="item.license"
                                :disabled="isUploading || item.isOverwrite"
                                @change="onRowFieldChange(item, 'license')"
                            >
                                <optgroup v-for="g in licenseGroups" :key="g.group" :label="g.group">
                                    <option v-for="opt in g.items" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                                </optgroup>
                            </select>
                        </td>
                        <td class="bu-status-cell" style="min-width:170px;">
                            <template v-if="item.status === 'running'">
                                <cdx-info-chip status="progressive">{{ item.message || uls("上传中…", "上傳中…") }}</cdx-info-chip>
                            </template>
                            <template v-else-if="item.status === 'success'">
                                <cdx-info-chip status="success">✓ {{ uls("成功", "成功") }}</cdx-info-chip>
                                <span class="bu-return-msg">
                                    <a target="_blank" :href="getCommonsFileUrl(item)">{{ getFinalFileName(item) }}</a> {{ item.message }}
                                </span>
                            </template>
                            <template v-else-if="item.status === 'skipped'">
                                <cdx-info-chip status="warning">○ {{ uls("已跳过", "已跳過") }}</cdx-info-chip>
                                <span class="bu-return-msg">
                                    {{ item.message }} (<a target="_blank" :href="getCommonsFileUrl(item)">{{ uls("查看", "查看") }}</a>)
                                </span>
                            </template>
                            <template v-else-if="item.status === 'failed'">
                                <cdx-info-chip status="error">✕ {{ uls("失败", "失敗") }}</cdx-info-chip>
                                <span class="bu-return-msg" style="color:var(--bu-danger);">
                                    {{ item.message }}
                                    <template v-if="item.isExistsError">
                                        (<a target="_blank" :href="getCommonsFileUrl(item)">{{ uls("查看", "查看") }}</a>)
                                    </template>
                                </span>
                            </template>
                            <template v-else>
                                <cdx-info-chip status="notice">{{ uls("待上传", "待上傳") }}</cdx-info-chip>
                                <span v-if="item.message" class="bu-return-msg">{{ item.message }}</span>
                            </template>
                        </td>
                        <td class="bu-cell-fixed" style="width:52px;text-align:center;">
                            <cdx-button
                                size="small"
                                :disabled="isUploading"
                                :title="uls('移除此文件', '移除此文件')"
                                @click.stop="removeFileById(item.id)"
                            >✕</cdx-button>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
    </section>

    <div v-if="previewItem" class="bu-preview-overlay" @click.self="closePreview">
        <div class="bu-preview-header">
            <div>
                <div class="bu-preview-title">
                    [{{ previewIndex + 1 }} / {{ filesList.length }}] {{ getFinalFileName(previewItem) }}
                </div>
                <div class="bu-preview-meta">
                    <span v-if="previewDimensions">{{ uls("尺寸：", "尺寸：") }}{{ previewDimensions }} · </span>
                    <span v-if="typeof previewItem.body !== 'string' && previewItem.body?.size">
                        {{ uls("大小：", "大小：") }}{{ formatFileSize(previewItem.body.size) }}
                    </span>
                    <span v-else-if="typeof previewItem.body === 'string'">
                        {{ uls("外链：", "外鏈：") }}{{ previewItem.body }}
                    </span>
                </div>
            </div>
            <button type="button" class="bu-preview-btn" @click="closePreview">✕ {{ uls("关闭", "關閉") }}</button>
        </div>

        <div class="bu-preview-stage" @click.self="closePreview">
            <button
                type="button"
                class="bu-preview-nav is-prev"
                :disabled="previewIndex <= 0"
                :title="uls('上一张 (←)', '上一張 (←)')"
                @click.stop="stepPreview(-1)"
            >‹</button>

            <div v-if="!isPreviewableImage(previewItem.body, previewItem.fileName) || previewLoadError" class="bu-preview-fallback">
                <div style="font-size:15px;font-weight:700;margin-bottom:8px;">
                    {{ previewLoadError ? uls("图片预览加载失败", "圖片預覽載入失敗") : uls("此文件类型不支持图片预览", "此文件類型不支持圖片預覽") }}
                </div>
                <div style="font-size:13px;color:#c8ccd1;">
                    {{ previewLoadError
                        ? uls("可能是外链服务器限制了防盗链或地址不可访问。", "可能是外鏈伺服器限制了防盜鏈或地址不可訪問。")
                        : uls("仅支持 jpg / png / gif / webp / svg 图片格式预览。", "僅支持 jpg / png / gif / webp / svg 圖片格式預覽。") }}
                </div>
            </div>

            <div v-else class="bu-preview-img-wrap">
                <img
                    :key="previewItem.id"
                    :src="previewItem.objectUrl"
                    :alt="getFinalFileName(previewItem)"
                    @load="onPreviewImageLoad"
                    @error="onPreviewImageError"
                >
            </div>

            <button
                type="button"
                class="bu-preview-nav is-next"
                :disabled="previewIndex >= filesList.length - 1"
                :title="uls('下一张 (→)', '下一張 (→)')"
                @click.stop="stepPreview(1)"
            >›</button>
        </div>

        <div class="bu-preview-footer">
            <button type="button" class="bu-preview-btn" :disabled="previewIndex <= 0" @click="stepPreview(-1)">
                {{ uls("上一张", "上一張") }}
            </button>
            <button type="button" class="bu-preview-btn" @click="copyFileName(previewItem)">
                {{ uls("复制文件名", "複製文件名") }}
            </button>
            <button type="button" class="bu-preview-btn" :disabled="previewIndex >= filesList.length - 1" @click="stepPreview(1)">
                {{ uls("下一张", "下一張") }}
            </button>
        </div>
    </div>

    <cdx-dialog
        :open="batchUrlOpen"
        :title="uls('批量添加源地址文件', '批量添加源地址文件')"
        :use-close-button="true"
        :primary-action="batchUrlPrimaryAction"
        :default-action="batchUrlDefaultAction"
        @update:open="(val) => { batchUrlOpen = val; }"
        @primary="submitBatchUrls"
        @default="batchUrlOpen = false"
    >
        <div style="font-size:13px;margin-bottom:8px;color:var(--bu-text-subtle);">
            {{ uls("每行输入一条图片直链（支持「URL | 自定义文件名」格式，最多共 99 个文件）：", "每行輸入一條圖片直鏈（支持「URL | 自定義文件名」格式，最多共 99 個文件）：") }}
        </div>
        <textarea
            v-model="batchUrlText"
            class="bu-batch-url-textarea"
            placeholder="https://example.com/a.png&#10;https://example.com/b.jpg | 角色名_立绘.jpg"
        ></textarea>
        <div class="bu-batch-url-options">
            <label class="bu-batch-url-opt">
                <input type="checkbox" v-model="batchUrlBrowserFetch">
                <span>{{ uls("由浏览器跨域拉取后上传", "由瀏覽器跨域拉取後上傳") }}</span>
            </label>
        </div>
    </cdx-dialog>

    <cdx-dialog
        :open="dialogOpen"
        :title="dialogTitle"
        :use-close-button="true"
        :primary-action="dialogPrimaryAction"
        :default-action="dialogDefaultAction"
        @update:open="onDialogUpdateOpen"
        @primary="onDialogPrimary"
        @default="onDialogDefault"
    >
        <div class="bu-dialog-body">{{ dialogMessage }}</div>
        <div v-if="dialogMode === 'prompt'" style="margin-top:12px;">
            <cdx-text-input
                v-model="dialogPromptValue"
                @keydown.enter.prevent="onDialogPrimary"
            />
        </div>
    </cdx-dialog>
</div>
`,
            });

            app.component("cdx-button", Codex.CdxButton);
            app.component("cdx-checkbox", Codex.CdxCheckbox);
            app.component("cdx-dialog", Codex.CdxDialog);
            app.component("cdx-field", Codex.CdxField);
            app.component("cdx-select", Codex.CdxSelect);
            app.component("cdx-text-input", Codex.CdxTextInput);
            app.component("cdx-info-chip", Codex.CdxInfoChip || FallbackInfoChip);

            try {
                app.mount(mountNode);
            } catch (err) {
                console.error("BatchUpload Codex mount error:", err);
                $container.prepend(
                    "<div class=\"cdx-message cdx-message--block cdx-message--error\" style=\"margin:16px 0;\">"
                    + `<div class="cdx-message__content">${escapeHTML(String(err?.message || err))}</div></div>`,
                );
            }
        });
    },
]);
