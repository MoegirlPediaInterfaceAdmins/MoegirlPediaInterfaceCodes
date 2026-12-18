"use strict";
$(() => (async () => {
    const userGroups = mw.config.get("wgUserGroups");
    if (!userGroups.includes("sysop") && !userGroups.includes("patroller")) {
        return;
    }

    if (mw.config.get("skin") === "vector-2022" && !document.getElementById("pt-backlog")) {
        const menuItem = mw.util.addPortletLink("p-personal", mw.util.getUrl("Category:积压工作"), wgULS("积压工作", "積壓工作"), "pt-backlog", null, null, "#pt-mycontris");
        if (menuItem) {
            // 个人脚本可能稍后也用 addPortletLink 插入同一入口；保留个人脚本的版本。
            const portletHook = mw.hook("util.addPortletLink");
            const keepExistingEntry = (item) => {
                if (item !== menuItem && item.id === menuItem.id && item.parentElement === menuItem.parentElement) {
                    menuItem.remove();
                    portletHook.remove(keepExistingEntry);
                }
            };
            portletHook.add(keepExistingEntry);
        }
    }

    if (mw.config.get("wgNamespaceNumber") !== 14 || mw.config.get("wgArticleId") !== 38120) {
        return;
    }
    const container = $("#__anntools__inject__");
    if (!container.length) {
        return;
    }

    const diffDate = (_a, _b) => {
        const a = moment(_a);
        const b = moment(_b);
        const isBefore = b.isBefore(a);
        let diff = b.diff(a);
        if (isBefore) {
            diff *= -1;
        }
        let result = "";
        const units = [
            { label: "年", duration: 365 * 24 * 60 * 60 * 1000 },
            { label: "月", duration: 30 * 24 * 60 * 60 * 1000 },
            { label: "日", duration: 24 * 60 * 60 * 1000 },
            { label: "小时", duration: 60 * 60 * 1000 },
            { label: "分", duration: 60 * 1000 },
            { label: "秒", duration: 1000 },
        ];
        for (const unit of units) {
            if (diff >= unit.duration) {
                const value = Math.floor(diff / unit.duration);
                diff -= value * unit.duration;
                if (value > 0) {
                    result += `${value}${unit.label}`;
                }
            }
        }
        return result.replace(/(\d) /g, "$1").replace(/^(?:0\D+)+$/, "").replace(/(\D)(?:0\D+)+$/, "$1");
    };
    const autoRetryAsyncFunction = async (asyncFunction, retryTimes = 3) => {
        for (let i = retryTimes; i > 0; i--) {
            try {
                return await asyncFunction();
            } catch (e) {
                console.error(`autoRetryAsyncFunction [${retryTimes - i + 1}/${retryTimes}]`, e);
            }
        }
    };
    const escapeHtml = (value) => $("<span/>").text(value).html();
    const formatErrorHtml = (reason) => {
        if (reason instanceof Error) {
            const stack = typeof reason.stack === "string" ? reason.stack.split("\n").slice(1).join("\n") : "";
            return `<p>日志查核工具发生错误：</p><dl><dt>错误类型：</dt><dd>${escapeHtml(reason.name)}</dd><dt>错误信息：</dt><dd><pre>${escapeHtml(`${reason.toString()}${stack ? `\n${stack}` : ""}`)}</pre></dd></dl>`;
        }
        return `<p>日志查核工具发生错误：</p><pre>${escapeHtml(JSON.stringify(reason, undefined, 4))}</pre>`;
    };
    const sectionDefinitions = [
        { key: "block", label: "封禁日志" },
        { key: "abuse", label: "滥用日志" },
        { key: "deletion", label: "即将删除页面统计" },
    ];
    try {
        let wheeled = false;
        $(window).one("wheel", () => {
            wheeled = true;
            $("html, body").stop(true);
        });
        await mw.loader.using(["mediawiki.api", "moment", "mediawiki.user", "ext.gadget.libStandardMessages"]);

        container.removeAttr("style").empty().show();

        const sections = Object.fromEntries(sectionDefinitions.map(({ key, label }) => {
            const root = $("<section/>").addClass(`Anntools-backlog-section Anntools-backlog-section-${key}`);
            const status = $("<div/>").addClass("Anntools-backlog-section-status");
            const body = $("<div/>").addClass("Anntools-backlog-section-body").html(`<div class="Anntools-backlog-placeholder">${label}正在等待加载……</div>`);
            root.append("<hr>", status, body);
            container.append(root);
            return [key, { root, status, body }];
        }));

        const updateSectionState = (key, status, detail) => {
            const statusLabel = {
                pending: "等待中",
                loading: "加载中",
                done: "",
                error: "加载失败",
            }[status] || status;
            const text = status === "done" ? "" : `${statusLabel}${detail ? `，${detail}` : ""}`;
            sections[key].status.text(text);
        };
        const renderSectionError = (key, reason) => {
            sections[key].body.html(`<div class="Anntools-backlog-error">${formatErrorHtml(reason)}</div>`);
        };
        const now = moment();
        const nowYear = RegExp(`${new Date().getFullYear()}年`, "g");
        const loghiddenMsg = "<i><b>（日志被隐藏）</b></i>";
        const userhiddenMsg = "<i><b>（用户名被隐藏）</b></i>";
        const { wgUserName, libLocalizedNamespaces } = mw.config.get(["wgUserName", "libLocalizedNamespaces"]);
        const api = new mw.Api();
        let scrollFlag = false;

        const userRights = await autoRetryAsyncFunction(async () => await mw.user.getRights()) || [];
        const hasSuppressionlogRight = userRights.includes("suppressionlog");
        const hasDeletelogentryRight = userRights.includes("deletelogentry");

        const runSection = async (key, loader) => {
            updateSectionState(key, "loading", "请求中");
            try {
                const result = await loader();
                if (result?.scrollFlag) {
                    scrollFlag = true;
                }
                updateSectionState(key, "done", result?.detail || "加载完成");
                mw.hook("wikipage.content").fire(sections[key].body);
            } catch (error) {
                console.error(`Failed to load backlog section: ${key}`, error);
                renderSectionError(key, error);
                updateSectionState(key, "error", "详见下方错误信息");
            }
        };

        const loadBlockLogSection = async () => {
            /** @type {ApiQueryResponse} */
            const blockLogResult = await autoRetryAsyncFunction(async () => await api.post({
                action: "query",
                assertuser: wgUserName,
                format: "json",
                list: "logevents",
                leprop: "ids|title|type|user|timestamp|details|parsedcomment|tags",
                letype: "block",
                leend: moment().subtract(7, "days").toISOString(),
                lelimit: "10",
                formatversion: 2,
            }));
            if (!blockLogResult?.query?.logevents) {
                throw new Error("未能获取封禁日志数据");
            }

            const blocklogevents = blockLogResult.query.logevents;
            const body = sections.block.body;
            body.empty();

            if (blocklogevents.length === 0) {
                body.html('<div class="Anntools-backlog-placeholder">最近7天内无封禁记录=。=</div>');
                return { detail: "最近7天内无记录", scrollFlag: false };
            }

            const blocklogFlags = {
                anononly: "仅封禁匿名用户",
                nocreate: "阻止创建新账号",
                autoblock: "自动封禁该用户最后使用的IP地址，以及其随后试图用于编辑的所有IP地址",
                noemail: "阻止用户发送电子邮件",
                nousertalk: "阻止用户在封禁期间编辑自己的讨论页",
                hiddenname: "隐藏用户名",
            };
            const actions = {
                block: "封禁",
                reblock: "更改封禁",
                unblock: "解封",
            };
            const partialBlockActionLabels = {
                create: "创建",
                edit: "编辑",
                move: "移动",
                thanks: "发送感谢",
                upload: "上传",
            };
            const getNamespaceLabel = (ns) => {
                const index = Number(ns);
                if (index === 0) {
                    const message = mw.msg("blanknamespace");
                    return message === "blanknamespace" ? "（主）" : message;
                }
                const localizedNamespaces = libLocalizedNamespaces ?? {};
                const formattedNamespaces = mw.config.get("wgFormattedNamespaces") ?? {};
                return localizedNamespaces[index] ?? formattedNamespaces[index] ?? `ns${index}`;
            };
            const buildPageLink = (page) => {
                const title = typeof page === "string" ? page : page !== null && typeof page === "object" ? page.page_title ?? page.title ?? "" : "";
                const text = mw.html.escape(title);
                return `<a href="${mw.html.escape(mw.util.getUrl(title))}" title="${text}">${text}</a>`;
            };
            const buildNamespaceLink = (ns) => {
                const label = mw.html.escape(getNamespaceLabel(ns));
                return `<a href="${mw.html.escape(mw.util.getUrl("Special:Allpages", { namespace: Number(ns) }))}">${label}</a>`;
            };
            const renderBlockRestrictions = (restrictions) => {
                const groups = [];
                if (restrictions === null || typeof restrictions !== "object") {
                    return "";
                }
                const restrictedPages = restrictions.pages;
                const restrictedNamespaces = restrictions.namespaces;
                const restrictedActions = restrictions.actions;
                if (Array.isArray(restrictedPages) && restrictedPages.length > 0) {
                    groups.push(`页面：${restrictedPages.map((page) => buildPageLink(page)).join("、")}`);
                }
                if (Array.isArray(restrictedNamespaces) && restrictedNamespaces.length > 0) {
                    groups.push(`命名空间：${restrictedNamespaces.map((ns) => buildNamespaceLink(ns)).join("、")}`);
                }
                if (Array.isArray(restrictedActions) && restrictedActions.length > 0) {
                    groups.push(`操作：${restrictedActions.map((action) => mw.html.escape(partialBlockActionLabels[action] ?? String(action))).join("、")}`);
                }
                const knownKeys = ["pages", "namespaces", "actions"];
                for (const [key, value] of Object.entries(restrictions)) {
                    if (knownKeys.includes(key) || value === null || value === undefined || value === "") {
                        continue;
                    }
                    const values = Array.isArray(value) ? value : [value];
                    if (values.length === 0) {
                        continue;
                    }
                    const items = values.map((item) => mw.html.escape(typeof item === "object" && item !== null ? String(item.page_title ?? item.title ?? JSON.stringify(item)) : String(item)));
                    groups.push(`${mw.html.escape(key)}：${items.join("、")}`);
                }
                if (groups.length === 0) {
                    return "";
                }
                return `<ul class="blocklogevents-ul blocklogevents-scope-list">${groups.map((group) => `<li>${group}</li>`).join("")}</ul>`;
            };
            const renderBlockScope = ({ action, sitewide, restrictions, loghidden }) => {
                if (loghidden) {
                    return loghiddenMsg;
                }
                const hasRestrictions = restrictions !== null && typeof restrictions === "object" && Object.keys(restrictions).length > 0;
                if (sitewide === true) {
                    return "全站封禁";
                }
                if (sitewide === false || hasRestrictions) {
                    return `<span class="blocklogevents-scope-partial">部分封禁</span>${renderBlockRestrictions(restrictions) || "（未限制编辑）"}`;
                }
                return action === "unblock" ? "-" : "全站封禁";
            };
            const lastBlockLogIdFromLocalStorage = +(localStorage.getItem("AnnTools-Backlog-lastBlockLogId") || "-1");
            let lastBlockLogIdFromBlockLogEvents = -1;
            const blocklogeventsContainerRoot = $("<div/>").addClass("blocklogevents");
            const blocklogCaption = $('<div class="blocklogevents-table-caption">最近7天内最新10次封禁日志 [<a href="#">扩展/收缩列表</a>]</div>');
            const blocklogeventsContainer = $("<table/>").addClass("wikitable blocklogevents-table");

            body.append(blocklogeventsContainerRoot);
            blocklogeventsContainerRoot.append(blocklogCaption, blocklogeventsContainer);
            blocklogeventsContainer.html("<thead><tr><th>时间</th><th>执行者</th><th>目标</th><th>类型</th><th>限制范围</th><th>结束时间</th><th>额外限制</th><th>备注</th><th>操作</th></tr></thead><tbody></tbody>");
            blocklogCaption.find("a").on("click", (event) => {
                event.preventDefault();
                blocklogeventsContainerRoot.toggleClass("expand");
            });

            const blocklogeventCellClasses = [
                "style-justify",
                "backlog-user-cell userColumn",
                "backlog-user-cell",
                "style-justify",
                "blocklogevents-scope",
                "style-justify",
                "blocklogevents-flags-cell",
                "blocklogevents-comment-cell word-break-all",
                "style-justify",
            ];
            const blocklogeventTemplate = $("<tr/>");
            blocklogeventTemplate.html(blocklogeventCellClasses.map((className) => `<td${className ? ` class="${className}"` : ""}></td>`).join(""));
            blocklogevents.forEach(({
                logid,
                action,
                actionhidden,
                suppressed,
                title,
                user,
                timestamp,
                tags,
                parsedcomment,
                params,
                userhidden,
            }) => {
                const {
                    duration: _duration,
                    expiry,
                    flags: _flags,
                    restrictions,
                    sitewide,
                } = params || {};
                const _loghidden = actionhidden || suppressed;
                const loghidden = !hasSuppressionlogRight && _loghidden;
                const scopeHtml = renderBlockScope({ action, sitewide, restrictions, loghidden });
                const _target = loghidden ? loghiddenMsg : title;
                const flagsExist = Array.isArray(_flags);
                const flags = loghidden ? [loghiddenMsg] : flagsExist ? [..._flags] : ["noautoblock"];
                if (_loghidden && hasSuppressionlogRight) {
                    flags.push(loghiddenMsg);
                }

                let isIPAddressOrRange = false;
                let target = _target;
                if (!loghidden) {
                    target = _target.replace(/^user:/i, "");
                    isIPAddressOrRange = mw.util.isIPAddress(target, true);
                    const noautoblockIndex = flags.indexOf("noautoblock");
                    if (noautoblockIndex === -1) {
                        flags.push("autoblock");
                    } else {
                        flags.splice(noautoblockIndex, 1);
                    }
                }

                let endTime = loghidden ? loghiddenMsg : "-";
                if (expiry) {
                    const expiryMoment = moment(expiry);
                    endTime = `<span title="${expiry}">${expiryMoment.format("YYYY[年]M[月]D[日 (]dd[)<br>]HH[:]mm[:]ss").replace(nowYear, "")}${now.diff(expiryMoment) > 0 ? "（已过期）" : ""}</span>`;
                }
                if (_duration && !moment(_duration).isValid()) {
                    let duration = "持续时间为";
                    if (/in(?:de)?finite|infinity|never/i.test(_duration)) {
                        duration += "无限期";
                    } else {
                        duration += diffDate(expiry, timestamp);
                    }
                    duration = `<span title="${_duration}">${duration}</span>`;
                    endTime = endTime !== "-" ? `${duration}<hr>${endTime}` : duration;
                }

                const blocklogevent = blocklogeventTemplate.clone();
                blocklogevent.attr("data-user", user);
                const userString = `<a href="/User:${encodeURIComponent(user)}" class="mw-userlink" title="User:${user}"><bdi>${user}</bdi></a><br><span class="mw-usertoollinks">（<a href="/User_talk:${encodeURIComponent(user)}" class="mw-usertoollinks-talk" title="User talk:${user}">讨论</a> | <a href="/Special:%E7%94%A8%E6%88%B7%E8%B4%A1%E7%8C%AE/${encodeURIComponent(user)}" class="mw-usertoollinks-contribs" title="Special:用户贡献/${user}">贡献</a>）</span>`;
                [
                    `<span title="${timestamp}">${moment(timestamp).format("YYYY[年]M[月]D[日 (]dd[)<br>]HH[:]mm[:]ss").replace(nowYear, "")}</span>`,
                    userhidden ? hasSuppressionlogRight ? `${userString}<hr>${userhiddenMsg}` : userhiddenMsg : userString,
                    isIPAddressOrRange || loghidden ? `<span title="${_target}">${target}</span>` : `<a href="/User:${encodeURIComponent(target)}" class="mw-userlink" title="${_target}"><bdi>${target}</bdi></a><br><span class="mw-usertoollinks">（<a href="/User_talk:${encodeURIComponent(target)}" class="mw-usertoollinks-talk" title="User talk:${target}">讨论</a> | <a href="/Special:%E7%94%A8%E6%88%B7%E8%B4%A1%E7%8C%AE/${encodeURIComponent(target)}" class="mw-usertoollinks-contribs" title="Special:用户贡献/${target}">贡献</a><span class="checkuser-show"> | <a href="/Special:用户查核/${encodeURIComponent(target)}" class="mw-usertoollinks-checkuser" title="Special:用户查核/${target}">查核</a></span>）</span>`,
                    actions[action] || action,
                    scopeHtml,
                    endTime,
                    flags.length > 0 ? `<ul class="blocklogevents-ul">${flags.map((flag) => `<li class="blocklogevents-flags-${flag}" ${blocklogFlags[flag] ? "" : "style=\"font-style: italic;\""} title="${flag}">${blocklogFlags[flag] || flag}</li>`).join("")}</ul>` : "（无）",
                    (parsedcomment || "（无）") + (tags.length ? `<br>（<a href="/Special:%E6%A0%87%E7%AD%BE" title="Special:标签">${tags.length}个标签</a>：${tags.join("、")}）` : ""),
                    (action === "unblock" ? "-" : loghidden ? loghiddenMsg : `<span class="mw-logevent-actionlink"><a href="/Special:%E8%A7%A3%E9%99%A4%E5%B0%81%E7%A6%81/${encodeURIComponent(target)}" title="Special:解除封禁/${target}">解封</a> | <a href="/Special:%E5%B0%81%E7%A6%81/${encodeURIComponent(target)}" title="Special:封禁/${target}">更改封禁</a></span>`) + (hasDeletelogentryRight ? `<hr style="margin: 2px 7px;"><a href="/index.php?action=historysubmit&type=logging&revisiondelete=1&ids%5B${encodeURIComponent(logid)}%5D=1" title="删除/还原版本">显示/隐藏选择的版本</a>` : ""),
                ].forEach((data, index) => {
                    const cell = blocklogevent.children("td").eq(index);
                    cell.html(data);
                    if (["-", "（无）"].includes(data)) {
                        cell.addClass("style-justify");
                    }
                });
                if (lastBlockLogIdFromLocalStorage !== -1 && logid > lastBlockLogIdFromLocalStorage) {
                    blocklogevent.attr("data-new-log", "true").children().attr("title", "上次查看后出现的新的封禁日志");
                }
                if (logid > lastBlockLogIdFromBlockLogEvents) {
                    lastBlockLogIdFromBlockLogEvents = logid;
                }
                blocklogeventsContainer.children("tbody").append(blocklogevent);
            });

            if (blocklogeventsContainer.find('[data-new-log="true"]').length === 0) {
                blocklogeventsContainerRoot.addClass("nothing-new");
                blocklogCaption.append(" [自今日上次查看以来无新的记录]");
            }
            if (lastBlockLogIdFromBlockLogEvents > lastBlockLogIdFromLocalStorage) {
                localStorage.setItem("AnnTools-Backlog-lastBlockLogId", `${lastBlockLogIdFromBlockLogEvents}`);
            }
            return { detail: `已加载${blocklogevents.length}条记录`, scrollFlag: true };
        };

        const loadAbuseLogSection = async () => {
            /** @type {ApiQueryResponse} */
            const abuseLogResult = await autoRetryAsyncFunction(async () => await api.post({
                action: "query",
                assertuser: wgUserName,
                format: "json",
                list: "abuselog",
                afllimit: "500",
                aflprop: "timestamp|user|action|filter|result|ids|title",
                formatversion: 2,
            }));
            if (!abuseLogResult?.query?.abuselog) {
                throw new Error("未能获取滥用日志数据");
            }

            const veryFirstAbuselogId = /** @type {ApiAbuseLogEntry[]} */ (abuseLogResult.query.abuselog).slice(-1)[0]?.id;
            const abuseLogAcceptedFlags = ["block", "blockautopromote", "degroup"];
            const abuselogevents = abuseLogResult.query.abuselog.filter(({ result: _result }) => _result.split(/,\s*/).some((tag) => abuseLogAcceptedFlags.includes(tag))).slice(0, 10);
            const body = sections.abuse.body;
            body.empty();

            if (abuselogevents.length === 0) {
                body.html('<div class="Anntools-backlog-placeholder">无新的滥用日志</div>');
                return { detail: "最近500条内无匹配记录", scrollFlag: false };
            }

            const abuselogFlags = {
                tag: "标签",
                block: '<span class="abuselogevents-result-block">封禁</span>',
                blockautopromote: '<span style="font-weight: bold;">撤销自动确认</span>',
                warn: "警告",
                degroup: '<span style="font-weight: bold;">从用户组移除</span>',
                disallow: "阻止该编辑",
            };
            const abuselogActions = {
                edit: "编辑",
            };
            const lastAbuseLogIdFromLocalStorage = +(localStorage.getItem("AnnTools-Backlog-lastAbuseLogId") || "-1");
            let lastAbuseLogIdFromAbuseLogEvents = -1;
            const abuselogeventsContainerRoot = $("<div/>").addClass("abuselogevents");
            const abuselogCaption = $(`<div class="abuselogevents-table-caption" title="第一条日志ID：${veryFirstAbuselogId}">最近500条滥用日志中最新10条带有“禁止自动授权、从用户组移除、封禁”中部分或全部设定的过滤器的日志 [<a href="#">扩展/收缩列表</a>]</div>`);
            const abuselogeventsContainer = $("<table/>").addClass("wikitable abuselogevents-table");

            body.append(abuselogeventsContainerRoot);
            abuselogeventsContainerRoot.append(abuselogCaption, abuselogeventsContainer);
            abuselogeventsContainer.html("<thead><tr><th>时间</th><th>用户</th><th>页面</th><th>操作</th><th>过滤器</th><th>过滤器描述</th><th>采取的行动</th><th>操作</th></tr></thead><tbody></tbody>");
            abuselogCaption.find("a").on("click", (event) => {
                event.preventDefault();
                abuselogeventsContainerRoot.toggleClass("expand");
            });

            const abuselogeventCellClasses = [
                "style-justify",
                "backlog-user-cell",
                "abuselogevents-page-cell word-break-all",
                "style-justify",
                "style-justify",
                "abuselogevents-filter-cell",
                "style-justify",
                "style-justify",
            ];
            const abuselogeventTemplate = $("<tr/>");
            abuselogeventTemplate.html(abuselogeventCellClasses.map((className) => `<td class="${className}"></td>`).join(""));
            abuselogevents.forEach(({
                action: _action,
                filter: description,
                filter_id: filterID,
                id,
                result: _result,
                timestamp,
                title,
                user,
            }) => {
                const action = abuselogActions[_action] || _action;
                const result = _result.split(",").map((flag) => abuselogFlags[flag] || flag);
                const abuselogevent = abuselogeventTemplate.clone();
                [
                    `<span title="${timestamp}">${moment(timestamp).format("YYYY[年]M[月]D[日 (]dd[) ]HH[:]mm[:]ss").replace(nowYear, "")}</span>`,
                    `<a href="/User:${encodeURIComponent(user)}" class="mw-userlink" title="User:${user}"><bdi>${user}</bdi></a><br><span class="mw-usertoollinks">（<a href="/User_talk:${encodeURIComponent(user)}" class="mw-usertoollinks-talk" title="User talk:${user}">讨论</a> | <a href="/Special:%E7%94%A8%E6%88%B7%E8%B4%A1%E7%8C%AE/${encodeURIComponent(user)}" class="mw-usertoollinks-contribs" title="Special:用户贡献/${user}">贡献</a><span class="checkuser-show"> | <a href="/Special:用户查核/${encodeURIComponent(user)}" class="mw-usertoollinks-checkuser" title="Special:用户查核/${user}">查核</a></span>）</span>`,
                    `<a href="/${encodeURIComponent(title)}" title="${title}">${title}</a>`,
                    `<span title="${_action}">${action}</span>`,
                    `<a href="/Special:%E6%BB%A5%E7%94%A8%E8%BF%87%E6%BB%A4%E5%99%A8/${encodeURIComponent(filterID)}" title="Special:滥用过滤器/${filterID}">过滤器${filterID}</a>`,
                    description,
                    `<span title="${_result}">${result.join("、")}</span>`,
                    `<a href="/Special:%E6%BB%A5%E7%94%A8%E6%97%A5%E5%BF%97/${encodeURIComponent(id)}" title="Special:滥用日志/${id}">详情</a> | <a href="/Special:%E6%BB%A5%E7%94%A8%E8%BF%87%E6%BB%A4%E5%99%A8/examine/log/${encodeURIComponent(id)}" title="Special:滥用过滤器/examine/log/${id}">检查</a>${_result.includes("block") ? ` | <span class="mw-logevent-actionlink"><a href="/Special:%E8%A7%A3%E9%99%A4%E5%B0%81%E7%A6%81/${encodeURIComponent(user)}" title="Special:解除封禁/${user}">解封</a> | <a href="/Special:%E5%B0%81%E7%A6%81/${encodeURIComponent(user)}" title="Special:封禁/${user}">更改封禁</a></span>` : ""}`,
                ].forEach((data, index) => {
                    abuselogevent.children("td").eq(index).html(data);
                });
                if (lastAbuseLogIdFromLocalStorage !== -1 && id > lastAbuseLogIdFromLocalStorage) {
                    abuselogevent.attr("data-new-log", "true").children().attr("title", "上次查看后出现的新的滥用日志");
                }
                if (id > lastAbuseLogIdFromAbuseLogEvents) {
                    lastAbuseLogIdFromAbuseLogEvents = id;
                }
                abuselogeventsContainer.children("tbody").append(abuselogevent);
            });

            if (abuselogeventsContainer.find('[data-new-log="true"]').length === 0) {
                abuselogeventsContainerRoot.addClass("nothing-new");
                abuselogCaption.append(" [自今日上次查看以来无新的记录]");
            }
            if (lastAbuseLogIdFromAbuseLogEvents > lastAbuseLogIdFromLocalStorage) {
                localStorage.setItem("AnnTools-Backlog-lastAbuseLogId", `${lastAbuseLogIdFromAbuseLogEvents}`);
            }
            return { detail: `已加载${abuselogevents.length}条记录`, scrollFlag: true };
        };

        const loadDeletionSection = async () => {
            // const sortIndex = ["zh.moegirl.org.cn", "commons.moegirl.org.cn", "en.moegirl.org.cn", "ja.moegirl.org.cn", "library.moegirl.org.cn"];
            const sortIndex = ["zh.moegirl.org.cn", "commons.moegirl.org.cn"];
            const splitIndex = 2;
            // const targets = [{
            //     domain: "zh.moegirl.org.cn",
            //     cmtitle: "Category:即将删除的页面",
            // }, {
            //     domain: "commons.moegirl.org.cn",
            //     cmtitle: "Category:即将删除的页面",
            // }, {
            //     domain: "en.moegirl.org.cn",
            //     cmtitle: "Category:Pages_awaiting_deletion",
            // }, {
            //     domain: "ja.moegirl.org.cn",
            //     cmtitle: "カテゴリ:削除依頼中のページ",
            // }, {
            //     domain: "library.moegirl.org.cn",
            //     cmtitle: "Category:即将删除的页面",
            //     }];
            const targets = [{
                domain: "zh.moegirl.org.cn",
                cmtitle: "Category:即将删除的页面",
            }, {
                domain: "commons.moegirl.org.cn",
                cmtitle: "Category:即将删除的页面",
            }];
            let finishedSites = 0;
            updateSectionState("deletion", "loading", `请求中（${finishedSites}/${targets.length}个站点）`);

            const result = await Promise.all(targets.map(async ({ domain, cmtitle }) => {
                try {
                    const api2 = domain === "zh.moegirl.org.cn" ? api : new mw.ForeignApi(`https://${domain}/api.php`);
                    let count = 0;
                    const eol = Symbol();
                    let cmcontinue;
                    const fetchCategoryMembers = async () => await api2.get({
                        action: "query",
                        assertuser: wgUserName,
                        format: "json",
                        list: "categorymembers",
                        cmtitle,
                        cmprop: "ids",
                        cmtype: "page|subcat|file",
                        cmlimit: "max",
                        cmcontinue,
                    });
                    while (cmcontinue !== eol) {
                        const response = await autoRetryAsyncFunction(fetchCategoryMembers);
                        if (response?.query) {
                            // eslint-disable-next-line require-atomic-updates
                            cmcontinue = response.continue ? response.continue.cmcontinue : eol;
                            count += response.query.categorymembers.length;
                        } else {
                            console.info(domain, cmtitle, response);
                            count = -1;
                            // eslint-disable-next-line require-atomic-updates
                            cmcontinue = eol;
                        }
                    }
                    return { domain, cmtitle, count };
                } catch (error) {
                    console.error(`Failed to fetch data from ${domain}:`, error);
                    return { domain, cmtitle, count: -1 };
                } finally {
                    finishedSites += 1;
                    updateSectionState("deletion", "loading", `请求中（${finishedSites}/${targets.length}个站点）`);
                }
            }));

            result.sort(({ domain: d1 }, { domain: d2 }) => sortIndex.indexOf(d1) - sortIndex.indexOf(d2));
            const body = sections.deletion.body;
            body.empty();

            const pageAwaitingDelectionContainerRoot = $("<div/>").addClass("pageAwaitingDelection");
            const pageAwaitingDelectionContainer = $("<div/>").addClass("pageAwaitingDelection-table");
            body.append(pageAwaitingDelectionContainerRoot);
            pageAwaitingDelectionContainerRoot.append(pageAwaitingDelectionContainer);
            pageAwaitingDelectionContainer.html('<div class="pageAwaitingDelection-caption">即将删除的页面统计</div><div class="br"></div>');
            result.forEach(({ domain, cmtitle, count }, index) => {
                const self = $("<div/>");
                if (index === splitIndex) {
                    pageAwaitingDelectionContainer.append('<div class="br"></div>');
                }
                pageAwaitingDelectionContainer.append(self);
                self.html(`<a href="https://${domain}/${encodeURIComponent(cmtitle)}" target="_blank" rel="nofollow noreferrer noopener" class="external text">${domain.match(/^[^.]+/)[0]}:${cmtitle}: ${count}页面</a>`);
                if (count > 0) {
                    self.addClass("has-page");
                } else if (count === -1) {
                    self.addClass("warning");
                }
            });
            return { detail: `已完成${targets.length}个站点统计`, scrollFlag: false };
        };

        await Promise.all([
            runSection("block", loadBlockLogSection),
            runSection("abuse", loadAbuseLogSection),
            runSection("deletion", loadDeletionSection),
        ]);

        if (scrollFlag && !wheeled) {
            $("html, body").animate({
                scrollTop: $("#mw-content-text").offset().top,
            }, 730);
        }
    } catch (reason) {
        console.error(reason);
        const errorInfoNode = $("<div>").addClass("Anntools-backlog-error");
        $("#__anntools__inject__").after(errorInfoNode);
        errorInfoNode.html(formatErrorHtml(reason));
    } finally {
        if (mw.config.exists("useravatar")) {
            mw.config.get("useravatar")();
            $(window).trigger("resize");
        }
        $(window).on({
            focus: () => {
                $(window).trigger("resize");
            },
            blur: () => {
                $(window).trigger("resize");
            },
        });
        setTimeout(() => {
            $(window).trigger("resize");
        }, 100);
    }
})());
