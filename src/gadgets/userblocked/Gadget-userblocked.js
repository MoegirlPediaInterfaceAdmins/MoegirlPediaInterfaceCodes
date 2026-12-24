"use strict";
(async () => {
    await $.ready;
    // 用户可在 common.js 中配置；未配置时保留原封禁徽标和扫描范围。
    const strikeMode = window.userBlockedStrike === true;
    const markUserTalk = window.userBlockedMarkUserTalk === true;
    const markContributions = window.userBlockedMarkContributions === true;
    const scanExtraLinks = strikeMode || markUserTalk || markContributions;
    const localObjectStorage = new LocalObjectStorage("userblocked", { expires: [30, "minutes"] });
    const blockLogFlags = [
        ...[
            "anononly",
            "nocreate",
            "noemail",
            "nousertalk",
            "hiddenname",
        ].map((k) => [k, `block-log-flags-${k}`]),
        ...[
            "autoblock",
        ].map((k) => [k, `apihelp-block-param-${k}`]),
    ];
    const actionsMap = {
        upload: wgULS("上传文件（包括覆盖文件）", "上傳檔案（包括覆蓋檔案）"),
        move: wgULS("移动页面及文件", "移動頁面及檔案"),
        create: wgULS("创建新页面及上传新文件", "建立新頁面及上傳新檔案"),
        thanks: wgULS("发送感谢", "傳送感謝"),
    };
    const { libLocalizedNamespaces, wgUserName, wgNamespaceIds, wgArticlePath, wgScript } = mw.config.get(["libLocalizedNamespaces", "wgUserName", "wgNamespaceIds", "wgArticlePath", "wgScript"]);
    const api = new mw.Api();
    const eol = Symbol();
    const toLocalTimeZoneString = (date = new Date()) => `${date.getFullYear()}/${libPrefixNumber(date.getMonth() + 1)}/${libPrefixNumber(date.getDate())} ${libPrefixNumber(date.getHours())}:${libPrefixNumber(date.getMinutes())}:${libPrefixNumber(date.getSeconds())}.${libPrefixNumber(date.getMilliseconds(), 3)}`;
    let loadMessagesPromise = Promise.resolve(true);
    const blockCache = localObjectStorage.getItem("blockCache", {});
    const now = Date.now();
    for (const [username, { timestamp, isBlocked, isPartial, isIndefinite }] of Object.entries(blockCache)) {
        if (typeof username !== "string" || typeof timestamp !== "number" || typeof isBlocked !== "boolean" || now - timestamp > 30 * 60 * 1000 || strikeMode && isBlocked && !isPartial && typeof isIndefinite !== "boolean") {
            Reflect.deleteProperty(blockCache, username);
        }
    }
    localObjectStorage.setItem("blockCache", blockCache);
    /**
     * @type { <E extends Element = HTMLElement>(selectors: string) => E[] }
     */
    const querySelectorAll = (selector) => [...document.querySelectorAll(selector)];
    if (strikeMode) {
        mw.loader.addStyleTag([
            "a.user-blocked-temp { opacity: .7; text-decoration-line: line-through; }",
            "a.user-blocked-indef { opacity: .4; font-style: italic; text-decoration-line: line-through; }",
            "a.user-blocked-partial { text-decoration: underline dotted; }",
        ].join("\n"));
    }
    const markBlocked = (ele, blockInfo) => {
        ele.classList.add("markBlockInfo");
        ele.classList.remove("unknownBlockInfo");
        if (blockInfo.isBlocked) {
            if (strikeMode) {
                const className = blockInfo.isPartial ? "user-blocked-partial" : blockInfo.isIndefinite ? "user-blocked-indef" : "user-blocked-temp";
                ele.classList.add(className);
                ele.title = [ele.title, blockInfo.info].filter(Boolean).join("\n");
                return;
            }
            ele.style.textDecoration = blockInfo.isPartial ? "underline dotted" : "underline wavy";
            const sup = document.createElement("sup");
            sup.classList.add("detailedBlockInfo");
            sup.title = blockInfo.info;
            sup.textContent = blockInfo.isPartial ? "[限+]" : "[封+]";
            ele.after(sup);
        }
    };
    /**
     * 让出主线程，供下方长循环分片执行。
     *
     * Safari 至今未实现 `scheduler.yield()`（截至 Safari 26.6 仍为 unsupported），
     * 此前依赖 `ext.gadget.libPolyfill` 的 scheduler 条目兜底，而该机制已整体移除，
     * 故此处自带 MessageChannel 兜底；原生实现存在时仍优先使用，以保留任务优先级语义。
     * 注意：本函数若抛错会让调用方的 `guardedHook` 永久卡在 pending 状态，
     * 后续所有 `wikipage.content` / `moegirl.userblocked` 钩子都会被静默丢弃。
     */
    const yieldToMainThread = Reflect.has(globalThis, "scheduler") && Reflect.has(globalThis.scheduler, "yield")
        ? () => globalThis.scheduler.yield()
        : (() => {
            const channel = new MessageChannel();
            return () => new Promise((resolve) => {
                channel.port1.onmessage = resolve;
                channel.port2.postMessage(null);
            });
        })();
    // 额外链接只在用户开启对应配置时扫描；不读取站外或用户子页面。
    const userNamespaces = new Map(wgNamespaceIds ? Object.entries(wgNamespaceIds) : [["user", 2], ["user_talk", 3], ["special", -1]]);
    const namespaceId = (prefix) => userNamespaces.get(prefix.toLowerCase().replace(/ /g, "_"));
    const contributionsAliases = new Set(["contributions", "contribs", "用户贡献", "用戶貢獻", "使用者贡献", "使用者貢獻"]);
    const [articlePrefix, articleSuffix = ""] = (wgArticlePath ?? "/$1").split("$1");
    const getExtraUsername = (url) => {
        if (url.origin !== location.origin) {
            return "";
        }
        let title = url.pathname === (wgScript ?? "/index.php") ? url.searchParams.get("title") : null;
        if (title === null) {
            if (!url.pathname.startsWith(articlePrefix) || !url.pathname.endsWith(articleSuffix)) {
                return "";
            }
            title = decodeURIComponent(url.pathname.slice(articlePrefix.length, articleSuffix.length > 0 ? -articleSuffix.length : undefined));
        }
        const match = /^([^:]+):(.+)$/.exec(title.replace(/_/g, " "));
        if (!match) {
            return "";
        }
        const [, namespace, rest] = match;
        const ns = namespaceId(namespace);
        let name = "";
        if (ns === 2 || ns === 3 && markUserTalk) {
            name = rest;
        } else if (ns === -1 && markContributions) {
            const slash = rest.indexOf("/");
            if (slash !== -1 && contributionsAliases.has(rest.slice(0, slash).toLowerCase())) {
                name = rest.slice(slash + 1);
            } else if (contributionsAliases.has(rest.toLowerCase())) {
                name = url.searchParams.get("target") ?? "";
            }
        }
        name = name.replace(/_/g, " ").trim();
        // 无论贡献页还是用户页，都仅查询用户本身；不处理子页面、示例等无实际用户意义的链接。
        if (!name || name.includes("/") || ["示例用户", "Example"].includes(name)) {
            return "";
        }
        return mw.util.isIPv6Address(name) ? name.toUpperCase() : name;
    };
    const ignoredLinks = new WeakSet();
    const hook = async () => {
        /** @type {Map<string, string>} */
        const usernamesByHref = new Map();
        const defaultSelector = "a.mw-userlink:not(.markBlockInfo), .userlink > a:not(.markBlockInfo)";
        const elements = querySelectorAll(scanExtraLinks ? `${defaultSelector}, #mw-content-text a:not(.markBlockInfo), #ca-nstab-user a:not(.markBlockInfo)` : defaultSelector);
        for (let _i = 0; _i < elements.length; _i++) {
            if (_i > 0 && _i % 50 === 0) {
                await yieldToMainThread();
            }
            const ele = elements[_i];
            if (ignoredLinks.has(ele) || !ele.isConnected || ele.closest(".navbox") || scanExtraLinks && ele.closest(".comment, .mw-history-undo, .mw-rollback-link, .mw-changeslist-date")) {
                continue;
            }
            const href = ele.href;
            let username = usernamesByHref.get(href);
            if (username === undefined) {
                try {
                    const url = new URL(href, location.origin);
                    if (scanExtraLinks) {
                        username = getExtraUsername(url);
                    } else {
                        const pathname = decodeURIComponent(url.pathname);
                        const title = url.searchParams.get("title");
                        const match = /^\/User:([^/=%]+)/.exec(pathname) || /^User:([^/=%]+)/.exec(title || "");
                        username = match ? match[1].replace(/_/g, " ") : "";
                    }
                } catch {
                    // 单个链接的地址或编码无效，不影响同一批次的其他用户。
                    username = "";
                }
                usernamesByHref.set(href, username);
            }
            if (!username) {
                if (scanExtraLinks) {
                    ignoredLinks.add(ele);
                } else {
                    ele.classList.add("markBlockInfo");
                }
                continue;
            }
            ele.dataset.username = username;
            const blockInfo = blockCache[username];
            if (blockInfo?.timestamp) {
                markBlocked(ele, blockInfo);
            } else {
                ele.classList.add("unknownBlockInfo");
            }
        }
        // 收集本次及此前因查询失败仍待查的用户；只重试封禁状态。
        const unknownUsernames = new Set();
        for (const ele of querySelectorAll(".unknownBlockInfo")) {
            if (!ele.isConnected || ele.closest(".navbox")) {
                continue;
            }
            const username = ele.dataset.username;
            if (username && !blockCache[username]?.timestamp) {
                unknownUsernames.add(username);
            }
        }
        if (unknownUsernames.size > 0) {
            const messages = blockLogFlags.map(([_, msg]) => msg);
            loadMessagesPromise = api.loadMessagesIfMissing(messages);
            const hasApihighlimits = (await mw.user.getRights()).includes("apihighlimits");
            const singleRequestLimit = hasApihighlimits ? 500 : 50;
            const targets = [...unknownUsernames.values()];
            for (let i = 0, l = Math.ceil(targets.length / singleRequestLimit); i < l; i++) {
                let bkcontinue = undefined;
                const target = targets.slice(i * singleRequestLimit, (i + 1) * singleRequestLimit);
                const blockedUserName = new Set();
                const pendingEntries = new Map();
                const now = Date.now();
                try {
                    while (bkcontinue !== eol) {
                        const _result = await api.post({
                            action: "query",
                            assertuser: wgUserName,
                            list: "blocks",
                            bkusers: target,
                            bklimit: "max",
                            bkprop: "id|user|by|timestamp|expiry|reason|flags|restrictions",
                            bkcontinue,
                        });
                        if (_result.continue) {
                            bkcontinue = _result.continue.bkcontinue;
                        } else {
                            bkcontinue = eol;
                        }
                        for (const blockInfo of _result.query.blocks) {
                            blockedUserName.add(blockInfo.user);
                            const isPartial = blockInfo.restrictions && Object.keys(blockInfo.restrictions).length > 0;
                            let info = `${blockInfo.id} - \n    被U:${blockInfo.by}${wgULS("封禁", "封鎖")}于${toLocalTimeZoneString(new Date(blockInfo.timestamp))}，`;
                            const isIndefinite = !moment(blockInfo.expiry).isValid();
                            if (!isIndefinite) {
                                info += `${wgULS("持续", "持續")}至${toLocalTimeZoneString(new Date(blockInfo.expiry))}`;
                            } else {
                                info += wgULS("持续时间为无限期", "持續時間為不限期");
                            }
                            info += `\n    ${wgULS("封禁类型", "封鎖類型")}：${isPartial ? wgULS("部分封禁", "部分封鎖") : wgULS("全站封禁", "全站封鎖")}`;
                            if (blockInfo.restrictions) {
                                const restrictions = [];
                                if (blockInfo.restrictions.pages) {
                                    blockInfo.restrictions.pages.forEach((pages) => {
                                        restrictions.push(`${wgULS("页面", "頁面")}：${pages.title}`);
                                    });
                                }
                                if (blockInfo.restrictions.namespaces) {
                                    blockInfo.restrictions.namespaces.forEach((ns) => {
                                        restrictions.push(`${wgULS("命名空间", "命名空間")}：${Number(ns) === 0 ? mw.msg("blanknamespace") : libLocalizedNamespaces[ns] ?? ns}`);
                                    });
                                }
                                if (blockInfo.restrictions.actions) {
                                    blockInfo.restrictions.actions.forEach((action) => {
                                        restrictions.push(`操作限制：${actionsMap[action] || action}`);
                                    });
                                }
                                if (restrictions.length > 0) {
                                    info += `\n    ${wgULS("限制范围", "限制範圍")}：${restrictions.join("；")}`;
                                }
                            }
                            info += `\n    ${wgULS("额外限制", "額外限制")}：`;
                            if (!Reflect.has(blockInfo, "allowusertalk")) {
                                blockInfo.nousertalk = true;
                            }
                            const flags = [];
                            await loadMessagesPromise;
                            for (const [flag, commentKey] of blockLogFlags) {
                                if (Reflect.has(blockInfo, flag)) {
                                    flags.push(mw.msg(commentKey));
                                }
                            }
                            if (flags.length === 0) {
                                flags.push(wgULS("（无）", "（無）"));
                            }
                            info += flags.join("、");
                            info += `\n    ${wgULS("理由", "理由")}：${blockInfo.reason}`;
                            pendingEntries.set(blockInfo.user, {
                                timestamp: now,
                                isBlocked: true,
                                isPartial,
                                isIndefinite,
                                info,
                            });
                        }
                    }
                } catch (error) {
                    // 失败的批次不写入任何结论，保留 unknownBlockInfo 供下次内容渲染重试。
                    mw.log.warn("userblocked: 无法查询用户封禁状态", error);
                    continue;
                }
                for (const [username, blockInfo] of pendingEntries) {
                    blockCache[username] = blockInfo;
                }
                for (const username of target.filter((username) => !blockedUserName.has(username))) {
                    blockCache[username] = {
                        timestamp: now,
                        isBlocked: false,
                    };
                }
            }
            for (const [index, ele] of querySelectorAll(".unknownBlockInfo").entries()) {
                if (index > 0 && index % 50 === 0) {
                    await yieldToMainThread();
                }
                if (!ele.isConnected) {
                    continue;
                }
                const { username } = ele.dataset;
                const blockInfo = blockCache[username];
                if (blockInfo?.timestamp) {
                    markBlocked(ele, blockInfo);
                }
            }
            localObjectStorage.setItem("blockCache", blockCache);
        }
    };
    let running = false;
    let hookPending = false;
    const drainHooks = async () => {
        do {
            hookPending = false;
            try {
                await hook();
            } catch (error) {
                mw.log.warn("userblocked: 无法更新用户标识", error);
            }
            // 处理期间多次触发只合并成一次补跑。
        } while (hookPending);
        running = false;
    };
    const guardedHook = () => {
        hookPending = true;
        if (!running) {
            running = true;
            void drainHooks();
        }
    };
    guardedHook();
    mw.hook("wikipage.content").add(guardedHook);
    mw.hook("moegirl.userblocked").add(guardedHook);
    if (document.readyState !== "complete") {
        $(window).on("load", guardedHook);
    }
})();
