"use strict";
(async () => {
    await $.ready;
    await mw.loader.using("ext.gadget.site-lib");
    /* 函数定义体 */
    const message = {
        copyUsername: wgULS("复制用户名", "複製使用者名稱"),
        copied: wgULS("复制成功", "複製成功"),
        copyFailed: wgULS("复制失败，请查看控制台", "複製失敗，請查看控制台"),
        copyUserlist: wgULS("复制用户列表", "複製使用者列表"),
        copiedList: wgULS("复制列表成功", "複製列表成功"),
    };
    const wgArticlePath = mw.config.get("wgArticlePath");
    const articlePathPrefix = typeof wgArticlePath === "string" && wgArticlePath.includes("$1")
        ? wgArticlePath.slice(0, wgArticlePath.indexOf("$1"))
        : "";
    /**
     * 从站内用户链接中识别用户页标题。
     * @param {HTMLAnchorElement} anchor
     * @returns {string}
     */
    const getUserNameFromLink = (anchor) => {
        try {
            const rawHref = anchor.getAttribute("href");
            if (!rawHref || rawHref.startsWith("#")) {
                return "";
            }
            const url = new URL(anchor.href, location.origin);
            if (url.origin !== location.origin) {
                return "";
            }
            let title = url.searchParams.get("title");
            if (title === null) {
                title = decodeURIComponent(url.pathname);
                if (articlePathPrefix && title.startsWith(articlePathPrefix)) {
                    title = title.slice(articlePathPrefix.length);
                } else {
                    title = title.replace(/^\/+/, "");
                }
            }
            if (typeof title !== "string" || !/^user:/i.test(title)) {
                return "";
            }
            const normalizedTitle = title.replace(/_/g, " ").trim();
            const subpageIndex = normalizedTitle.indexOf("/", 5);
            return subpageIndex === -1 ? normalizedTitle : normalizedTitle.slice(0, subpageIndex);
        } catch {
            return "";
        }
    };
    // 一键复制用户名
    const copyUsername = () => {
        /**
         * @type { HTMLAnchorElement[] }
         */
        const nodes = document.querySelector("#mw-content-text")?.querySelectorAll('a[href*="user:" i], a[href*="user%3a" i]') || [];
        for (const usernameNode of nodes) {
            const username = getUserNameFromLink(usernameNode);
            if (!username) {
                continue;
            }
            const node = document.createElement("button");
            node.classList.add("copyUsername");
            node.textContent = message.copyUsername;
            node.dataset.username = username;
            let clickId = 0;
            node.addEventListener("click", async () => {
                const currentClickId = ++clickId;
                try {
                    await navigator.clipboard.writeText(username);
                    if (currentClickId === clickId) {
                        node.textContent = message.copied;
                    }
                } catch (e) {
                    console.error("copyUsername", e);
                    if (currentClickId === clickId) {
                        node.textContent = message.copyFailed;
                    }
                } finally {
                    if (currentClickId === clickId) {
                        node.dataset.timestamp = Date.now();
                    }
                }
            });
            usernameNode.after(node);
        }
        setInterval(() => {
            const now = Date.now();
            for (const node of document.querySelectorAll(".copyUsername[data-timestamp]")) {
                const { dataset: { timestamp } } = node;
                if (now >= +timestamp + 3000) {
                    node.removeAttribute("data-timestamp");
                    node.textContent = message.copyUsername;
                }
            }
        }, 1000);
    };

    // 一键复制用户名列表
    const copyUserlist = () => {
        const h3s = [...document.querySelectorAll("#mw-content-text > .mw-parser-output > h3"), document.querySelector("table.navbox")];
        h3s.slice(0, -1).forEach((section, index) => {
            const nextSection = h3s[index + 1];

            const userlist = [];
            for (let ele = section.nextElementSibling; ele && ele !== nextSection; ele = ele.nextElementSibling) {
                const elements = ele.querySelectorAll("li:not(:has( small.checkuser-show)) > a");
                const usernames = Array.from(elements)
                    .map(getUserNameFromLink)
                    .filter((username) => username);
                userlist.push(...usernames);
            }

            const $bar = $(section.getElementsByClassName("mw-editsection")[0]);
            const $divider = $('<span class="mw-editsection-divider"> | </span>');
            const $copyButton = $(`<a class="section-username-list" title="${wgULS(`共${userlist.length}个用户名`, `共${userlist.length}個使用者名稱`)}">${message.copyUserlist}</a>`);
            $bar.find(".mw-editsection-bracket").first().after($divider).after($copyButton);

            let clickId = 0;
            $copyButton.on("click", async () => {
                const currentClickId = ++clickId;
                try {
                    await navigator.clipboard.writeText(userlist.join("\n"));
                    if (currentClickId === clickId) {
                        $copyButton.text(message.copiedList);
                    }
                } catch (e) {
                    console.error("copyUserlist", e);
                    if (currentClickId === clickId) {
                        $copyButton.text(message.copyFailed);
                    }
                } finally {
                    if (currentClickId === clickId) {
                        setTimeout(() => {
                            if (currentClickId === clickId) {
                                $copyButton.text(message.copyUserlist);
                            }
                        }, 2000);
                    }
                }
            });
        });
    };

    const wgArticleId = mw.config.get("wgArticleId");
    const wgIsArticle = mw.config.get("wgIsArticle");
    // 一键复制用户名
    if (wgArticleId === 325714 && wgIsArticle) {
        copyUsername();
        copyUserlist();
    }
})();
