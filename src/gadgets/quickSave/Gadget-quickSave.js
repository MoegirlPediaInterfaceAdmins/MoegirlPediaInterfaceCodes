"use strict";
$(async () => {
    const wgArticleId = mw.config.get("wgArticleId"),
        wgRevisionId = mw.config.get("wgRevisionId"),
        wgPageName = mw.config.get("wgPageName"),
        wgUserName = mw.config.get("wgUserName");
    if (!Number.isSafeInteger(wgRevisionId) || wgRevisionId <= 0 || wgRevisionId !== mw.config.get("wgCurRevisionId")) {
        return;
    }
    const api = new mw.Api();
    let rule;
    try {
        const url = mw.util.getUrl("MediaWiki:Gadget-quickSave.json", {
            action: "raw",
            ctype: "application/json",
        });
        const { rules } = JSON.parse(await libCachedCode.getCachedCode(new URL(url, location.origin).href, undefined, {
            revalidateAfterMs: 30 * 24 * 60 * 60 * 1000,
        }));
        // 规则按顺序匹配；特殊页面应置于通配规则之前。
        rule = rules.find(({ titlePattern }) => typeof titlePattern === "string" && titlePattern && new RegExp(titlePattern).test(wgPageName.replace(/ /g, "_")));
    } catch (error) {
        console.error("[QuickSave] Failed to load archive rules:", error);
        return;
    }
    if (!rule) {
        return;
    }
    if (!["current", "title"].includes(rule.dateSource)
        || !["month", "year"].includes(rule.archivePeriod)
        || !["append", "chronological"].includes(rule.insertion)
        || !["saved", "remove"].includes(rule.sourceAction)
        || rule.insertion === "chronological" && rule.dateSource !== "title") {
        console.error("[QuickSave] Invalid archive rule:", rule);
        return;
    }
    const $body = $("body");
    $("#mw-notification-area").appendTo($body);

    // 日期取自原始标题末尾，而不是发布时间、签名日期或最后留言时间。
    const dateFromTitle = (title) => {
        const match = title.trim().match(/[(（](\d{4})\.(\d{2})\.(\d{2})[)）]$/);
        if (!match) {
            return null;
        }
        const [, year, month, day] = match.map(Number);
        const date = new Date(year, month - 1, day);
        return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
    };
    const headingPattern = /^==(?!=)(.+?)==[ \t]*(?:\r?\n|$)/;
    const insertBefore = (before, content, after = "") => {
        const separator = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
        return before + separator + content.trim() + (after ? `\n\n${after}` : "\n");
    };
    const retryableRejections = new Set(["editconflict", "ratelimited", "readonly"]);
    const definiteRejections = new Set([
        ...retryableRejections,
        "protectedpage",
        "assertuserfailed",
        "articleexists",
        "missingtitle",
        "spamblacklist",
        "abusefilter-disallowed",
        "blocked",
        "cascadeprotected",
        "permissiondenied",
        "badtoken",
    ]);

    class Log {
        static statusTexts = {
            SUCCESS: "成功",
            FAILED: wgULS("失败", "失敗"),
        };

        $element = $("<li>");
        $content = $("<div>").addClass("AnnTools_log").appendTo(this.$element);
        $message = $("<div>").addClass("AnnTools_log_message").appendTo(this.$content);
        $status = $("<div>").addClass("AnnTools_log_status").appendTo(this.$content);

        appendMessage(str) {
            this.$message.append($("<span>").text(str));
        }
        /**
         * @param {false | "success" | "failed"} status
         */
        setStatus(status) {
            if (!status) {
                this.$content.removeClass("AnnTools_log-success AnnTools_log-failed");
                this.$status.empty();
            } else if (status === "success") {
                this.$content.removeClass("AnnTools_log-failed");
                this.$content.addClass("AnnTools_log-success");
                this.$status.text(Log.statusTexts.SUCCESS);
            } else if (status === "failed") {
                this.$content.removeClass("AnnTools_log-success");
                this.$content.addClass("AnnTools_log-failed");
                this.$status.text(Log.statusTexts.FAILED);
            }
        }
    }

    class Progress {
        progressBarWidget = new OO.ui.ProgressBarWidget({
            progress: 0,
        });

        progressLogWidget = new OO.ui.Widget();
        $progressLogList = $("<ol>");

        currentStep = 0;

        /**
         * @param {number} steps
         * @param {QSWindow} dialog
         */
        constructor(steps, dialog) {
            this.steps = steps;
            this.dialog = dialog;
            this.progressLogWidget.$element.append(this.$progressLogList);
            this.generateNewLogLine();
        }
        cleanUp() {
            this.currentStep = 0;
            this.progressBarWidget.setProgress(0);
            this.$progressLogList.empty();
            this.generateNewLogLine();
        }
        generateNewLogLine() {
            this.logLine = new Log();
            this.$progressLogList.append(this.logLine.$element);
        }
        log(message) {
            this.logLine.appendMessage(message);
        }
        error(message) {
            this.logLine.appendMessage(message);
            this.logLine.setStatus("failed");
        }
        nextStep(newLogLine = true) {
            this.logLine.setStatus("success");
            this.currentStep++;
            this.progressBarWidget.setProgress(100 * this.currentStep / this.steps);
            if (newLogLine) {
                this.generateNewLogLine();
                this.dialog.delayUpdateSize();
            }
        }
        finish() {
            this.currentStep = this.steps - 1;
            this.nextStep(false);
        }
    }

    class QSWindow extends OO.ui.ProcessDialog {
        static static = {
            ...super.static,
            tagName: "div",
            name: "AnnTools_QuickSave",
            title: wgULS("公共讨论页段落存档工具", "公共討論頁段落存檔工具"),
            actions: [
                {
                    action: "cancel",
                    label: "取消",
                    flags: ["safe", "close", "destructive"],
                },
                {
                    action: "submit",
                    label: wgULS("确认", "確認"),
                    flags: ["primary", "progressive"],
                },
            ],
        };

        static bolbLabel = (text) => $("<span>").addClass("AnnTools_bolb").text(text);

        template = rule.archiveHeaderTemplate;
        savePageTitle = "";

        panelLayout = new OO.ui.PanelLayout({
            scrollable: false,
            expanded: false,
            padded: true,
        });

        sectionTitleWidget = new OO.ui.Widget({
            classes: ["AnnTools_paragraphs"],
        });
        /**
         * @type { string | undefined }
         */
        get sectionTitle() {
            return this.sectionTitleWidget.getData();
        }

        progress = new Progress(6, this);

        get pendingKey() {
            return `AnnTools_QuickSave:${wgArticleId}:${this.sectionTitle}`;
        }
        progressBarFieldLayout = new OO.ui.FieldLayout(this.progress.progressBarWidget, {
            label: QSWindow.bolbLabel(wgULS("执行进度", "執行進度")),
            align: "top",
        });
        progressLogFieldLayout = new OO.ui.FieldLayout(this.progress.progressLogWidget, {
            align: "top",
        });

        constructor(config) {
            super(config);
            this.hideProgress();
        }
        initialize() {
            super.initialize();
            this.panelLayout.$element.append(...[
                [this.sectionTitleWidget, wgULS("段落标题：", "段落標題：")],
            ].map(([fieldWidget, labelText]) => new OO.ui.FieldLayout(fieldWidget, {
                label: QSWindow.bolbLabel(labelText),
                align: "top",
            }).$element));
            this.panelLayout.$element.append(this.progressBarFieldLayout.$element, this.progressLogFieldLayout.$element);

            this.$body.append(this.panelLayout.$element);
        }
        getBodyHeight() {
            return this.panelLayout.$element.outerHeight(true);
        }
        getActionProcess(action) {
            if (action === "cancel") {
                return new OO.ui.Process(() => this.close({ action }).closed.promise()).next(() => {
                    this.hideProgress();
                });
            }
            if (action === "submit") {
                return new OO.ui.Process($.when((async () => {
                    this.progress.cleanUp();
                    this.showProgress();
                    try {
                        this.progress.log(wgULS("开始检测段落标题……", "開始檢測段落標題……"));
                        const { parse: { sections, revid } } = await api.post({
                            action: "parse",
                            assertuser: wgUserName,
                            format: "json",
                            pageid: wgArticleId,
                            prop: "sections|revid",
                        });
                        if (!Number.isSafeInteger(revid) || revid <= 0 || revid !== wgRevisionId) {
                            throw new OO.ui.Error(wgULS("原页已变化，请刷新后重新选择段落。", "原頁已變化，請重新整理後重新選擇段落。"), { recoverable: false });
                        }
                        const section = sections.find(({ anchor }) => anchor === this.sectionTitle)?.index;
                        if (!/^[1-9]\d*$/.test(section)) {
                            throw new OO.ui.Error(wgULS("小工具无法根据段落标题找到该段落，请移除该段落标题内的模板后再行操作……", "小工具無法根據段落標題找到該段落，請移除該段落標題內的模板後再行操作……"), {
                                recoverable: false,
                            });
                        }
                        await this.quickSave({ section, revid });
                        mw.notify(wgULS("即将刷新……", "即將重新整理……"), {
                            title: wgULS("存档成功", "存檔成功"),
                            type: "success",
                            tag: "AnnTools_QuickSave",
                        });
                        setTimeout(() => location.reload(), 730);
                    } catch (e) {
                        console.error("[QuickSave] Error:", e);
                        this.progress.error(wgULS("操作未完成。", "操作未完成。"));
                        if (e instanceof OO.ui.Error) {
                            throw e;
                        }
                        throw new OO.ui.Error(String(e));
                    }
                })()).promise(), this);
            }
            return super.getActionProcess(action);
        }
        async quickSave({ section, revid }) {
            this.progress.log(wgULS("标题存在！", "標題存在！"));
            this.progress.nextStep();
            this.progress.log(wgULS("正在获取段落内容……", "正在取得段落內容……"));
            const sectionContent = (await api.post({
                action: "parse",
                assertuser: wgUserName,
                format: "json",
                oldid: revid,
                prop: "wikitext",
                section,
            })).parse.wikitext["*"];
            const heading = sectionContent.match(headingPattern);
            if (!heading) {
                throw new OO.ui.Error(wgULS("无法读取原始段落标题。", "無法讀取原始段落標題。"), { recoverable: false });
            }
            const sectionTitleRaw = heading[1];
            const archiveDate = rule.dateSource === "title" ? dateFromTitle(sectionTitleRaw) : new Date();
            if (!archiveDate) {
                throw new OO.ui.Error(wgULS("段落标题缺少有效的日期后缀（YYYY.MM.DD）。", "段落標題缺少有效的日期後綴（YYYY.MM.DD）。"), { recoverable: false });
            }
            const period = rule.archivePeriod === "month" ? `${archiveDate.getFullYear()}年${String(archiveDate.getMonth() + 1).padStart(2, "0")}月` : `${archiveDate.getFullYear()}年`;
            this.savePageTitle = `${wgPageName}/存档/${period}`;
            await this.checkSourceRevision(revid);
            this.progress.nextStep();
            this.progress.log(wgULS("正在存档该段落内容……", "正在存檔該段落內容……"));
            // 先记录再发请求：断网时无法判断追加是否已落库，刷新后也不能盲目重试。
            const key = this.pendingKey;
            const pending = sessionStorage.getItem(key);
            if (pending) {
                throw new OO.ui.Error(wgULS("请先人工核对原页和存档，已阻止重复追加：", "請先人工核對原頁和存檔，已阻止重複追加：") + pending, { recoverable: false });
            }
            const archiveEdit = rule.insertion === "chronological"
                ? await this.prepareChronologicalArchive(sectionContent, archiveDate)
                : { text: sectionContent.slice(heading[0].length).trim(), section: "new", sectiontitle: sectionTitleRaw };
            if (rule.insertion === "chronological") {
                // 获取存档版本及索引需要额外请求，写入前再次确认原页。
                await this.checkSourceRevision(revid);
            }
            sessionStorage.setItem(key, this.savePageTitle);
            try {
                await this.edit({
                    action: "edit",
                    assertuser: wgUserName,
                    format: "json",
                    title: this.savePageTitle,
                    ...archiveEdit,
                    tags: "快速存档讨论串|Automation tool",
                    summary: `快速存档讨论串：/* ${this.sectionTitle} */`,
                });
            } catch (error) {
                if (definiteRejections.has(error) || error?.message === "Edit rejected") {
                    sessionStorage.removeItem(key);
                    throw new OO.ui.Error(wgULS("存档编辑被拒绝，未修改原页：", "存檔編輯被拒絕，未修改原頁：") + String(error), { recoverable: retryableRejections.has(error) });
                }
                console.error("[QuickSave] Archive edit could not be confirmed:", error);
                throw new OO.ui.Error(wgULS("未能确认存档结果，未修改原页，请人工核对：", "未能確認存檔結果，未修改原頁，請人工核對：") + this.savePageTitle, { recoverable: false });
            }
            this.progress.nextStep();
            try {
                await this.updateSource({ section, revid, sectionTitleRaw });
            } catch (error) {
                console.error("[QuickSave] Source edit failed:", error);
                throw new OO.ui.Error(wgULS("存档已写入，原页更新失败或未确认，请人工核对，勿重复存档：", "存檔已寫入，原頁更新失敗或未確認，請人工核對，勿重複存檔：") + this.savePageTitle, { recoverable: false });
            }
            try {
                if (this.template) {
                    this.progress.nextStep();
                    await this.ensureArchiveHeader();
                } else {
                    this.progress.finish();
                }
                sessionStorage.removeItem(key);
            } catch (error) {
                console.error("[QuickSave] Archive header check failed:", error);
                throw new OO.ui.Error(wgULS("存档与原页均已更新，请人工检查档案馆模板：", "存檔與原頁均已更新，請人工檢查檔案館模板：") + this.savePageTitle, { recoverable: false });
            }
        }
        async prepareChronologicalArchive(sectionContent, archiveDate) {
            const { query: { pages: [page] } } = await api.post({
                action: "query",
                assertuser: wgUserName,
                formatversion: 2,
                titles: this.savePageTitle,
                prop: "revisions",
                rvprop: "ids|content",
                rvslots: "main",
            });
            if (page.missing) {
                return {
                    text: insertBefore(rule.newArchiveHeader || "", sectionContent),
                    createonly: true,
                };
            }
            const revision = page.revisions?.[0];
            const text = revision?.slots?.main?.content;
            if (!Number.isSafeInteger(revision?.revid) || typeof text !== "string") {
                throw new OO.ui.Error(wgULS("无法读取存档页面。", "無法讀取存檔頁面。"), { recoverable: false });
            }
            // 让 MediaWiki 决定真正的二级章节边界；不误认 nowiki、注释、下级标题。
            const { parse: { sections, revid } } = await api.post({
                action: "parse",
                assertuser: wgUserName,
                format: "json",
                oldid: revision.revid,
                prop: "sections|revid",
            });
            if (revid !== revision.revid) {
                throw new OO.ui.Error(wgULS("存档版本不匹配，请重试。", "存檔版本不符，請重試。"));
            }
            let nextSection,
                lastDate = -Infinity,
                lastIndex = 0;
            for (const { level, index, line, fromtitle } of sections) {
                if (+level !== 2) {
                    continue;
                }
                if (!/^[1-9]\d*$/.test(index) || +index <= lastIndex
                    || fromtitle?.replace(/ /g, "_") !== this.savePageTitle.replace(/ /g, "_")) {
                    throw new OO.ui.Error(wgULS("无法定位存档中的段落。", "無法定位存檔中的段落。"), { recoverable: false });
                }
                const date = dateFromTitle(line);
                if (!date || date.getFullYear() !== archiveDate.getFullYear() || date.getTime() < lastDate) {
                    throw new OO.ui.Error(wgULS("存档日期不规范或未按顺序排列，请先人工核对。", "存檔日期不規範或未按順序排列，請先人工核對。"), { recoverable: false });
                }
                if (!nextSection && date > archiveDate) {
                    nextSection = { index, date };
                }
                lastDate = date.getTime();
                lastIndex = +index;
            }
            let insertionOffset = text.length;
            if (nextSection) {
                // 取同一版本的原始标题行，不用渲染后的标题或依赖 byteoffset 的计数单位。
                const { parse } = await api.post({
                    action: "parse",
                    assertuser: wgUserName,
                    format: "json",
                    oldid: revid,
                    section: nextSection.index,
                    prop: "wikitext",
                });
                const raw = parse.wikitext["*"];
                const heading = raw.match(headingPattern);
                const line = raw.split("\n", 1)[0];
                const needle = `\n${line}\n`;
                const archive = `\n${text}\n`;
                insertionOffset = archive.indexOf(needle);
                if (!heading || dateFromTitle(heading[1])?.getTime() !== nextSection.date.getTime()
                    || insertionOffset < 0 || insertionOffset !== archive.lastIndexOf(needle)) {
                    throw new OO.ui.Error(wgULS("无法唯一定位存档中的目标段落，请先人工核对。", "無法唯一定位存檔中的目標段落，請先人工核對。"), { recoverable: false });
                }
            }
            return {
                text: insertBefore(text.slice(0, insertionOffset), sectionContent, text.slice(insertionOffset)),
                baserevid: revision.revid,
                nocreate: true,
            };
        }
        edit = async (params) => {
            const { edit } = await api.postWithToken("csrf", params);
            if (edit?.result !== "Success") {
                throw new Error(edit?.result === "Failure" ? "Edit rejected" : "Unknown edit result");
            }
        };
        checkSourceRevision = async (revid) => {
            const { query: { pages } } = await api.post({
                action: "query",
                assertuser: wgUserName,
                format: "json",
                pageids: wgArticleId,
                prop: "info",
            });
            if (pages[wgArticleId]?.lastrevid !== revid) {
                throw new OO.ui.Error(wgULS("原页已变化，请刷新后重新选择段落。", "原頁已變化，請重新整理後重新選擇段落。"), { recoverable: false });
            }
        };
        async updateSource({ section, revid, sectionTitleRaw }) {
            await this.checkSourceRevision(revid);
            let text = "";
            if (rule.sourceAction === "remove") {
                this.progress.log(wgULS("无需添加已存档标记，正在清空段落……", "無需添加已存檔標記，正在清空段落……"));
            } else {
                this.progress.log(wgULS("正在标记该段落为已存档……", "正在標記該段落為已存檔……"));
                let sectionTitleSafe = this.sectionTitle;
                if (/_\d+$/.test(this.sectionTitle) && document.getElementById(this.sectionTitle.replace(/_\d+$/, ""))) {
                    sectionTitleSafe = sectionTitleSafe.replace(/_\d+$/, "");
                }
                text = `==${sectionTitleRaw}==\n{{Saved|link=${this.savePageTitle}|title=${sectionTitleSafe.replace(/\|/g, "{{!}}")}}}`;
            }
            await this.edit({
                action: "edit",
                assertuser: wgUserName,
                format: "json",
                pageid: wgArticleId,
                baserevid: revid,
                nocreate: true,
                summary: `快速存档讨论串：/* ${this.sectionTitle} */`,
                text,
                section,
                tags: "快速存档讨论串|Automation tool",
            });
        }
        async getArchiveHeaderState() {
            const { query: { pages: [page] } } = await api.post({
                action: "query",
                assertuser: wgUserName,
                format: "json",
                formatversion: 2,
                prop: "revisions|templates",
                titles: this.savePageTitle,
                rvprop: "ids",
                rvlimit: 1,
                tltemplates: this.template,
            });
            return page;
        }
        async ensureArchiveHeader() {
            this.progress.log(wgULS("正在检查存档页面是否带有档案馆模板……", "正在檢查存檔頁面是否帶有檔案館模板……"));
            const page = await this.getArchiveHeaderState();
            if (page.templates?.length) {
                this.progress.log(wgULS("模板存在！", "模板存在！"));
                this.progress.finish();
                return;
            }
            this.progress.nextStep();
            this.progress.log(wgULS("正在向存档页添加档案馆模板……", "正在向存檔頁添加檔案館模板……"));
            const revision = page.revisions?.[0];
            if (!Number.isSafeInteger(revision?.revid) || revision.revid <= 0) {
                throw new Error("Invalid archive revision");
            }
            try {
                await this.edit({
                    action: "edit",
                    assertuser: wgUserName,
                    format: "json",
                    title: this.savePageTitle,
                    baserevid: revision.revid,
                    nocreate: true,
                    prependtext: `{{${this.template}}}\n`,
                    tags: "快速存档讨论串|Automation tool",
                    summary: "添加档案馆模板",
                });
            } catch (error) {
                if (!(await this.getArchiveHeaderState()).templates?.length) {
                    throw error;
                }
            }
            this.progress.finish();
            return;
        }
        setSectionTitle(sectionTitle) {
            this.sectionTitleWidget.setData(sectionTitle);
            this.sectionTitleWidget.$element.text(sectionTitle);
        }
        hideProgress() {
            this.progressBarFieldLayout.$element.hide();
            this.progressLogFieldLayout.$element.hide();
            this.progress.cleanUp();
        }
        showProgress() {
            this.progressBarFieldLayout.$element.show();
            this.progressLogFieldLayout.$element.show();
            this.delayUpdateSize();
        }
        delayUpdateSize() {
            this.updateSize();
            setTimeout(() => {
                this.updateSize();
            }, 500);
        }
    }

    const windowManager = new OO.ui.WindowManager();
    $body.append(windowManager.$element);
    const qsDialog = new QSWindow();
    windowManager.addWindows([qsDialog]);
    const injectButtons = () => {
        for (const { self, sectionTitle } of window.libDiscussionUtil.getDiscussionHeader(["saveNotice"])) {
            if (self.find(".AnnTools_QuickSave")[0]) {
                continue;
            }
            const button = $("<a>");
            button.attr("href", "javascript:void(0);").prop("draggable", false).addClass("AnnTools_QuickSave").text(wgULS("快速存档", "快速存檔"));
            self.find(".mw-editsection-bracket").first()
                .after('<span class="mw-editsection-divider"> | </span>')
                .after(button);
            button.on("click", () => {
                if (!qsDialog.isVisible()) {
                    qsDialog.setSectionTitle(sectionTitle);
                    windowManager.openWindow(qsDialog);
                }
                return false;
            });
            const quicksave = self.find(".AnnTools_QuickSave");
            if (self.find(".AnnTools_MarkAsResolved")[0]) {
                const divider = quicksave.next(".mw-editsection-divider");
                if (divider.length > 0) {
                    self.find(".mw-editsection .mw-editsection-bracket").first().after(divider).after(quicksave);
                }
            }
        }
    };
    injectButtons();
    window.libDiscussionUtil.onContentChange(injectButtons);
});
