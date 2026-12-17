"use strict";
(async () => {
    await $.ready;
    const localObjectStorage = new LocalObjectStorage("usergroup", { expires: [30, "minutes"] });
    // 以下为需要获取的用户组的列表，按从前往后顺序排序
    // 每个数组第二个元素为颜色，可用关键字、rgba等，参见 [[MediaWiki:Gadget-usergroup.js/color]]
    const groups = [
        ["staff", "#198754"],
        ["bureaucrat", "#6610f2"],
        ["checkuser", "#673ab7"],
        ["suppress", "#9c27b0"],
        ["sysop", "#ec407a"],
        ["interface-admin", "#f55b42"],
        ["patroller", "#f77f38"],
        ["honoredmaintainer", "#febd45"],
        ["techeditor", "#3f51b5"],
        ["file-maintainer", "#039be5"],
        ["bot", "#1e88e5"],
        ["flood", "#1e88e5"],
        ["ipblock-exempt", "#29b6f6"],
        ["extendedconfirmed", "#57c2c3"],
        ["manually-confirmed", "#009688"],
        ["goodeditor", "#1aa179"],
        ["special-contributor", "#595c5f"],
    ].reverse();
    // 以下为上方用户组需要显示的文字列表，每个用户组需至少指定`zh`一种语言变种用以fallback，
    // 语言变种名称请使用**全小写**
    const groupStr = {
        bureaucrat: {
            zh: "行",
        },
        checkuser: {
            zh: "查",
        },
        suppress: {
            zh: "监",
            "zh-hant": "監",
            "zh-tw": "監",
            "zh-hk": "監",
        },
        sysop: {
            zh: "管",
        },
        patroller: {
            zh: "维",
            "zh-hant": "維",
            "zh-tw": "維",
            "zh-hk": "維",
        },
        bot: {
            zh: "机",
            "zh-hant": "機",
            "zh-tw": "機",
            "zh-hk": "機",
        },
        flood: {
            zh: "机",
            "zh-hant": "機",
            "zh-tw": "機",
            "zh-hk": "機",
        },
        goodeditor: {
            zh: "优",
            "zh-hant": "優",
            "zh-tw": "優",
            "zh-hk": "優",
        },
        honoredmaintainer: {
            zh: "荣",
            "zh-hant": "榮",
            "zh-tw": "榮",
            "zh-hk": "榮",
        },
        "file-maintainer": {
            zh: "档",
            "zh-hant": "檔",
            "zh-tw": "檔",
            "zh-hk": "檔",
        },
        "interface-admin": {
            zh: "界",
            "zh-hant": "介",
            "zh-tw": "介",
            "zh-hk": "介",
        },
        techeditor: {
            zh: "技",
        },
        "ipblock-exempt": {
            zh: "免",
        },
        "manually-confirmed": {
            zh: "手",
        },
        extendedconfirmed: {
            zh: "延",
        },
        staff: {
            zh: "职",
            "zh-hant": "職",
            "zh-tw": "職",
            "zh-hk": "職",
        },
        "special-contributor": {
            zh: "特",
        },
    };
    const groupsKey = groups.map(([group]) => group);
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
    let cache;
    const api = new mw.Api();
    const eol = Symbol();
    const toLocalTimeZoneString = (date = new Date()) => `${date.getFullYear()}/${libPrefixNumber(date.getMonth() + 1)}/${libPrefixNumber(date.getDate())} ${libPrefixNumber(date.getHours())}:${libPrefixNumber(date.getMinutes())}:${libPrefixNumber(date.getSeconds())}.${libPrefixNumber(date.getMilliseconds(), 3)}`;
    let loadMessagesPromise = Promise.resolve(true);
    try {
        cache = localObjectStorage.getItem("cache");
        if (!cache || !cache.groups) {
            throw new Error();
        } else {
            for (const i of groupsKey) {
                if (!Array.isArray(cache.groups[i])) {
                    throw new Error();
                }
            }
        }
    } catch {
        const result = new Map(groupsKey.map((name) => [name, new Set()]));
        let aufrom = undefined;
        while (aufrom !== eol) {
            const _result = await api.post({
                action: "query",
                assertuser: wgUserName,
                list: "allusers",
                augroup: groupsKey.join("|"),
                aulimit: "max",
                auprop: "groups",
                aufrom,
            });
            if (_result.continue) {
                aufrom = _result.continue.aufrom;
            } else {
                aufrom = eol;
            }
            _result.query.allusers.forEach(({
                name,
                groups,
            }) => {
                groups.forEach((group) => {
                    result.get(group)?.add(name);
                });
            });
        }
        cache = {
            groups: Object.fromEntries(Array.from(result, ([group, names]) => [group, [...names]])),
        };
        localObjectStorage.setItem("cache", cache);
    }
    const blockCache = localObjectStorage.getItem("blockCache", {});
    const now = Date.now();
    for (const [username, { timestamp, isBlocked }] of Object.entries(blockCache)) {
        if (typeof username !== "string" || typeof timestamp !== "number" || typeof isBlocked !== "boolean" || now - timestamp > 30 * 60 * 1000) {
            Reflect.deleteProperty(blockCache, username);
        }
    }
    localObjectStorage.setItem("blockCache", blockCache);
    const usernameToGroups = new Map();
    for (const group of groupsKey) {
        for (const name of cache.groups[group]) {
            if (!usernameToGroups.has(name)) {
                usernameToGroups.set(name, []);
            }
            usernameToGroups.get(name).push(group);
        }
    }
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
     * 后续所有 `wikipage.content` / `anntools.usergroup` 钩子都会被静默丢弃。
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
        const elements = querySelectorAll("a.mw-userlink:not(.markrights), .userlink > a:not(.markrights)");
        for (let _i = 0; _i < elements.length; _i++) {
            if (_i > 0 && _i % 50 === 0) {
                await yieldToMainThread();
            }
            const ele = elements[_i];
            if (!ele.isConnected || ele.closest(".navbox")) {
                continue;
            }
            ele.classList.add("markrights");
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
                continue;
            }
            ele.dataset.username = username;
            const userGroups = usernameToGroups.get(username);
            if (userGroups) {
                const badges = document.createDocumentFragment();
                for (const group of userGroups) {
                    const sup = document.createElement("sup");
                    sup.classList.add(`markrights-${group}`);
                    badges.prepend(sup);
                }
                ele.after(badges);
            }
            if (!ele.classList.contains("markBlockInfo")) {
                const blockInfo = blockCache[username];
                if (blockInfo?.timestamp) {
                    markBlocked(ele, blockInfo);
                } else {
                    ele.classList.add("unknownBlockInfo");
                }
            }
        }
        // 收集本次及此前因查询失败仍待查的用户；只重试封禁状态，不重复插入用户组徽标。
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
                    mw.log.warn("usergroup: 无法查询用户封禁状态", error);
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
                mw.log.warn("usergroup: 无法更新用户标识", error);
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
    mw.hook("anntools.usergroup").add(guardedHook);
    if (document.readyState !== "complete") {
        $(window).on("load", guardedHook);
    }
    const style = ["sup[class^=markrights-]+sup[class^=markrights-] { margin-left: 2px; }"];
    for (const [group, color] of groups) {
        style.push(`.markrights-${group} { color: ${color}; }`);
    }
    for (const [group, strList] of Object.entries(groupStr)) {
        style.push(`html .markrights-${group}::after { content: "${strList.zh}"; }`);
        for (const [lang, str] of Object.entries(strList)) {
            style.push(`html[lang=${lang.toLowerCase()} i] .markrights-${group}::after { content: "${str}"; }`);
        }
    }
    mw.loader.addStyleTag(style.join("\n"));
})();
