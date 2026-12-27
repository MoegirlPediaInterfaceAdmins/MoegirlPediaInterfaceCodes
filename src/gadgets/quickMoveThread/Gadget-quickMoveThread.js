"use strict";
$(() => {
    try {
        const { wgRevisionId, wgNamespaceNumber, wgPageName, wgRestrictionEdit, wgUserName } = mw.config.get(["wgRevisionId", "wgNamespaceNumber", "wgPageName", "wgRestrictionEdit", "wgUserName"]);
        if (wgRevisionId === 0 || (wgNamespaceNumber & 1) === 0) {
            return;
        }
        if (wgPageName.startsWith("萌娘百科_talk:提案/") || wgRestrictionEdit.includes("sysop")) {
            return;
        }
        const PUBLICDB = ["技术实现", "权限变更", "操作申请", "方针政策", "页面相关", "提问求助", "群组信息"].filter(
            (v) => wgPageName.substring(wgPageName.lastIndexOf("/") + 1, wgPageName.length) !== v,
        );

        const $body = $("body");
        $("#mw-notification-area").appendTo($body);

        // 锚点进入 {{movedfrom|1=…}}/{{movedto|1=…}} 参数时必须转义：模板标题（如 {{tl|foo}}）的
        // h2 锚点字面含 {{foo}}，未转义的 {{ }} | [ ] 会在模板展开或链接解析阶段被当作语法，
        // 通知链接因此碎裂（#1112）。HTML 实体在模板展开阶段不解析、在链接解析阶段解码；
        // # 与字面 % 用百分号编码——服务端片段切分取最后一个 #、发生在实体解码之后，&#35; 会被
        // 解码回 # 再遭截断，%23 则由服务端解码回字面 # 输出进 href，%25 使字面 % 免遭浏览器
        // 对片段的百分号解码错位。浏览器按第一个 # 取片段，恰好命中。
        // 顺序约束：% → # → & 依次先于其余替换执行，否则已插入序列（%23、&#123;）中的
        // % / # / & 会被后续替换二次转义。
        // 残余限制：锚点同时含字面 % 与 # 时无解（服务端与浏览器各解码一次，语义冲突）。
        const escapeAnchorForTemplateParam = (s) => s
            .replaceAll("%", "%25")
            .replaceAll("#", "%23")
            .replaceAll("&", "&amp;")
            .replaceAll("{", "&#123;")
            .replaceAll("}", "&#125;")
            .replaceAll("|", "&#124;")
            .replaceAll("[", "&#91;")
            .replaceAll("]", "&#93;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;");

        // 编辑摘要中的 [[…]] 链接走 CommentFormatter：其目标正则不允许 | [ ]（含它们时链接被
        // 截断或不渲染），且该链路对含 % 的目标做一次 rawurldecode，故此处用百分号编码而非实体。
        // 摘要不经过模板展开，{{ }} 无需处理。字面 % 后跟两位十六进制、或锚点含 # 时摘要链接
        // 仍会错位（各解码一次，语义冲突），属已知限制；仅影响历史记录里的链接外观。
        const escapeAnchorForSummaryLink = (s) => s
            .replaceAll("%", "%25")
            .replaceAll("|", "%7C")
            .replaceAll("[", "%5B")
            .replaceAll("]", "%5D");

        class QMTWindow extends OO.ui.ProcessDialog {
            static static = {
                ...super.static,
                tagName: "div",
                name: "lr-qmt",
                title: wgULS("快速移动讨论串", "快速移動討論串"),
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
            constructor(config) {
                // Parent constructor
                super(config);

                this.storage = config.data.storage;
                this.moves = new Map();
            }
            initialize() {
                // Parent method
                super.initialize();

                this.panelLayout = new OO.ui.PanelLayout({
                    scrollable: false,
                    expanded: false,
                    padded: true,
                });
                this.targetDropdown = new OO.ui.DropdownInputWidget({
                    options: [
                        ...PUBLICDB.map((v) => ({
                            data: `萌娘百科_talk:讨论版/${v}`,
                            label: `${v}版`,
                        })),
                        {
                            data: "",
                            label: "其他",
                        },
                    ],
                });
                this.targetText = new OO.ui.TextInputWidget({
                    value: wgPageName,
                });
                this.enterCheckbox = new OO.ui.CheckboxInputWidget({
                    selected: this.storage.getItem("submit-on-enter"),
                });

                this.targetDropdownMenu = this.targetDropdown.dropdownWidget.getMenu();

                const targetDropdownField = new OO.ui.FieldLayout(this.targetDropdown, {
                    label: wgULS("目标页面", "目標頁面"),
                    align: "top",
                });
                const targetTextField = new OO.ui.FieldLayout(this.targetText, {
                    label: wgULS("页面名", "頁面名"),
                    align: "top",
                });
                const enterField = new OO.ui.FieldLayout(this.enterCheckbox, {
                    label: wgULS("按回车键提交（浏览器级设置）", "按確認鍵提交（瀏覽器級設置）"),
                    align: "inline",
                });

                this.needToggle = $([targetTextField.$element[0], enterField.$element[0]]);

                this.panelLayout.$element.append([
                    targetDropdownField.$element,
                    targetTextField.$element,
                    enterField.$element,
                ]);

                this.targetDropdownMenu.connect(this, { toggle: "dropdownToggle" });
                this.targetDropdown.connect(this, { change: "showTextInput" });
                this.targetText.connect(this, { enter: "onEnter" });
                this.enterCheckbox.connect(this, { change: "setStorage" });

                this.$body.append(this.panelLayout.$element);
            }
            dropdownToggle(visible) {
                if (visible) {
                    // Manually resize
                    const newHeight = parseFloat(this.$frame.css("height")) + 200;
                    this.withoutSizeTransitions(() => {
                        this.$frame.css("height", newHeight);
                        this.targetDropdownMenu.clip();
                        $(this.$frame).animate({
                            height: newHeight,
                        }, 700);
                    });
                } else {
                    this.updateSize();
                }
            }
            showTextInput(value) {
                if (value) {
                    this.needToggle.slideUp("fast", () => this.updateSize());
                } else {
                    this.needToggle.slideDown("fast", () => this.updateSize());
                }
            }
            setStorage(selected) {
                this.storage.setItem("submit-on-enter", selected);
            }
            onEnter() {
                if (this.enterCheckbox.isSelected()) {
                    this.executeAction("submit");
                }
            }
            getBodyHeight() {
                return this.panelLayout.$element.outerHeight(true);
            }
            getReadyProcess(data) {
                return super.getReadyProcess(data).next(() => {
                    this.targetText.focus();
                }, this);
            }
            getSetupProcess(data) {
                return super.getSetupProcess(data).next(() => {
                    this.section = data.section;
                    this.anchor = data.anchor;
                }, this);
            }
            getActionProcess(action) {
                if (action === "cancel") {
                    return new OO.ui.Process(() => {
                        this.close({ action });
                    }, this);
                } else if (action === "submit") {
                    return new OO.ui.Process($.when((async () => {
                        this.target = this.targetDropdown.getValue() || this.targetText.getValue();
                        if (!this.target) {
                            throw new OO.ui.Error(wgULS("请填写目标页面", "請填寫目標頁面"));
                        }
                        // 先经 mw.Title 规范化再判定：手输「萌娘百科 talk:…」（空格而非下划线）、
                        // 命名空间别名或繁简差异都会绕过纯字符串比较，导致对当前页自我移动
                        const targetTitle = mw.Title.newFromText(this.target);
                        if (!targetTitle) {
                            throw new OO.ui.Error(wgULS("目标页面不是有效标题", "目標頁面不是有效標題"));
                        }
                        if (targetTitle.getFragment() !== null) {
                            throw new OO.ui.Error(wgULS("目标页面不得包含锚点", "目標頁面不得包含錨點"));
                        }
                        if (targetTitle.getPrefixedDb() === mw.Title.newFromText(wgPageName)?.getPrefixedDb()) {
                            throw new OO.ui.Error(wgULS("目标页面不得与当前页面相同", "目標頁面不得與當前頁面相同"));
                        }
                        if (!targetTitle.isTalkPage()) {
                            throw new OO.ui.Error(wgULS("目标页面必须为讨论页面", "目標頁面必須為討論頁面"));
                        }
                        this.target = targetTitle.getPrefixedText();
                        try {
                            await this.doMove();
                            this.close({ action });
                            mw.notify(wgULS("即将刷新……", "即將重新整理……"), {
                                title: wgULS("移动成功", "移動成功"),
                                type: "success",
                                tag: "lr-qmt",
                            });
                            setTimeout(() => location.reload(), 730);
                        } catch (e) {
                            console.error("[QuickMoveThread] Error:", e);
                            throw new OO.ui.Error(e instanceof Error ? e.message : e);
                        }
                    })()).promise(), this);
                }
                // Fallback to parent handler
                return super.getActionProcess(action);
            }
            async doMove() {
                const api = new mw.Api();
                const { section, anchor, target } = this;
                // 兜底：入口注入与提交之间 data.section 可能缺失，section=0 会被 MediaWiki 当作首段，
                // 把正文当讨论串搬走，因此这里再断言一次
                if (!Number.isInteger(section) || section <= 0) {
                    throw new Error(wgULS("无法确定章节编号，已中止移动", "無法確定章節編號，已中止移動"));
                }
                const checkPreviousMove = () => {
                    const previous = this.moves.get(section);
                    if (previous) {
                        throw new Error(previous);
                    }
                };
                checkPreviousMove();
                // 摘要链接与模板参数需按各自解析链路转义（两个转义函数的注释说明了分层机制）
                const fromAnchor = `${wgPageName}#${escapeAnchorForSummaryLink(anchor)}`;
                const fromAnchorEscaped = `${wgPageName}#${escapeAnchorForTemplateParam(anchor)}`;

                const { wikitext, revid } = (await api.get({
                    action: "parse",
                    assertuser: wgUserName,
                    page: wgPageName,
                    prop: "wikitext|revid",
                    section,
                })).parse;
                // 渲染后页面已被编辑：按钮注入时的 section 编号与锚点基于 wgRevisionId 的渲染，
                // 与当前修订不一致时直接中止，在复制到目标页之前拦截（baserevid 只覆盖解析→替换段）
                if (revid !== wgRevisionId) {
                    throw new Error(wgULS("页面已被他人编辑，请刷新后重试", "頁面已被他人編輯，請重新整理後重試"));
                }
                let original = wikitext["*"];
                // 行尾锚定的惰性匹配：支持含 = 或内部 == 的标题（如 {{tl|1=a==b}}），避免在
                // 标题内首个 == 处截断；两侧 * 与 [ \t]*$ 剥离定界空白
                const rawTitle = original.match(/^== *(.*?) *==[ \t]*$/m)?.[1] || anchor;
                // 剥离标题行：greedy 回溯到行内最后一个 ==，与上面的提取口径一致
                original = original.replace(/^==.*==/, "").trim();

                // 移回原页面时，旧 movedfrom 不应指向自己的章节，也不能在原占位章节后再追加同名讨论串。
                const pageDb = (title) => mw.Title.newFromText(title)?.getPrefixedDb();
                const returningFrom = [];
                original = original.replace(/^(?:\{\{movedfrom\|1=[^\n]+?\}\}[ \t]*\r?\n\s*)+/i, (notices) =>
                    notices.replace(/^\{\{movedfrom\|1=([^#\n]+)#([^\n]+?)\}\}[ \t]*(?:\r?\n[ \t]*)*/gim, (notice, page, fragment) => {
                        if (pageDb(page) !== pageDb(target)) {
                            return notice;
                        }
                        returningFrom.push(fragment);
                        return "";
                    }));
                original = `{{movedfrom|1=${fromAnchorEscaped}}}\n\n${original}`;

                let destinationAnchor = anchor;
                let destination = { section: "new", sectiontitle: rawTitle, text: original };
                if (returningFrom.length > 0) {
                    const { parse } = await api.get({
                        action: "parse",
                        assertuser: wgUserName,
                        page: target,
                        prop: "sections|revid",
                    });
                    const previousSection = parse.sections.find((item) => returningFrom.includes(escapeAnchorForTemplateParam(item.anchor)));
                    if (previousSection) {
                        const { parse: previous } = await api.get({
                            action: "parse",
                            assertuser: wgUserName,
                            page: target,
                            prop: "wikitext|revid",
                            section: previousSection.index,
                        });
                        // 只覆盖确实指向当前讨论串的 movedto 占位，保留其他章节及后续留言。
                        const placeholder = previous.wikitext["*"].replace(/^==.*==/, "").trim().match(/^\{\{movedto\|1=([^#\n]+)#([^\n]+?)\}\}$/i);
                        const previousTitle = previous.wikitext["*"].match(/^== *(.*?) *==[ \t]*$/m)?.[1];
                        if (parse.revid !== previous.revid || previousTitle !== rawTitle || !placeholder || pageDb(placeholder[1]) !== pageDb(wgPageName) || placeholder[2] !== escapeAnchorForTemplateParam(anchor)) {
                            throw new Error(wgULS("原页面的移动提示已变化，请手动处理后重试。", "原頁面的移動提示已變化，請手動處理後重試。"));
                        }
                        destinationAnchor = previousSection.anchor;
                        destination = {
                            section: previousSection.index,
                            baserevid: previous.revid,
                            text: `== ${rawTitle} ==\n${original}`,
                        };
                    }
                }

                const toAnchor = `${target}#${escapeAnchorForSummaryLink(destinationAnchor)}`;
                const toAnchorEscaped = `${target}#${escapeAnchorForTemplateParam(destinationAnchor)}`;

                // 请求发出后即保留状态；网络错误不代表目标页未保存。
                checkPreviousMove();
                const needsVerification = wgULS(
                    `无法确认「${target}」是否已保存此讨论串。请检查目标页和原页面，不要直接重试移动。`,
                    `無法確認「${target}」是否已儲存此討論串。請檢查目標頁和原頁面，不要直接重試移動。`,
                );
                this.moves.set(section, needsVerification);
                // Move to target
                console.log("[QuickMoveThread] Moving thread to target page");
                const destinationEdit = await api.postWithToken("csrf", {
                    action: "edit",
                    assertuser: wgUserName,
                    title: target,
                    ...destination,
                    summary: `/* ${anchor} */ 移动讨论串自[[${fromAnchor}]] !nobot!`,
                    tags: "Automation tool",
                }).catch((error) => {
                    // 仅对明确拒绝写入的 API 错误放行重试，不把超时等当成未保存。
                    if ([
                        "editconflict",
                        "protectedpage",
                        "permissiondenied",
                        "abusefilter-disallowed",
                        "abusefilter-warning",
                        "cantcreate",
                        "noedit",
                        "writeapidenied",
                        "invalidtitle",
                        "spamdetected",
                        "blocked",
                        "ratelimited",
                    ].includes(error)) {
                        this.moves.delete(section);
                        throw error;
                    }
                    console.error("[QuickMoveThread] Destination edit error:", error);
                    throw new Error(needsVerification);
                });
                if (destinationEdit?.edit?.result === "Failure") {
                    this.moves.delete(section);
                    throw new Error(wgULS("目标页拒绝保存讨论串，原页面未更改。", "目標頁拒絕儲存討論串，原頁面未更改。"));
                }
                if (destinationEdit?.edit?.result !== "Success") {
                    throw new Error(needsVerification);
                }

                const copyConfirmed = wgULS(
                    `讨论串已复制到「${target}」，但无法确认原页面已完成更新。请检查两个页面，必要时手动处理原讨论串，不要再次移动。`,
                    `討論串已複製到「${target}」，但無法確認原頁面已完成更新。請檢查兩個頁面，必要時手動處理原討論串，不要再次移動。`,
                );

                this.moves.set(section, copyConfirmed);

                // Remove original
                console.log("[QuickMoveThread] Removing original thread");
                const sourceEdit = await api.postWithToken("csrf", {
                    action: "edit",
                    assertuser: wgUserName,
                    title: wgPageName,
                    section,
                    // 乐观锁：解析与替换之间页面被他人编辑（含其他章节）时以 editconflict 失败，
                    // 避免旧编号 section 替换到错误的讨论串；目标页编辑为追加语义，无位移风险，不加锁
                    baserevid: revid,
                    text: `== ${rawTitle} ==\n{{movedto|1=${toAnchorEscaped}}}`,
                    summary: `/* ${anchor} */ 移动讨论串至[[${toAnchor}]] !nobot!`,
                    tags: "Automation tool",
                }).catch((error) => {
                    let message = copyConfirmed;
                    if (error === "editconflict") {
                        message = wgULS(
                            `讨论串已复制到「${target}」，但因编辑冲突未能更新原页面。请检查两个页面后手动处理原讨论串，不要再次移动。`,
                            `討論串已複製到「${target}」，但因編輯衝突未能更新原頁面。請檢查兩個頁面後手動處理原討論串，不要再次移動。`,
                        );
                        this.moves.set(section, message);
                    }
                    console.error("[QuickMoveThread] Source edit error:", error);
                    throw new Error(message);
                });
                if (sourceEdit?.edit?.result !== "Success") {
                    throw new Error(copyConfirmed);
                }
                this.moves.set(section, wgULS("此讨论串已移动，请刷新页面。", "此討論串已移動，請重新整理頁面。"));
            }
        }

        const storage = new LocalObjectStorage("lr-qmt");

        const windowManager = new OO.ui.WindowManager();
        $body.append(windowManager.$element);
        const qmtDialog = new QMTWindow({
            size: "medium",
            data: { storage },
        });
        windowManager.addWindows([qmtDialog]);

        const injectButtons = () => {
            $(".mw-parser-output .mw-heading h2").each((_, ele) => {
                const $ele = $(ele).parent();
                if (!$ele.find(".mw-editsection")[0] || $ele.find(".lr-qmt-link")[0] || $ele.next(".movedToNotice, .saveNotice")[0]) {
                    return;
                }
                const anchor = $(ele).attr("id");
                const editHref = $ele.find('.mw-editsection a[href*="action=edit"][href*="section="]').attr("href");
                // 链接缺失时 +null 会得到 0（首段），编号非法时得到 NaN，都会让移动落到错误的章节，
                // 无法确定就宁可不显示入口
                if (!anchor || !editHref) {
                    return;
                }
                const section = +new URL(editHref, location.origin).searchParams.get("section");
                if (!Number.isInteger(section) || section <= 0) {
                    return;
                }
                const button = $("<a>").attr("href", "#").prop("draggable", false).addClass("lr-qmt-link").text(wgULS("移动", "移動")).on("click", (e) => {
                    e.preventDefault();
                    windowManager.openWindow(qmtDialog, { section, anchor });
                });
                const $splButton = $ele.find(".section-permanent-link");
                if ($splButton[0]) {
                    $splButton.next(".mw-editsection-divider").after('<span class="mw-editsection-divider"> | </span>').after(button);
                } else {
                    $ele.find(".mw-editsection-bracket").first().after('<span class="mw-editsection-divider"> | </span>').after(button);
                }
            });
        };
        injectButtons();
        window.libDiscussionUtil.onContentChange(injectButtons);
    } catch (e) {
        const parseError = (errLike, _space) => {
            let space = _space;
            if (_space === void 0) {
                space = 4;
            }
            return JSON.stringify(errLike, (_, v) => {
                if (v instanceof Error) {
                    const stack = [];
                    if (v.stack) {
                        Reflect.apply(stack.push, stack, v.stack.split("\n").map((n) => n.trim()).filter((n) => {
                            let _a;
                            return ((_a = n === null || n === void 0 ? void 0 : n.length) !== null && _a !== void 0 ? _a : -1) > 0;
                        }));
                    }
                    const keys = Object.keys(v).filter((key) => !Reflect.has(Error.prototype, key));
                    if (keys.length) {
                        stack.push(JSON.stringify(Object.fromEntries(keys.map((key) => [key, v[key]])), null, space));
                    }
                    return stack.join("\n").trim() || "";
                }
                return v;
            }, space).replace(/^"(.*)"$/, "$1");
        };
        oouiDialog.alert(`错误信息：<br>${oouiDialog.sanitize(parseError(e))}`, {
            title: "快速移动工具发生错误",
        });
        console.error("[QuickMoveThread] Setup error:", e);
    }
});
