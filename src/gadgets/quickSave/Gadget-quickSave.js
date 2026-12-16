"use strict";
$(() => {
    const wgUserGroups = mw.config.get("wgUserGroups"),
        wgArticleId = mw.config.get("wgArticleId"),
        wgRevisionId = mw.config.get("wgRevisionId"),
        wgPageName = mw.config.get("wgPageName"),
        wgUserName = mw.config.get("wgUserName");
    if (!/^萌娘百科_talk:讨论版\/[^存]+$/.test(wgPageName)) {
        return;
    }
    if (!wgUserGroups.includes("sysop") && !wgUserGroups.includes("patroller")) {
        return;
    }
    const $body = $("body");
    $("#mw-notification-area").appendTo($body);
    const api = new mw.Api();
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

        template = "Template:讨论版页顶/档案馆";
        date = new Date();
        savePageTitle = `${wgPageName}/存档/${this.date.getFullYear()}年${this.date.getMonth() < 9 ? `0${this.date.getMonth() + 1}` : this.date.getMonth() + 1}月`;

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
                        if (e instanceof OO.ui.Error) {
                            throw e;
                        }
                        this.progress.error(wgULS("操作未完成。", "操作未完成。"));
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
            let sectionTitleRaw = sectionContent.match(/==(.*)==/);
            if (sectionTitleRaw && sectionTitleRaw[1]) {
                sectionTitleRaw = sectionTitleRaw[1];
            } else {
                sectionTitleRaw = this.sectionTitle;
            }
            await this.checkSourceRevision(revid);
            this.progress.nextStep();
            this.progress.log(wgULS("正在存档该段落内容……", "正在存檔該段落內容……"));
            // 先记录再发请求：断网时无法判断追加是否已落库，刷新后也不能盲目重试。
            const key = this.pendingKey;
            const pending = sessionStorage.getItem(key);
            if (pending) {
                throw new OO.ui.Error(wgULS("请先人工核对原页和存档，已阻止重复追加：", "請先人工核對原頁和存檔，已阻止重複追加：") + pending, { recoverable: false });
            }
            sessionStorage.setItem(key, this.savePageTitle);
            try {
                await this.edit({
                    action: "edit",
                    assertuser: wgUserName,
                    format: "json",
                    title: this.savePageTitle,
                    text: sectionContent.replace(`==${sectionTitleRaw}==`, "").trim(),
                    section: "new",
                    tags: "快速存档讨论串|Automation tool",
                    sectiontitle: sectionTitleRaw,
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
            this.progress.nextStep();
            try {
                await this.ensureArchiveHeader();
                sessionStorage.removeItem(key);
            } catch (error) {
                console.error("[QuickSave] Archive header check failed:", error);
                throw new OO.ui.Error(wgULS("存档与原页均已更新，请人工检查档案馆模板：", "存檔與原頁均已更新，請人工檢查檔案館模板：") + this.savePageTitle, { recoverable: false });
            }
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
            if (wgArticleId === 543140) { // 群组信息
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
