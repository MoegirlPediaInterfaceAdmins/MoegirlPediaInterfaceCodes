/**
 * @param {object} options
 * @param {string[]} options.groups
 * @param {string[]} options.statuses
 * @param {Record<string, number>} options.archiveDays
 * @param {number} options.maxDays
 * @param {"nochange"} [options.watchlist]
 */
export const initMarkAsResolved = ({ groups, statuses, archiveDays, maxDays, watchlist }) => {
    $(() => {
        const wgUserGroups = mw.config.get("wgUserGroups");
        if (!/^萌娘百科_talk:讨论版\/[^存]+$/.test(mw.config.get("wgPageName"))) {
            return;
        }
        if (!groups.some((group) => wgUserGroups.includes(group))) {
            return;
        }
        if (mw.config.get("wgCurRevisionId") !== mw.config.get("wgRevisionId")) {
            return;
        }
        const $body = $("body");
        $("#mw-notification-area").appendTo($body);
        const api = new mw.Api();
        const pageid = mw.config.get("wgArticleId");
        const staleSectionMessage = wgULS("页面已更新，请刷新后重新选择讨论串。", "頁面已更新，請重新整理後再選擇討論串。");

        /**
         * @type { { [key: string]: { status: string | undefined, archiveOffset: number, precomment: string, comment: string } } }
         */
        const caches = {};

        class MARWindow extends OO.ui.ProcessDialog {
            static static = {
                ...super.static,
                tagName: "div",
                name: "AnnTools_MarkAsResolved",
                title: wgULS("公共讨论页段落状态标记工具", "公共討論頁段落狀態標記工具"),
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

            static statusList = [
                ["r", wgULS("问题已解决", "問題已解決")],
                ["p", wgULS("问题已答复", "問題已答覆")],
                ["a", wgULS("请求被接受", "請求被接受")],
                ["s", wgULS("请求被搁置", "請求被擱置")],
                ["w", wgULS("请求被撤回", "請求被撤回")],
                ["d", wgULS("请求被拒绝", "請求被拒絕")],
                ["n", wgULS("无人回复", "無人回覆")],
            ].filter(([status]) => statuses.includes(status));

            static archiveOffsetsFromStatus = {
                ...Object.fromEntries(MARWindow.statusList.map(([status]) => [status, 3])),
                ...archiveDays,
            };

            static bolbLabel = (text) => $("<span>").addClass("AnnTools_bolb").text(text);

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

            statusRadioSelect = new OO.ui.RadioSelectWidget({
                items: MARWindow.statusList.map(([data, label]) => new OO.ui.RadioOptionWidget({
                    data,
                    label,
                })),
                classes: ["AnnTools_RadioSelectWidget_column_2"],
            });
            /**
             * @type { string | undefined }
             */
            get status() {
                return this.statusRadioSelect.findSelectedItem()?.getData?.();
            }
            /**
             * @type { string | undefined }
             */
            get statusLabel() {
                return this.statusRadioSelect.findSelectedItem()?.getLabel?.();
            }

            archiveOffsetNumberInput = new OO.ui.NumberInputWidget({
                min: 1,
                max: maxDays,
                step: 1,
                value: 3,
            });
            get archiveOffset() {
                return Math.max(1, Math.min(30, Math.round(+this.archiveOffsetNumberInput.getValue())));
            }

            precommentMultilineTextInput = new OO.ui.MultilineTextInputWidget({
                placeholder: wgULS("（但是如果不写就啥也没有）", "（但是如果不寫就啥也沒有）"),
                autosize: true,
            });
            get precomment() {
                return this.precommentMultilineTextInput.getValue();
            }

            commentTextInput = new OO.ui.TextInputWidget({
                placeholder: wgULS("（但是如果不写就啥也没有）", "（但是如果不寫就啥也沒有）"),
            });
            get comment() {
                return this.commentTextInput.getValue();
            }

            constructor(config) {
                super(config);
            }
            initialize() {
                super.initialize();
                this.panelLayout.$element.append(...[
                    [this.sectionTitleWidget, wgULS("段落标题：", "段落標題：")],
                    [this.statusRadioSelect, wgULS("标记状态：", "標記狀態：")],
                    [this.archiveOffsetNumberInput, wgULS("存档用时：", "存檔用時：")],
                    [this.precommentMultilineTextInput, wgULS("前置留言：", "前置留言：")],
                    [this.commentTextInput, wgULS("内置留言：", "內置留言：")],
                ].map(([fieldWidget, labelText]) => new OO.ui.FieldLayout(fieldWidget, {
                    label: MARWindow.bolbLabel(labelText),
                    align: "top",
                }).$element));

                this.statusRadioSelect.on("choose", (item) => {
                    this.archiveOffsetNumberInput.setValue(MARWindow.archiveOffsetsFromStatus[item.getData()] || 3);
                });
                this.precommentMultilineTextInput.on("resize", () => {
                    this.updateSize();
                });

                this.$body.append(this.panelLayout.$element);
            }
            getBodyHeight() {
                return this.panelLayout.$element.outerHeight(true);
            }
            getSetupProcess(data) {
                return super.getSetupProcess(data).next(() => {
                    if (this.sectionTitle && Reflect.has(caches, this.sectionTitle)) {
                        const cache = caches[this.sectionTitle];
                        if (cache.status) {
                            this.statusRadioSelect.selectItemByData(cache.status);
                        }
                        this.archiveOffsetNumberInput.setValue(cache.archiveOffset);
                        this.precommentMultilineTextInput.setValue(cache.precomment);
                        this.commentTextInput.setValue(cache.comment);
                    }
                }, this);
            }
            getActionProcess(action) {
                if (action === "cancel") {
                    return new OO.ui.Process(() => this.close({ action }).closed.promise()).next(() => {
                        caches[this.sectionTitle] = {
                            status: this.status,
                            archiveOffset: this.archiveOffset,
                            precomment: this.precomment,
                            comment: this.comment,
                        };
                        this.statusRadioSelect.selectItem();
                        this.archiveOffsetNumberInput.setValue(3);
                        this.precommentMultilineTextInput.setValue("");
                        this.commentTextInput.setValue("");
                    });
                }
                if (action === "submit") {
                    return new OO.ui.Process($.when((async () => {
                        if (!this.status) {
                            throw new OO.ui.Error(wgULS("请选择一个状态", "請選擇一個狀態"));
                        }
                        const baserevid = this.baserevid;
                        const { parse } = await api.post({
                            action: "parse",
                            assertuser: mw.config.get("wgUserName"),
                            format: "json",
                            pageid,
                            prop: "revid|sections",
                        });
                        if (!baserevid || parse.revid !== baserevid) {
                            throw new OO.ui.Error(staleSectionMessage, { recoverable: false });
                        }
                        const section = parse.sections.find(({ anchor }) => anchor === this.sectionTitle)?.index;
                        if (!section || !/^[1-9]\d*$/.test(section)) {
                            throw new OO.ui.Error(wgULS("小工具无法根据段落标题找到该段落，请移除该段落标题内的模板后再行操作……", "小工具無法根據段落標題找到該段落，請移除該段落標題內的模板後再行操作……"), {
                                recoverable: false,
                            });
                        }
                        try {
                            await this.markAsResolved({ section, baserevid });
                            this.close({ action });
                            mw.notify(wgULS("即将刷新……", "即將重新整理……"), {
                                title: wgULS("标记成功", "標記成功"),
                                type: "success",
                                tag: "AnnTools_MarkAsResolved",
                            });
                            setTimeout(() => location.reload(), 730);
                        } catch (e) {
                            console.error("[MarkAsResolved] Error:", e);
                            const code = e?.code ?? e;
                            if (code === "editconflict" || code === "nosuchsection") {
                                throw new OO.ui.Error(staleSectionMessage, { recoverable: false });
                            }
                            if (code === "http") {
                                throw new OO.ui.Error(wgULS("无法连接服务器，请稍后重试。", "無法連線至伺服器，請稍後重試。"));
                            }
                            throw new OO.ui.Error(code);
                        }
                    })()).promise(), this);
                }
                return super.getActionProcess(action);
            }
            async markAsResolved({ section, baserevid }) {
                // appendtext 会从编辑时的最新版本读取段落，需改用同一基准版本的原始文本。
                const { query } = await api.post({
                    action: "query",
                    assertuser: mw.config.get("wgUserName"),
                    format: "json",
                    formatversion: 2,
                    prop: "revisions",
                    revids: baserevid,
                    rvprop: "ids|content",
                    rvslots: "main",
                    rvsection: section,
                }, { timeout: 15_000 });
                const page = query?.pages?.[0];
                const revision = page?.revisions?.[0];
                const source = revision?.slots?.main?.content;
                if (page?.pageid !== pageid || revision?.revid !== baserevid || typeof source !== "string") {
                    throw "nosuchsection";
                }
                const d = await api.postWithToken("csrf", {
                    action: "edit",
                    assertuser: mw.config.get("wgUserName"),
                    pageid,
                    section,
                    baserevid,
                    summary: `标记讨论串「/* ${this.sectionTitle} */」状态为【${this.statusLabel}】`,
                    tags: "Automation tool",
                    nocreate: true,
                    ...watchlist ? { watchlist } : {},
                    text: `${source}${this.precomment.length > 0 ? `\n:${this.precomment}——~~~~` : ""}\n\n{{MarkAsResolved|time={{subst:#timel:Ymd}}|status=${this.status}|archive-offset=${this.archiveOffset}|comment=${this.comment}|sign=~~~~}}`,
                });
                if (d.error) {
                    throw d.error.code;
                }
            }
            setSectionTitle(sectionTitle, baserevid) {
                this.baserevid = baserevid;
                this.sectionTitleWidget.setData(sectionTitle);
                this.sectionTitleWidget.$element.text(sectionTitle);
            }
        }

        const windowManager = new OO.ui.WindowManager();
        $body.append(windowManager.$element);
        const marDialog = new MARWindow({
            size: "large",
        });
        windowManager.addWindows([marDialog]);
        const injectButtons = () => {
            const baserevid = mw.config.get("wgRevisionId");
            for (const { self, sectionTitle } of window.libDiscussionUtil.getDiscussionHeader(["saveNotice", "MarkAsResolved"])) {
                if (self.find(".AnnTools_MarkAsResolved")[0]) {
                    continue;
                }
                const button = $("<a>");
                button.attr("href", "javascript:void(0);").prop("draggable", false).addClass("AnnTools_MarkAsResolved").text(wgULS("标记状态", "標記狀態"));
                self.find(".mw-editsection-bracket").first()
                    .after('<span class="mw-editsection-divider"> | </span>')
                    .after(button);
                button.on("click", () => {
                    if (!marDialog.isVisible()) {
                        marDialog.setSectionTitle(sectionTitle, baserevid);
                        windowManager.openWindow(marDialog);
                    }
                    return false;
                });
                const quicksave = self.find(".AnnTools_QuickSave");
                if (quicksave[0]) {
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
};
