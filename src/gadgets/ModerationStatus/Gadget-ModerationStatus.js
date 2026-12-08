"use strict";

(async () => {
    if (!["Recentchanges", "Watchlist", "Recentchangeslinked", "Contributions"].includes(mw.config.get("wgCanonicalSpecialPageName"))) {
        return;
    }

    /** 审核状态本地存储，用来记录审核状态为1/2的更改 */
    const statusStorage = new LocalObjectStorage("moderationStatus");
    const api = new mw.Api();
    const isUnlimited = mw.config.get("wgUserGroups").some((right) => ["bot", "flood", "sysop", "staff"].includes(right));

    const pendingIcon = '<i class="mod-icon" title="Pending"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 512" fill="#666" width="1em"><path d="M320 400c-75.85 0-137.25-58.71-142.9-133.11L72.2 185.82c-13.79 17.3-26.48 35.59-36.72 55.59a32.35 32.35 0 0 0 0 29.19C89.71 376.41 197.07 448 320 448c26.91 0 52.87-4 77.89-10.46L346 397.39a144.13 144.13 0 0 1-26 2.61zm313.82 58.1l-110.55-85.44a331.25 331.25 0 0 0 81.25-102.07 32.35 32.35 0 0 0 0-29.19C550.29 135.59 442.93 64 320 64a308.15 308.15 0 0 0-147.32 37.7L45.46 3.37A16 16 0 0 0 23 6.18L3.37 31.45A16 16 0 0 0 6.18 53.9l588.36 454.73a16 16 0 0 0 22.46-2.81l19.64-25.27a16 16 0 0 0-2.82-22.45zm-183.72-142l-39.3-30.38A94.75 94.75 0 0 0 416 256a94.76 94.76 0 0 0-121.31-92.21A47.65 47.65 0 0 1 304 192a46.64 46.64 0 0 1-1.54 10l-73.61-56.89A142.31 142.31 0 0 1 320 112a143.92 143.92 0 0 1 144 144c0 21.63-5.29 41.79-13.9 60.11z"></path></svg></i>';
    const approvedIcon = '<i class="mod-icon" title="Approved"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="#28a745" width="1em"><path d="M104 224H24c-13.3 0-24 10.7-24 24v240c0 13.3 10.7 24 24 24h80c13.3 0 24-10.7 24-24V248c0-13.3-10.7-24-24-24zM64 472c-13.3 0-24-10.7-24-24s10.7-24 24-24 24 10.7 24 24-10.7 24-24 24zM384 81.5c0 42.4-26 66.2-33.3 94.5h101.7c33.4 0 59.4 27.7 59.6 58.1 .1 17.9-7.5 37.2-19.4 49.2l-.1 .1c9.8 23.3 8.2 56-9.3 79.5 8.7 25.9-.1 57.7-16.4 74.8 4.3 17.6 2.2 32.6-6.1 44.6C440.2 511.6 389.6 512 346.8 512l-2.8 0c-48.3 0-87.8-17.6-119.6-31.7-16-7.1-36.8-15.9-52.7-16.2-6.5-.1-11.8-5.5-11.8-12v-213.8c0-3.2 1.3-6.3 3.6-8.5 39.6-39.1 56.6-80.6 89.1-113.1 14.8-14.8 20.2-37.2 25.4-58.9C282.5 39.3 291.8 0 312 0c24 0 72 8 72 81.5z"></path></svg></i>';
    const rejectedIcon = '<i class="mod-icon" title="Rejected"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="#dc3545" width="1em"><path d="M0 56v240c0 13.3 10.7 24 24 24h80c13.3 0 24-10.7 24-24V56c0-13.3-10.7-24-24-24H24C10.7 32 0 42.7 0 56zm40 200c0-13.3 10.7-24 24-24s24 10.7 24 24-10.7 24-24 24-24-10.7-24-24zm272 256c-20.2 0-29.5-39.3-33.9-57.8-5.2-21.7-10.6-44.1-25.4-58.9-32.5-32.5-49.5-74-89.1-113.1a12 12 0 0 1 -3.6-8.5V59.9c0-6.5 5.2-11.9 11.8-12 15.8-.3 36.7-9.1 52.7-16.2C256.2 17.6 295.7 0 344 0h2.8c42.8 0 93.4 .4 113.8 29.7 8.4 12.1 10.4 27 6.1 44.6 16.3 17.1 25.1 48.9 16.4 74.8 17.5 23.4 19.1 56.1 9.3 79.5l.1 .1c11.9 11.9 19.5 31.3 19.4 49.2-.2 30.4-26.2 58.1-59.6 58.1H350.7C358 364.3 384 388.1 384 430.5 384 504 336 512 312 512z"></path></svg></i>';

    /** 审核结果图标HTML */
    const modIcons = {
        0: pendingIcon,
        1: approvedIcon,
        2: rejectedIcon,
        3: pendingIcon,
        4: pendingIcon,
    };

    const wgCanonicalSpecialPageName = mw.config.get("wgCanonicalSpecialPageName");

    if (wgCanonicalSpecialPageName !== "Contributions") {
        const selector = ".mw-changeslist-line[data-mw-revid]";
        // 沿用现有行数和请求批次上限，避免过多请求触发防火墙。
        const maxRows = isUnlimited ? 500 : 150;
        const batchSize = isUnlimited ? 500 : 50;
        const requestTimeout = 15 * 1000;
        const maxAttempts = 3;
        const retryDelay = 1000;
        const statusCache = statusStorage.getItem(wgCanonicalSpecialPageName, []);
        const settled = new Map(statusCache.map(({ revid, status }) => [Number(revid), status]));
        const unavailable = new Set();
        const decorated = new WeakMap();
        const icons = new Map();
        let visibleRows = [];
        let loading = false;

        const removeStaleStatus = (row, revid) => {
            const previous = decorated.get(row);
            if (previous && previous.revid !== revid) {
                previous.$icons.remove();
                decorated.delete(row);
            }
        };

        const showStatus = (row, revid, status) => {
            if (!row.isConnected || Number(row.dataset.mwRevid) !== revid || typeof modIcons[status] !== "string") {
                return;
            }
            removeStaleStatus(row, revid);
            if (decorated.has(row)) {
                return;
            }
            if (!icons.has(status)) {
                icons.set(status, $(modIcons[status]));
            }
            const $icon = icons.get(status);
            const $row = $(row);
            let $placed;
            if (row.tagName === "TABLE") {
                $placed = $icon.clone().prependTo($row.find(".mw-changeslist-line-inner"));
            } else {
                $placed = row.tagName === "TR"
                    ? $icon.clone().insertBefore($row.find(".mw-enhanced-rc-time"))
                    : $icon.clone().prependTo($row);
                if (row.classList.contains("mw-collapsible")) {
                    $placed = $placed.add($icon.clone().prependTo($row.find(".mw-changeslist-line-inner")));
                }
            }
            // 记录本工具实际插入的节点，不动页面或其他脚本的图标。
            decorated.set(row, { revid, $icons: $placed });
        };

        const fetchBatch = async (ids, rows, missing, fresh) => {
            const pending = new Set(ids);
            let lastError;
            for (let attempt = 0; attempt < maxAttempts; attempt++) {
                if (attempt > 0) {
                    await new Promise((resolve) => {
                        window.setTimeout(resolve, retryDelay * 2 ** (attempt - 1));
                    });
                    // 筛选条件变化后，不重试已离开列表的版本。
                    const visibleIds = new Set(visibleRows
                        .filter(({ row, revid }) => row.isConnected && Number(row.dataset.mwRevid) === revid)
                        .map(({ revid }) => revid));
                    for (const revid of pending) {
                        if (!visibleIds.has(revid)) {
                            pending.delete(revid);
                        }
                    }
                    if (!pending.size) {
                        return;
                    }
                }

                lastError = undefined;
                try {
                    const { query } = await api.post({
                        action: "query",
                        format: "json",
                        prop: "revisions",
                        revids: [...pending],
                        rvprop: "ids",
                    }, { timeout: requestTimeout });
                    // API 明确判定不存在的修订，不再重试。
                    for (const id of Object.keys(query?.badrevids ?? {})) {
                        const revid = Number(id);
                        if (pending.delete(revid)) {
                            unavailable.add(revid);
                        }
                    }
                    for (const { revisions = [] } of Object.values(query?.pages ?? {})) {
                        for (const { revid: id, moderation } of revisions) {
                            const revid = Number(id);
                            if (!pending.delete(revid)) {
                                continue;
                            }
                            const status = moderation?.status_code;
                            if (typeof modIcons[status] !== "string") {
                                unavailable.add(revid);
                                continue;
                            }
                            fresh.set(revid, status);
                            if (status === 1 || status === 2) {
                                settled.set(revid, status);
                            }
                            // 过期快照不改 DOM，新一轮可复用已取到的结果。
                            if (rows === visibleRows) {
                                for (const row of missing.get(revid) ?? []) {
                                    showStatus(row, revid, status);
                                }
                            }
                        }
                    }
                } catch (error) {
                    lastError = error;
                }
                if (!pending.size) {
                    return;
                }
            }
            mw.log.warn(`ModerationStatus: ${pending.size} 个修订在 ${maxAttempts} 次查询后仍没有审核状态`, lastError);
        };

        const fetchStatuses = async () => {
            // 临时状态只在重叠刷新期间复用，不写入长期缓存。
            const fresh = new Map();
            // 每个版本在本轮只加入一个批次，批次自己负责有上限的重试。
            const attempted = new Set();
            let rows;
            do {
                rows = visibleRows;
                const visibleIds = new Set(rows.map(({ revid }) => revid));
                for (const revid of fresh.keys()) {
                    if (!visibleIds.has(revid)) {
                        fresh.delete(revid);
                    }
                }
                const missing = new Map();
                for (const { row, revid } of rows) {
                    if (!row.isConnected || !(revid > 0) || decorated.get(row)?.revid === revid) {
                        continue;
                    }
                    const status = settled.get(revid) ?? fresh.get(revid);
                    if (status !== undefined) {
                        showStatus(row, revid, status);
                    } else if (!attempted.has(revid) && !unavailable.has(revid)) {
                        if (!missing.has(revid)) {
                            missing.set(revid, []);
                        }
                        missing.get(revid).push(row);
                    }
                }
                const revids = [...missing.keys()];
                for (const revid of revids) {
                    attempted.add(revid);
                }
                const batches = [];
                for (let i = 0; i < revids.length; i += batchSize) {
                    batches.push(revids.slice(i, i + batchSize));
                }
                const snapshot = rows;
                await Promise.all(batches.map((ids) => fetchBatch(ids, snapshot, missing, fresh)));
            } while (rows !== visibleRows);

            const visibleIds = new Set(rows.map(({ revid }) => revid));
            for (const revid of settled.keys()) {
                if (!visibleIds.has(revid)) {
                    settled.delete(revid);
                }
            }
            // 只记住当前列表中的明确无结果项，不写入长期缓存。
            for (const revid of unavailable) {
                if (!visibleIds.has(revid)) {
                    unavailable.delete(revid);
                }
            }
            statusStorage.setItem(
                wgCanonicalSpecialPageName,
                [...settled].map(([revid, status]) => ({ revid, status })),
            );
        };

        const startFetch = async () => {
            loading = true;
            try {
                await fetchStatuses();
            } catch (error) {
                mw.log.warn("ModerationStatus: 无法刷新审核状态", error);
            } finally {
                loading = false;
            }
        };

        mw.hook("wikipage.content").add(($content) => {
            // 局部刷新只告诉我们哪块内容变了，限额仍按当前整页的行序计算。
            const rows = $(selector).slice(0, maxRows).get()
                .map((row) => ({ row, revid: Number(row.dataset.mwRevid) }));
            const unchanged = rows.length === visibleRows.length
                && rows.every(({ row, revid }, i) => row === visibleRows[i].row && revid === visibleRows[i].revid);
            if (unchanged) {
                const unresolved = rows.some(({ row, revid }) => revid > 0 && !unavailable.has(revid) && decorated.get(row)?.revid !== revid);
                const refreshesList = $content.find(selector).addBack(selector).length > 0;
                if (loading || !unresolved || !refreshesList) {
                    return;
                }
            }
            for (const { row } of visibleRows) {
                removeStaleStatus(row, Number(row.dataset.mwRevid));
            }
            visibleRows = rows;
            for (const { row, revid } of rows) {
                removeStaleStatus(row, revid);
                const status = settled.get(revid);
                if (status !== undefined) {
                    showStatus(row, revid, status);
                }
            }
            if (!loading) {
                void startFetch();
            }
        });
    } else {
        /**
         * 用户可以更改自己的时区，从浏览器获得的时间不一定准确
         * 因此思路为先获取最近一笔和最后一笔编辑的时间戳，然后根据这两个时间戳去获取用户贡献列表
         */

        /** @type {JQuery<HTMLLIElement>} */
        const $contributionsList = $("li[data-mw-revid]");
        const { query: { pages } } = await api.get({
            action: "query",
            format: "json",
            prop: "revisions",
            revids: [
                $contributionsList.get(0).dataset.mwRevid,
                $contributionsList.get(-1).dataset.mwRevid,
            ],
            rvprop: ["timestamp"],
        });
        const [ucstart, ucend] = Object.values(pages)
            .map(({ revisions }) => revisions)
            .flat()
            .map(({ timestamp }) => timestamp)
            .sort((a, b) => new Date(b) - new Date(a)); // 将两个时间戳排序为晚的在前、早的在后
        const { query: { usercontribs } } = await api.get({
            list: "usercontribs",
            ucuser: mw.config.get("wgRelevantUserName"),
            ucstart,
            ucend,
            uclimit: $contributionsList.length,
        });
        /** @type {Map<number, number>} revid → status_code */
        const moderationStatusMap = new Map(
            usercontribs.map(({ revid, moderation }) => [revid, moderation?.status_code]),
        );
        $contributionsList.each((_, ele) => {
            const revid = +ele.dataset.mwRevid;
            if (moderationStatusMap.has(revid)) {
                const status = moderationStatusMap.get(revid) || 0;
                $(ele).prepend(modIcons[status]);
            }
        });
    }
})();
