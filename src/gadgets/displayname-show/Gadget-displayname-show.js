"use strict";
$(() => {
    /**
     * @type { mw.notification.NotificationOptions }
     */
    const baseNotificationOptions = {
        autoHide: true,
        tag: "Gadget-displayname-show-notification",
        visibleTimeout: false,
    };

    /**
     * @param { Parameters<typeof mw.notify>[0] } message
     * @param { mw.notification.NotificationOptions["type"] } type
     * @returns { ReturnType<typeof mw.notify> }
     */
    const notify = (message, type = "success") => mw.notify(message, { type, ...baseNotificationOptions });

    const legacyCopyText = (text) => {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.setAttribute("readonly", "");
        textArea.style.position = "absolute";
        textArea.style.left = "-9999px";
        document.body.append(textArea);
        textArea.select();

        try {
            return document.execCommand("copy");
        } finally {
            textArea.remove();
        }
    };

    const copyText = async (text, label) => {
        try {
            if (!navigator.clipboard?.writeText) {
                throw new Error("Clipboard API unavailable");
            }
            await navigator.clipboard.writeText(text);
            notify(`${label} "${text}" 已复制到剪贴板！`);
        } catch (error) {
            console.error(`复制${label}失败:`, error);
            if (legacyCopyText(text)) {
                notify(`${label} "${text}" 已复制到剪贴板！`);
                return;
            }
            notify(`复制失败，请手动选择文字: ${text}`, "error");
        }
    };

    const copyDetails = new WeakMap();
    const rendered = new WeakMap();

    const createCopyButton = (icon, text, label) => {
        const button = document.createElement("span");
        button.classList.add("displayname-copy-button");
        button.textContent = icon;
        button.style.marginLeft = "2px";
        button.style.cursor = "pointer";
        button.style.fontSize = "0.9em";
        button.title = `复制${label}: ${text}`;
        copyDetails.set(button, { text, label });
        return button;
    };

    const buildDisplayText = (userName, userNick) => [userName, userNick].filter(Boolean).join(" | ");

    const { wgAction, wgCanonicalNamespace, wgCanonicalSpecialPageName, wgUserGroups } = mw.config.get([
        "wgAction",
        "wgCanonicalNamespace",
        "wgCanonicalSpecialPageName",
        "wgUserGroups",
    ]);
    const isCredits = wgAction === "credits";
    if (
        !isCredits
        && wgAction !== "history"
        && wgCanonicalNamespace !== "Special"
    ) {
        return;
    }

    const enableCopy = Number(mw.user.options.get("gadget-displayname-copy", 0)) === 1
        && (wgCanonicalSpecialPageName === "Contributions" || wgAction === "history");
    const showCancelledName = wgUserGroups?.includes("suppress");

    if (enableCopy) {
        // 一个捕获监听器处理所有复制按钮，仍阻止点击传到历史行或其他父元素。
        document.addEventListener("click", async (event) => {
            const details = copyDetails.get(event.target);
            if (!details) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            await copyText(details.text, details.label);
        }, true);
    }

    const updateCopyButtons = (userLink, userName, userNick, previous) => {
        const buttons = [];
        for (let sibling = userLink.nextElementSibling; sibling?.classList.contains("displayname-copy-button"); sibling = sibling.nextElementSibling) {
            buttons.push(sibling);
        }
        if (previous?.userName === userName && previous.userNick === userNick
            && buttons.length === previous.buttons.length && buttons.every((button, i) => button === previous.buttons[i])) {
            return buttons;
        }
        for (const button of buttons) {
            button.remove();
        }
        const replacements = [];
        if (userName) {
            replacements.push(createCopyButton("👤", userName, "用户名"));
        }
        if (userNick) {
            replacements.push(createCopyButton("🏷️", userNick, "昵称"));
        }
        userLink.after(...replacements);
        return replacements;
    };

    const renderLink = (userLink) => {
        if (userLink.classList.contains("history-deleted")) {
            return;
        }

        const previous = rendered.get(userLink);
        // 署名链接可能把名称放在 bdi 内；只更新其名称，保留外层徽章。
        const label = isCredits ? userLink.querySelector(":scope > bdi") ?? userLink : userLink;
        const { firstChild } = label;
        const originalText = previous?.textNode
            && firstChild === previous.textNode && firstChild.textContent === previous.displayText
            ? previous.originalText
            : label.textContent;
        let { userName = originalText } = userLink.dataset;
        const { userNick = "" } = userLink.dataset;
        if (userNick === "已注销#0000" && !showCancelledName) {
            userName = "";
        }
        const displayText = buildDisplayText(userName, userNick);
        if (!displayText) {
            return;
        }

        // 相同内容不重写链接 DOM；改名或换行后仍可重新处理。
        const children = [...label.childNodes].filter((node) => node.nodeType !== Node.TEXT_NODE && node.textContent !== displayText);
        if (firstChild?.nodeType !== Node.TEXT_NODE || firstChild.textContent !== displayText
            || children.length !== label.childNodes.length - 1) {
            label.replaceChildren(displayText, ...children);
        }
        const buttons = enableCopy ? updateCopyButtons(userLink, userName, userNick, previous) : [];
        rendered.set(userLink, { textNode: label.firstChild, originalText, displayText, buttons, userName, userNick });
    };

    const render = (content) => {
        if (isCredits) {
            for (const userLink of document.querySelectorAll("#mw-credits .mw-userlink")) {
                renderLink(userLink);
            }
            return;
        }

        if (wgCanonicalSpecialPageName === "Contributions") {
            document.querySelector(".mw-contributions-user-tools a")?.classList.add("mw-userlink");
        }

        for (const root of content ?? [document]) {
            if (root.matches?.(".mw-userlink")) {
                renderLink(root);
            }
            for (const userLink of root.querySelectorAll?.(".mw-userlink") ?? []) {
                renderLink(userLink);
            }
        }
    };

    render();
    mw.hook("wikipage.content").add(render);
});
