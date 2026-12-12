/**
 * 最初基于中文维基百科 ZUO Haocheng 的巡查脚本，现已重写。
 * https://zh.wikipedia.org/wiki/User:Zuohaocheng/patrollCount.js
*/
"use strict";
$(() => {
    // 在此修改监视的命名空间 ID，依次为主空间、Template、Draft、Creation、Document
    const namespaceIds = [0, 10, 118, 114, 116];
    const newPageMax = 50;
    const listMax = 10;
    const titleMax = 30;
    const api = new mw.Api();

    const getUnpatrolled = async () => {
        const result = await api.get({
            action: "query",
            formatversion: 2,
            list: "recentchanges",
            rctype: "new",
            rcnamespace: namespaceIds.join("|"),
            rcshow: "!redirect|!patrolled",
            rcprop: "title|ids",
            rclimit: newPageMax,
        });
        const changes = result.query.recentchanges.filter(({ pageid }) => pageid > 0);
        if (!changes.length) {
            return [];
        }

        // 查询删除状态，按页面 ID 匹配，避免同名重建的页面使用旧巡查记录。
        const { query } = await api.post({
            action: "query",
            formatversion: 2,
            prop: "info",
            pageids: changes.map(({ pageid }) => pageid).join("|"),
        });
        const existing = new Set(query.pages.filter((page) => !page.missing && !page.redirect).map(({ pageid }) => pageid));
        return changes.filter(({ pageid }) => existing.has(pageid));
    };

    // 在"监视列表"右边加入"最新页面"以便巡查
    const label = wgULS("最新页面", "最新頁面");
    const $link = $("<a>", {
        "class": "cdx-button cdx-button--fake-button cdx-button--fake-button--enabled cdx-button--weight-quiet cdx-button--icon-only",
        href: "/Special:最新页面?hidepatrolled=1",
        title: label,
    }).append(
        $("<span>", { "class": "vector-icon mw-ui-icon-wikimedia-article" }),
        $("<span>", { text: label }),
    );
    const $trigger = $("<li>", { id: "pt-patroll", "class": "mw-list-item" }).append($link).insertAfter("#pt-watchlist-2");
    const pageUrl = ({ title, rcid }) => mw.util.getUrl(title, { redirect: "no", rcid });

    let currentPages = [];
    let showAll = false;
    let hovering = false;
    let openTimer;
    let closeTimer;
    let popup;
    const $list = $("<ul>", { id: "patrollTooltipList" });
    const $showAll = $("<div>", { id: "patrollListShowAll" }).css({
        "text-align": "right",
        "font-weight": "bold",
    }).append($("<a>", {
        text: wgULS("更多……", "更多……"),
        href: "#patrollListShowAll",
        title: wgULS(`展开列表（最多显示 ${newPageMax} 条）`, `展開清單（最多顯示 ${newPageMax} 筆）`),
    }));
    const renderList = () => {
        $list.empty();
        const pages = showAll ? currentPages : currentPages.slice(0, listMax);
        for (const page of pages) {
            const { title } = page;
            $("<li>").append($("<a>", {
                href: pageUrl(page),
                title,
                text: title.length > titleMax ? `${title.slice(0, titleMax - 1)}...` : title,
            })).appendTo($list);
        }
        $showAll.toggle(pages.length < currentPages.length);
        popup.updateDimensions();
    };
    $showAll.on("click", (event) => {
        event.preventDefault();
        showAll = true;
        renderList();
    });
    const closePopup = () => {
        popup.toggle(false);
        showAll = false;
    };
    const cancelClose = () => clearTimeout(closeTimer);
    const scheduleClose = () => {
        cancelClose();
        if (popup?.isVisible()) {
            closeTimer = setTimeout(closePopup, 1000);
        }
    };
    const scheduleOpen = () => {
        if (openTimer || popup?.isVisible()) {
            return;
        }
        openTimer = setTimeout(() => {
            openTimer = null;
            if (!currentPages.length) {
                return;
            }
            if (!popup) {
                popup = new OO.ui.PopupWidget({
                    $content: $("<div>").css("font-size", "0.75em").append($list, $showAll),
                    $floatableContainer: $trigger,
                    padded: true,
                    width: 300,
                    height: null,
                    align: "backwards",
                    autoClose: false,
                    hideWhenOutOfView: false,
                    classes: ["patrollCount-popup"],
                });
                popup.$element.on("mouseenter", cancelClose).on("mouseleave", scheduleClose).appendTo(document.body);
            }
            popup.toggle(true);
            renderList();
        }, 500);
    };

    let lastRequest = 0;
    let requestSeq = 0;
    let appliedSeq = 0;
    const applyPages = (pages, seq) => {
        // 仅忽略已被更新结果取代的响应，后发请求失败时仍可使用先前的成功结果。
        if (seq <= appliedSeq) {
            return;
        }
        appliedSeq = seq;
        currentPages = pages;
        $link.attr("href", `/Special:最新页面?hidepatrolled=${pages.length ? 1 : 0}`);
        if (popup?.isVisible()) {
            if (pages.length) {
                renderList();
            } else {
                closePopup();
            }
        } else if (hovering && pages.length) {
            // 响应返回时指针仍停留在触发器上，则直接打开
            scheduleOpen();
        }
    };

    const handleRefreshError = (error, seq) => {
        // 仅最新请求失败时允许下次悬停立即重试。
        if (seq === requestSeq) {
            lastRequest = 0;
        }
        console.error("[patrolCount]", error);
    };

    // 首次加载后，鼠标移入时刷新，正常情况下两次请求至少间隔 10 秒。
    const updateUnpatrolled = async () => {
        const now = Date.now();
        if (now - lastRequest < 10000) {
            return;
        }
        lastRequest = now;
        const seq = ++requestSeq;
        try {
            const pages = await getUnpatrolled();
            applyPages(pages, seq);
        } catch (error) {
            handleRefreshError(error, seq);
        }
    };
    $trigger.on("mouseenter", () => {
        hovering = true;
        cancelClose();
        scheduleOpen();
        updateUnpatrolled();
    }).on("mouseleave", () => {
        hovering = false;
        clearTimeout(openTimer);
        openTimer = null;
        scheduleClose();
    });
    updateUnpatrolled();
});
