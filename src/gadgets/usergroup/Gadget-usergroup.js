"use strict";
(async () => {
    await $.ready;
    const localObjectStorage = new LocalObjectStorage("usergroup", { expires: [30, "minutes"] });
    // 以下为需要获取的用户组的列表，按从前往后顺序排序
    // 第二个元素为默认颜色，可用关键字、rgba等；第三个元素（可选）为深色模式颜色。
    const groups = [
        ["staff", "#198754", "#2da16d"],
        ["bureaucrat", "#6610f2", "#b99aff"],
        ["checkuser", "#673ab7", "#a99bfa"],
        ["suppress", "#9c27b0", "#e0a0ee"],
        ["sysop", "#ec407a", "#ed5182"],
        ["interface-admin", "#f55b42"],
        ["patroller", "#f77f38"],
        ["honoredmaintainer", "#febd45"],
        ["techeditor", "#3f51b5", "#7486df"],
        ["file-maintainer", "#039be5"],
        ["bot", "#1e88e5", "#3394e9"],
        ["flood", "#1e88e5", "#3394e9"],
        ["ipblock-exempt", "#29b6f6"],
        ["extendedconfirmed", "#57c2c3"],
        ["manually-confirmed", "#009688", "#18a798"],
        ["goodeditor", "#1aa179"],
        ["special-contributor", "#595c5f", "#8b9096"],
    ].reverse();
    // 仅初始化默认标识；保留 .markrights-用户组::after，供个人 CSS 覆盖。
    const groupStr = {
        bureaucrat: "行",
        checkuser: "查",
        suppress: wgULS("监", "監"),
        sysop: "管",
        patroller: wgULS("维", "維"),
        bot: wgULS("机", "機"),
        flood: wgULS("机", "機"),
        goodeditor: wgULS("优", "優"),
        honoredmaintainer: wgULS("荣", "榮"),
        "file-maintainer": wgULS("档", "檔"),
        "interface-admin": wgULS("界", "介"),
        techeditor: "技",
        "ipblock-exempt": "免",
        "manually-confirmed": "手",
        extendedconfirmed: "延",
        staff: wgULS("职", "職"),
        "special-contributor": "特",
    };
    const groupsKey = groups.map(([group]) => group);
    const wgUserName = mw.config.get("wgUserName");
    let cache;
    const api = new mw.Api();
    const eol = Symbol();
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
                // 封禁标记与用户组可独立加载，保持封禁标记位于组徽标之前。
                const anchor = ele.nextElementSibling?.classList.contains("detailedBlockInfo") ? ele.nextElementSibling : ele;
                anchor.after(badges);
            }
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
    for (const [group, color, darkColor] of groups) {
        const selector = `.markrights-${group}`;
        style.push(`${selector} { color: ${color}; }`);
        if (darkColor) {
            style.push(`:where(html.dark, html.skin-theme-clientpref-night) ${selector} { color: ${darkColor}; }`);
            style.push(`@media (prefers-color-scheme: dark) { :where(html.skin-theme-clientpref-os) ${selector} { color: ${darkColor}; } }`);
        }
    }
    for (const [group, str] of Object.entries(groupStr)) {
        style.push(`html .markrights-${group}::after { content: "${str}"; }`);
    }
    mw.loader.addStyleTag(style.join("\n"));
})();
