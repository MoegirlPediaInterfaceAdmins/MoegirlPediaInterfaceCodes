"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base", "ext.gadget.site-lib"], async () => {
    const { wgMoeNickname, wgUserName } = mw.config.get(["wgMoeNickname", "wgUserName"]);

    const REVERT_STYLE = "all:revert!important;";

    const processElements = (selector, displayName, errorMsg, fallback) => {
        for (const ele of document.querySelectorAll(selector)) {
            const nextRef = ele.nextElementSibling;
            if (nextRef && nextRef.classList.contains("reference")) {
                ele.textContent = displayName || ele.dataset.fallback || fallback;
                const attr = nextRef.getAttributeNode("style");
                if (attr) {
                    if (!attr.textContent.includes(REVERT_STYLE)) {
                        attr.textContent += `;${REVERT_STYLE}`;
                    }
                } else {
                    nextRef.setAttribute("style", REVERT_STYLE);
                }
                continue;
            }
            ele.style.color = "red";
            ele.textContent = errorMsg;
        }
    };

    await $.ready;
    processElements(
        "#mw-content-text .userNameInText",
        wgUserName,
        wgULS("未找到用户名注释，请使用{{UserName}}", "未找到使用者名稱註釋，請使用{{UserName}}"),
        "萌百娘",
    );
    processElements(
        "#mw-content-text .displayNameInText",
        wgMoeNickname || wgUserName,
        wgULS("未找到外显昵称注释，请使用{{DisplayName}}", "未找到顯示暱稱註釋，請使用{{DisplayName}}"),
        "萌百娘#3049",
    );
}]);
