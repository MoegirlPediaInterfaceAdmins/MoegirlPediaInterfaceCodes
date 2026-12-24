"use strict";
(async () => {
    await $.ready;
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
    const { libLocalizedNamespaces, wgUserName } = mw.config.get(["libLocalizedNamespaces", "wgUserName"]);
    const api = new mw.Api();
    const eol = Symbol();
    const toLocalTimeZoneString = (date = new Date()) => `${date.getFullYear()}/${libPrefixNumber(date.getMonth() + 1)}/${libPrefixNumber(date.getDate())} ${libPrefixNumber(date.getHours())}:${libPrefixNumber(date.getMinutes())}:${libPrefixNumber(date.getSeconds())}.${libPrefixNumber(date.getMilliseconds(), 3)}`;
    let loadMessagesPromise = Promise.resolve(true);
    const blockCache = localObjectStorage.getItem("blockCache", {});
    const now = Date.now();
    for (const [username, { timestamp, isBlocked }] of Object.entries(blockCache)) {
        if (typeof username !== "string" || typeof timestamp !== "number" || typeof isBlocked !== "boolean" || now - timestamp > 30 * 60 * 1000) {
            Reflect.deleteProperty(blockCache, username);
        }
    }
    localObjectStorage.setItem("blockCache", blockCache);
    /**
     * @type { <E extends Element = HTMLElement>(selectors: string) => E[] }
     */
    const querySelectorAll = (selector) => [...document.querySelectorAll(selector)];
    const markBlocked = (ele, blockInfo) => {
        ele.classList.add("markBlockInfo");
        ele.classList.remove("unknownBlockInfo");
        if (blockInfo.isBlocked) {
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
     * 后续所有 `wikipage.content` / `anntools.userblocked` 钩子都会被静默丢弃。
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
    const hook = async () => {
        /** @type {Map<string, string>} */
        const usernamesByHref = new Map();
        const elements = querySelectorAll("a.mw-userlink:not(.markBlockInfo), .userlink > a:not(.markBlockInfo)");
        for (let _i = 0; _i < elements.length; _i++) {
            if (_i > 0 && _i % 50 === 0) {
                await yieldToMainThread();
            }
            const ele = elements[_i];
            if (!ele.isConnected || ele.closest(".navbox")) {
                continue;
            }
            const href = ele.href;
            let username = usernamesByHref.get(href);
            if (username === undefined) {
                try {
                    const url = new URL(href, location.origin);
                    const pathname = decodeURIComponent(url.pathname);
                    const title = url.searchParams.get("title");
                    const match = /^\/User:([^/=%]+)/.exec(pathname) || /^User:([^/=%]+)/.exec(title || "");
                    username = match ? match[1].replace(/_/g, " ") : "";
                } catch {
                    // 单个链接的地址或编码无效，不影响同一批次的其他用户。
                    username = "";
                }
                usernamesByHref.set(href, username);
            }
            if (!username) {
                ele.classList.add("markBlockInfo");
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
                            if (moment(blockInfo.expiry).isValid()) {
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
    mw.hook("anntools.userblocked").add(guardedHook);
    // 兼容原来用于动态用户链接刷新的钩子。
    mw.hook("anntools.usergroup").add(guardedHook);
    if (document.readyState !== "complete") {
        $(window).on("load", guardedHook);
    }
})();
