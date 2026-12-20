"use strict";
(async () => {
    if (mw.config.get("wgNamespaceNumber") === -1) {
        return;
    }

    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const appendRestrictionSection = ($container, action, levels) => {
        if (!Array.isArray(levels) || levels.length === 0) {
            return null;
        }
        const $requestList = $("<ul>");
        $container.append($("<br>"), document.createTextNode(`${mw.msg(action)}：${levels.map((level) => mw.msg(`protect-level-${level}`)).join("、")}`), $requestList);
        return $requestList;
    };
    // QuickRequest 经 mw.loader.using 按需加载，而非静态依赖：pageInfo 对匿名用户也加载，
    // 而依赖链不受 rights 过滤（站内 lib 类 gadget 以 rights: [hidden] 靠依赖拉起即是此机制），
    // 静态依赖会把 QuickRequest 及其重依赖拉给全站；登录用户本就由 QuickRequest 自身的
    // default: true 自动加载，using 对已加载模块立即返回
    const openQuickRequest = (type) => {
        mw.loader.using("ext.gadget.QuickRequest").done(() => {
            window.libQuickRequest.open(type);
        }).fail(() => {
            mw.notify(wgULS("无法加载快速申请工具，请刷新页面重试。", "無法載入快速申請工具，請重新整理頁面後重試。"), { type: "error" });
        });
    };
    const appendRequestLink = ($list, { type, text }) => {
        $("<li>").append($("<a>", {
            href: "#",
            css: {
                marginLeft: "1em",
            },
            text,
        }).on("click", (e) => {
            e.preventDefault();
            openQuickRequest(type);
        })).appendTo($list);
    };

    await $.ready;

    /**
     * @type { string[] | null }
     */
    const wgRestrictionCreate = mw.config.get("wgRestrictionCreate");
    const { wgRestrictionEdit, wgRestrictionMove, wgPageName, wgUserName, wgScriptPath, skin } = mw.config.get(["wgRestrictionEdit", "wgRestrictionMove", "wgPageName", "wgUserName", "wgScriptPath", "skin"]);

    const protectLevels = new Set();
    if (Array.isArray(wgRestrictionEdit) && wgRestrictionEdit.length > 0) {
        wgRestrictionEdit.forEach((level) => protectLevels.add(`protect-level-${level}`));
        protectLevels.add("edit");
    }
    if (Array.isArray(wgRestrictionMove) && wgRestrictionMove.length > 0) {
        wgRestrictionMove.forEach((level) => protectLevels.add(`protect-level-${level}`));
        protectLevels.add("move");
    }
    if (Array.isArray(wgRestrictionCreate) && wgRestrictionCreate.length > 0) {
        wgRestrictionCreate.forEach((level) => protectLevels.add(`protect-level-${level}`));
        protectLevels.add("create");
    }
    // 有无保护记录统一由 protectLevels 表达，不可裸取 wgRestrictionEdit.length：
    // 不存在的页面（红链等）MW 只设置 wgRestrictionCreate，其余键未设置，
    // mw.config.get 数组形式对未设置的键返回 null，裸取 .length 会抛 TypeError
    const hasProtectionRecord = protectLevels.size > 0;
    // 补充入口（issue #1148）：命名空间保护（MediaWiki:、Widget: 等经 $wgNamespaceProtection 限定）
    // 不产生页面保护记录，仅看 protectLevels 会漏掉。wgIsProbablyEditable 与皮肤"编辑/查看源代码"
    // 标签同源（OutputPage 赋值处注释 "Same test as SkinTemplate"），基于 quickUserCan：
    // - 不含级联保护与 hook 拦截（TitleBlacklist 类），此类页面依旧不显示，与旧行为一致；
    // - 匿名用户无 edit 权限，该值对匿名全站恒 false，须以登录态门控，否则匿名到处见锁
    const notEditable = !!wgUserName && mw.config.get("wgIsProbablyEditable") === false;
    // 技术编辑请求（Template:编辑请求/技术，QuickRequest 阶段 5）的适用页面：模板命名空间，
    // 或 JS/CSS/JSON 等技术内容模型（真实用例均在模板 CSS 子页/MediaWiki 技术页的讨论页）。
    // 这类页面在普通编辑请求之外追加「提出技术编辑请求」入口
    const techContentModels = new Set(["css", "sanitized-css", "javascript", "json"]);
    const isTechPage = mw.config.get("wgNamespaceNumber") === 10 || techContentModels.has(mw.config.get("wgPageContentModel"));

    if (!hasProtectionRecord && !notEditable) {
        return;
    }

    let $container;
    switch (skin) {
        case "moeskin": {
            while (Number.MAX_SAFE_INTEGER > Number.MIN_SAFE_INTEGER) {
                if (!document.querySelector(".edit-button-group")) {
                    await sleep(100);
                    continue;
                }
                break;
            }
            $container = $("<div>", {
                "class": "page-info-container",
            });
            $container.prependTo($(document.querySelector("#pagetools-desktop-container .edit-button-group") || document.querySelector("#pagetools-mobile-container .mobile-page-more-actions")));
            break;
        }
        case "vector-2022":
        default: {
            $container = $("<li>", {
                "class": "page-info-container mw-list-item",
                id: "mgp-pageinfo",
            });
            // Vector 2022 在 <640px（min-width-breakpoint-tablet）时整体隐藏 #p-views
            // （PageToolbar.less 的 .vector-page-toolbar-container .mw-portlet-views { display: none }），
            // 此时改挂到任何宽度都可见的命名空间 tab 列表，跨过断点时在两处列表间搬运容器（issue #1133）
            const $viewsList = $("#p-views .vector-menu-content-list");
            const $associatedPagesList = $("#p-associated-pages .vector-menu-content-list");
            const tabletViewport = window.matchMedia("(min-width: 640px)");
            const placeContainer = () => {
                $container.appendTo(tabletViewport.matches ? $viewsList : $associatedPagesList);
            };
            placeContainer();
            tabletViewport.addEventListener("change", placeContainer);
            break;
        }
    }

    const { talkPage } = libGetPageNames();
    const $protectionInfoContainer = $("<button>", {
        type: "button",
        "aria-label": wgULS("页面保护信息", "頁面保護資訊"),
        "aria-expanded": "false",
        "class": skin === "moeskin"
            ? "page-info-protection"
            : "page-info-protection cdx-button cdx-button--weight-quiet cdx-button--icon-only",
    });
    $("<span>", {
        "class": skin === "moeskin"
            ? "page-info-protection-icon"
            : "vector-icon page-info-protection-icon",
        "aria-hidden": "true",
    }).appendTo($protectionInfoContainer);
    const $protectionInfoContent = $("<div>", {
        "class": "page-info-protection-content",
    });
    let popup;
    let hideTimer;
    const closePopup = () => {
        clearTimeout(hideTimer);
        popup?.toggle(false);
        $protectionInfoContainer.attr("aria-expanded", "false");
    };
    const scheduleClose = () => {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
            if (popup && !popup.$element.is(":hover") && !$protectionInfoContainer.is(":hover") && !popup.$element[0].contains(document.activeElement)) {
                closePopup();
            }
        }, 500);
    };
    const openPopup = () => {
        clearTimeout(hideTimer);
        if (!popup) {
            // 保留导航弹窗依赖的来源信息，正文实际不必先插入工具栏。
            const ancestors = [];
            for (let parent = $protectionInfoContainer[0]; parent; parent = parent.parentElement) {
                ancestors.push(parent);
            }
            $protectionInfoContent.attr("data-moe-annotation-popup-content", "");
            $protectionInfoContent.data("annotationTooltipOrigin", {
                ancestors,
                noPopups: $protectionInfoContainer.closest(".nopopups").length > 0,
                inToc: $protectionInfoContainer.closest("#toc").length > 0,
            });
            mw.hook("moegirl.annotation.beforeMove").fire($protectionInfoContent);
            popup = new OO.ui.PopupWidget({
                $content: $protectionInfoContent,
                $floatableContainer: $protectionInfoContainer,
                padded: true,
                autoFlip: false,
                align: "center",
            });
            popup.$element
                .addClass("page-info-protection-popup")
                .on("mouseenter focusin", () => clearTimeout(hideTimer))
                .on("mouseleave focusout", scheduleClose)
                .on("keydown", (event) => {
                    if (event.key === "Escape") {
                        closePopup();
                        $protectionInfoContainer[0].focus();
                    }
                })
                .appendTo(document.body);
        }
        popup.toggle(true);
        popup.updateDimensions();
        $protectionInfoContainer.attr("aria-expanded", "true");
    };
    $protectionInfoContainer
        .on("mouseenter", openPopup)
        .on("mouseleave focusout", scheduleClose)
        .on("click", openPopup)
        .on("keydown", (event) => {
            if (event.key === "Escape") {
                closePopup();
            } else if (event.key === "Tab" && !event.shiftKey && popup?.isVisible()) {
                // 浮层挂在 body，下一个可聚焦的操作链接不在触发按钮的自然 Tab 顺序里。
                const firstLink = $protectionInfoContent.find("a[href]")[0];
                if (firstLink) {
                    event.preventDefault();
                    firstLink.focus();
                }
            }
        });
    if (hasProtectionRecord) {
        const api = new mw.Api();
        try {
            await api.loadMessagesIfMissing(Array.from(protectLevels));
        } catch (error) {
            // 消息加载失败时不显示锁图标。
            console.warn("[Gadget-pageInfo] Failed to load protection level messages", error);
            return;
        }
        const intestactionsPromise = api.post({
            action: "query",
            prop: "info",
            titles: wgPageName,
            formatversion: "2",
            intestactions: "edit|move|create",
            intestactionsdetail: "boolean",
        });
        $protectionInfoContent.append($("<b>").text(wgULS("页面受到以下保护：", "頁面受到以下保護：")));
        const $editRequestList = appendRestrictionSection($protectionInfoContent, "edit", wgRestrictionEdit);
        const $moveRequestList = appendRestrictionSection($protectionInfoContent, "move", wgRestrictionMove);
        const $createRequestList = appendRestrictionSection($protectionInfoContent, "create", wgRestrictionCreate);
        $protectionInfoContainer.appendTo($container);
        let actions = {};
        try {
            const pageActions = (/** @type {ApiQueryResponse} */ (await intestactionsPromise))?.query?.pages?.[0]?.actions;
            if (pageActions && typeof pageActions === "object") {
                actions = pageActions;
            }
        } catch (error) {
            console.warn("[Gadget-pageInfo] Failed to query intestactions", error);
            actions = {};
        }
        // 匿名用户不出请求链接（无 edit 权，QuickRequest 不会为其加载）；
        // 登录用户出链接，点击时经 mw.loader.using 按需加载后打开
        if (wgUserName) {
            if (actions.edit === false && talkPage && $editRequestList) {
                appendRequestLink($editRequestList, {
                    type: "edit",
                    text: wgULS("提出编辑请求", "提出編輯請求"),
                });
                if (isTechPage) {
                    appendRequestLink($editRequestList, {
                        type: "editTech",
                        text: wgULS("提出技术编辑请求", "提出技術編輯請求"),
                    });
                }
            }
            // 页面没有单独的移动限制时，MediaWiki 按编辑限制处理移动（且账号须持
            // 有 move 权限），因此仅上编辑保护的页面移动同样被拒，移动链接改挂到
            // 编辑请求列表下。回退不以编辑链接是否显示门控：移动请求发到操作申请
            // 版、不依赖讨论页——存在独立移动保护的讨论页本就显示该入口，仅编辑
            // 保护的讨论页同样需要；可编辑但不可移动的账号也能借此得到入口
            const $targetMoveRequestList = $moveRequestList ?? $editRequestList;
            if (actions.move === false && $targetMoveRequestList) {
                appendRequestLink($targetMoveRequestList, {
                    type: "move",
                    text: wgULS("提出移动请求", "提出移動請求"),
                });
            }
            if (actions.create === false && $createRequestList) {
                appendRequestLink($createRequestList, {
                    type: "create",
                    text: wgULS("提出创建请求", "提出建立請求"),
                });
            }
        }
        // 统一清理未追加任何链接的列表（含匿名用户，避免空 <ul> 占出多余间距）：
        // 不能按动作逐个删除，移动链接可能挂载在编辑请求列表下，
        // 逐个删除会把承载它的列表一并删掉
        for (const $requestList of [$editRequestList, $moveRequestList, $createRequestList]) {
            if ($requestList?.children().length === 0) {
                $requestList.remove();
            }
        }
    } else {
        // 无保护记录但当前登录用户不可编辑（命名空间保护等）。此时 intestactions 的 edit
        // 也必然无权限（精确检查只会更严于 quickUserCan），不发起查询；
        // "点此查看原因"指向编辑界面，由 MediaWiki 在该处展示无权编辑的具体原因，
        // 按需求在当前标签页打开（不设 target）
        const viewReasonUrl = new URL(`${wgScriptPath}/index.php`, location.origin);
        viewReasonUrl.searchParams.set("title", wgPageName);
        viewReasonUrl.searchParams.set("action", "edit");
        $protectionInfoContent.append($("<b>").text(wgULS("此页面因故无法编辑，", "此頁面因故無法編輯，")), $("<a>", {
            href: viewReasonUrl.href,
            text: wgULS("点此查看原因", "點此查看原因"),
        }));
        if (talkPage) {
            const $requestList = $("<ul>").appendTo($protectionInfoContent);
            appendRequestLink($requestList, {
                type: "edit",
                text: wgULS("提出编辑请求", "提出編輯請求"),
            });
            if (isTechPage) {
                appendRequestLink($requestList, {
                    type: "editTech",
                    text: wgULS("提出技术编辑请求", "提出技術編輯請求"),
                });
            }
        }
        $protectionInfoContainer.appendTo($container);
    }
})();
