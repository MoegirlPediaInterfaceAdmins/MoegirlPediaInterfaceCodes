"use strict";
$(() => {
    /**
     * 由于moeskin需要两个按钮，用函数来生成
     * @param {Object} [options] 按钮选项
     * @param {string} [options.buttonText] 按钮文本
     * @param {string} [options.purgingText] 清除中文本
     * @param {string} [options.successText] 清除成功文本
     * @param {string} [options.failText] 清除失败文本
     * @param {boolean} [options.headerButton] 是否为 MoeSkin 页头按钮
     * @returns {JQuery<HTMLElement>}
    */
    if (!mw.config.get("wgIsArticle") || mw.config.get("wgPageName") === "Mainpage") {
        return;
    }
    const $purgeButton = ({
        buttonText = wgULS("清除页面缓存", "清除頁面快取"),
        purgingText = wgULS("正在清除缓存", "正在清除快取"),
        successText = wgULS("清除缓存成功！", "清除快取成功！"),
        failText = wgULS("清除缓存失败，点击可重试", "清除快取失敗，點選可重試", null, null, "清除快取失敗，點擊可重試"),
        headerButton = false,
    } = {}) => {
        const $statusNode = $('<span class="n-button__content" />').text(buttonText);
        const $containerNode = $(headerButton
            ? '<button type="button" class="n-button purgecache" />'
            : '<a class="n-button purgecache" />').append($statusNode);
        if (headerButton) {
            $containerNode.attr("title", buttonText);
            $statusNode.attr("aria-live", "polite");
        }
        const showStatus = (text, state = "idle") => {
            $statusNode.text(text);
            if (headerButton) {
                $containerNode.attr({ title: text, "aria-busy": String(state === "pending"), "data-purge-state": state });
            }
        };
        let runningStatus = false;
        let resetStatusTimer;
        const scheduleStatusReset = () => {
            resetStatusTimer = setTimeout(() => showStatus(buttonText), 5000);
        };

        $containerNode.on("click", async () => {
            if (runningStatus) {
                return;
            }
            clearTimeout(resetStatusTimer);
            showStatus(purgingText, "pending");
            $statusNode.prepend('<img src="https://storage.moegirl.org.cn/moegirl/commons/d/d1/Windows_10_loading.gif" style="height: 1em; margin-top: -.25em;">');
            runningStatus = true;
            const api = new mw.Api(),
                opt = {
                    action: "purge",
                    format: "json",
                    forcelinkupdate: true,
                    titles: mw.config.get("wgPageName"),
                };
            try {
                await api.post(opt);
                showStatus(successText, "success");
                setTimeout(() => location.reload(location, true), 200);
            } catch {
                showStatus(failText, "error");
                // eslint-disable-next-line require-atomic-updates
                runningStatus = false;
                scheduleStatusReset();
            }
        });
        return $containerNode;
    };

    switch (mw.config.get("skin")) {
        case "vector-2022":
            $("#p-cactions ul").append($('<li class="mw-list-item mw-list-item-js" id="pt-purge" />').append($purgeButton()));
            break;
        case "moeskin":
        default:
            $("#moe-article-header-top .right-block.flex").prepend(
                $('<div class="flex" id="p-purge-cache"></div>').append($purgeButton({ headerButton: true }).append(
                    '<div aria-hidden="true" class="n-base-wave"></div>',
                    '<div aria-hidden="true" class="n-button__border"></div>',
                    '<div aria-hidden="true" class="n-button__state-border"></div>',
                )),
            );
            $("#mobile-page-actions .mobile-edit-button").append(
                $purgeButton({
                    buttonText: wgULS("清除缓存", "清除快取"),
                    purgingText: wgULS("正在清除", "正在清除"),
                    successText: wgULS("清除成功！", "清除成功！"),
                    failText: wgULS("清除失败，点击可重试", "清除失敗，點選可重試", null, null, "清除失敗，點擊可重試"),
                })
                    .append('<div aria-hidden="true" class="n-base-wave"></div>'),
            );
    }
});
