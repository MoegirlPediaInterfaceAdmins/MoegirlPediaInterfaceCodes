"use strict";
$(() => (async () => {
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
            { label: wgULS("小时", "小時"), duration: 60 * 60 * 1000 },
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
            return `<p>${wgULS("日志查核工具发生错误：", "日誌查核工具發生錯誤：")}</p><dl><dt>${wgULS("错误类型：", "錯誤類型：")}</dt><dd>${escapeHtml(reason.name)}</dd><dt>${wgULS("错误信息：", "錯誤資訊：")}</dt><dd><pre>${escapeHtml(`${reason.toString()}${stack ? `\n${stack}` : ""}`)}</pre></dd></dl>`;
        }
        return `<p>${wgULS("日志查核工具发生错误：", "日誌查核工具發生錯誤：")}</p><pre>${escapeHtml(JSON.stringify(reason, undefined, 4))}</pre>`;
    };
    const sectionDefinitions = [
        { key: "block", label: wgULS("封禁日志", "封禁日誌") },
        { key: "abuse", label: wgULS("滥用日志", "濫用日誌") },
        { key: "deletion", label: wgULS("即将删除页面统计", "即將刪除頁面統計") },
    ];
    try {
        let wheeled = false;
        $(window).one("wheel", () => {
            wheeled = true;
            $("html, body").stop(true);
        });
        if (!mw.config.get("wgUserGroups").includes("sysop") && !mw.config.get("wgUserGroups").includes("patroller")) {
            return;
        }
        if (mw.config.get("wgArticleId") !== 38120) {
            return;
        }
        const container = $("#__anntools__inject__");
        if (!container.length) {
            return;
        }

        container.removeAttr("style").empty().show();

        const sections = Object.fromEntries(sectionDefinitions.map(({ key, label }) => {
            const root = $("<section/>").addClass(`Anntools-backlog-section Anntools-backlog-section-${key}`);
            const status = $("<div/>").addClass("Anntools-backlog-section-status");
            const body = $("<div/>").addClass("Anntools-backlog-section-body").html(`<div class="Anntools-backlog-placeholder">${label}${wgULS("正在等待加载……", "正在等待載入……")}</div>`);
            root.append("<hr>", status, body);
            container.append(root);
            return [key, { root, status, body }];
        }));

        const updateSectionState = (key, status, detail) => {
            const statusLabel = {
                pending: "等待中",
                loading: wgULS("加载中", "載入中"),
                done: "",
                error: wgULS("加载失败", "載入失敗"),
            }[status] || status;
            const text = status === "done" ? "" : `${statusLabel}${detail ? `，${detail}` : ""}`;
            sections[key].status.text(text);
        };
        const renderSectionError = (key, reason) => {
            sections[key].body.html(`<div class="Anntools-backlog-error">${formatErrorHtml(reason)}</div>`);
        };
        const now = moment();
        const nowYear = RegExp(`${new Date().getFullYear()}年`, "g");
        const noValue = wgULS("（无）", "（無）");
        const loghiddenMsg = `<i><b>${wgULS("（日志被隐藏）", "（日誌被隱藏）")}</b></i>`;
        const userhiddenMsg = `<i><b>${wgULS("（用户名被隐藏）", "（使用者名稱被隱藏）")}</b></i>`;
        const { wgUserName, libLocalizedNamespaces } = mw.config.get(["wgUserName", "libLocalizedNamespaces"]);
        const api = new mw.Api();
        let scrollFlag = false;

        const userRights = await autoRetryAsyncFunction(async () => await mw.user.getRights()) || [];
        const hasSuppressionlogRight = userRights.includes("suppressionlog");
        const hasDeletelogentryRight = userRights.includes("deletelogentry");

        const runSection = async (key, loader) => {
            updateSectionState(key, "loading", wgULS("请求中", "請求中"));
            try {
                const result = await loader();
                if (result?.scrollFlag) {
                    scrollFlag = true;
                }
                updateSectionState(key, "done", result?.detail || wgULS("加载完成", "載入完成"));
                mw.hook("wikipage.content").fire(sections[key].body);
            } catch (error) {
                console.error(`Failed to load backlog section: ${key}`, error);
                renderSectionError(key, error);
                updateSectionState(key, "error", wgULS("详见下方错误信息", "詳見下方錯誤資訊"));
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
                throw new Error(wgULS("未能获取封禁日志数据", "未能取得封禁日誌資料"));
            }

            const blocklogevents = blockLogResult.query.logevents;
            const body = sections.block.body;
            body.empty();

            if (blocklogevents.length === 0) {
                body.html(`<div class="Anntools-backlog-placeholder">${wgULS("最近7天内无封禁记录=。=", "最近7天內無封禁紀錄=。=")}</div>`);
                return { detail: wgULS("最近7天内无记录", "最近7天內無紀錄"), scrollFlag: false };
            }

            const blocklogFlags = {
                anononly: wgULS("仅封禁匿名用户", "僅封禁匿名使用者"),
                nocreate: wgULS("阻止创建新账号", "阻止建立新帳號"),
                autoblock: wgULS("自动封禁该用户最后使用的IP地址，以及其随后试图用于编辑的所有IP地址", "自動封禁該使用者最後使用的IP位址，以及其隨後試圖用於編輯的所有IP位址"),
                noemail: wgULS("阻止用户发送电子邮件", "阻止使用者傳送電子郵件"),
                nousertalk: wgULS("阻止用户在封禁期间编辑自己的讨论页", "阻止使用者在封禁期間編輯自己的討論頁"),
                hiddenname: wgULS("隐藏用户名", "隱藏使用者名稱"),
            };
            const actions = {
                block: "封禁",
                reblock: "更改封禁",
                unblock: "解封",
            };
            const partialBlockActionLabels = {
                create: wgULS("创建", "建立"),
                edit: wgULS("编辑", "編輯"),
                move: wgULS("移动", "移動"),
                thanks: wgULS("发送感谢", "傳送感謝"),
                upload: wgULS("上传", "上傳"),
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
                    groups.push(`${wgULS("页面：", "頁面：")}${restrictedPages.map((page) => buildPageLink(page)).join("、")}`);
                }
                if (Array.isArray(restrictedNamespaces) && restrictedNamespaces.length > 0) {
                    groups.push(`${wgULS("命名空间：", "命名空間：")}${restrictedNamespaces.map((ns) => buildNamespaceLink(ns)).join("、")}`);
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
                    return `<span class="blocklogevents-scope-partial">部分封禁</span>${renderBlockRestrictions(restrictions) || wgULS("（未限制编辑）", "（未限制編輯）")}`;
                }
                return action === "unblock" ? "-" : "全站封禁";
            };
            const lastBlockLogIdFromLocalStorage = +(localStorage.getItem("AnnTools-Backlog-lastBlockLogId") || "-1");
            let lastBlockLogIdFromBlockLogEvents = -1;
            const blocklogeventsContainerRoot = $("<div/>").addClass("blocklogevents");
            const blocklogCaption = $(`<div class="blocklogevents-table-caption">${wgULS("最近7天内最新10次封禁日志", "最近7天內最新10次封禁日誌")} [<a href="#">${wgULS("扩展/收缩列表", "展開／收合清單")}</a>]</div>`);
            const blocklogeventsContainer = $("<table/>").addClass("wikitable blocklogevents-table");

            body.append(blocklogeventsContainerRoot);
            blocklogeventsContainerRoot.append(blocklogCaption, blocklogeventsContainer);
            blocklogeventsContainer.html(`<thead><tr><th>${wgULS("时间", "時間")}</th><th>${wgULS("执行者", "執行者")}</th><th>${wgULS("目标", "目標")}</th><th>${wgULS("类型", "類型")}</th><th>${wgULS("限制范围", "限制範圍")}</th><th>${wgULS("结束时间", "結束時間")}</th><th>${wgULS("额外限制", "額外限制")}</th><th>${wgULS("备注", "備註")}</th><th>操作</th></tr></thead><tbody></tbody>`);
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
                    endTime = `<span title="${expiry}">${expiryMoment.format("YYYY[年]M[月]D[日 (]dd[)<br>]HH[:]mm[:]ss").replace(nowYear, "")}${now.diff(expiryMoment) > 0 ? wgULS("（已过期）", "（已過期）") : ""}</span>`;
                }
                if (_duration && !moment(_duration).isValid()) {
                    let duration = wgULS("持续时间为", "持續時間為");
                    if (/in(?:de)?finite|infinity|never/i.test(_duration)) {
                        duration += wgULS("无限期", "無限期");
                    } else {
                        duration += diffDate(expiry, timestamp);
                    }
                    duration = `<span title="${_duration}">${duration}</span>`;
                    endTime = endTime !== "-" ? `${duration}<hr>${endTime}` : duration;
                }

                const blocklogevent = blocklogeventTemplate.clone();
                blocklogevent.attr("data-user", user);
                const userString = `<a href="/User:${encodeURIComponent(user)}" class="mw-userlink" title="User:${user}"><bdi>${user}</bdi></a><br><span class="mw-usertoollinks">（<a href="/User_talk:${encodeURIComponent(user)}" class="mw-usertoollinks-talk" title="User talk:${user}">${wgULS("讨论", "討論")}</a> | <a href="/Special:%E7%94%A8%E6%88%B7%E8%B4%A1%E7%8C%AE/${encodeURIComponent(user)}" class="mw-usertoollinks-contribs" title="Special:用户贡献/${user}">${wgULS("贡献", "貢獻")}</a>）</span>`;
                [
                    `<span title="${timestamp}">${moment(timestamp).format("YYYY[年]M[月]D[日 (]dd[)<br>]HH[:]mm[:]ss").replace(nowYear, "")}</span>`,
                    userhidden ? hasSuppressionlogRight ? `${userString}<hr>${userhiddenMsg}` : userhiddenMsg : userString,
                    isIPAddressOrRange || loghidden ? `<span title="${_target}">${target}</span>` : `<a href="/User:${encodeURIComponent(target)}" class="mw-userlink" title="${_target}"><bdi>${target}</bdi></a><br><span class="mw-usertoollinks">（<a href="/User_talk:${encodeURIComponent(target)}" class="mw-usertoollinks-talk" title="User talk:${target}">${wgULS("讨论", "討論")}</a> | <a href="/Special:%E7%94%A8%E6%88%B7%E8%B4%A1%E7%8C%AE/${encodeURIComponent(target)}" class="mw-usertoollinks-contribs" title="Special:用户贡献/${target}">${wgULS("贡献", "貢獻")}</a><span class="checkuser-show"> | <a href="/Special:用户查核/${encodeURIComponent(target)}" class="mw-usertoollinks-checkuser" title="Special:用户查核/${target}">查核</a></span>）</span>`,
                    actions[action] || action,
                    scopeHtml,
                    endTime,
                    flags.length > 0 ? `<ul class="blocklogevents-ul">${flags.map((flag) => `<li class="blocklogevents-flags-${flag}" ${blocklogFlags[flag] ? "" : "style=\"font-style: italic;\""} title="${flag}">${blocklogFlags[flag] || flag}</li>`).join("")}</ul>` : noValue,
                    (parsedcomment || noValue) + (tags.length ? `<br>（<a href="/Special:%E6%A0%87%E7%AD%BE" title="Special:标签">${tags.length}${wgULS("个标签", "個標籤")}</a>：${tags.join("、")}）` : ""),
                    (action === "unblock" ? "-" : loghidden ? loghiddenMsg : `<span class="mw-logevent-actionlink"><a href="/Special:%E8%A7%A3%E9%99%A4%E5%B0%81%E7%A6%81/${encodeURIComponent(target)}" title="Special:解除封禁/${target}">解封</a> | <a href="/Special:%E5%B0%81%E7%A6%81/${encodeURIComponent(target)}" title="Special:封禁/${target}">更改封禁</a></span>`) + (hasDeletelogentryRight ? `<hr style="margin: 2px 7px;"><a href="/index.php?action=historysubmit&type=logging&revisiondelete=1&ids%5B${encodeURIComponent(logid)}%5D=1" title="${wgULS("删除/还原版本", "刪除／還原版本")}">${wgULS("显示/隐藏选择的版本", "顯示／隱藏選擇的版本")}</a>` : ""),
                ].forEach((data, index) => {
                    const cell = blocklogevent.children("td").eq(index);
                    cell.html(data);
                    if (["-", noValue].includes(data)) {
                        cell.addClass("style-justify");
                    }
                });
                if (lastBlockLogIdFromLocalStorage !== -1 && logid > lastBlockLogIdFromLocalStorage) {
                    blocklogevent.attr("data-new-log", "true").children().attr("title", wgULS("上次查看后出现的新的封禁日志", "上次查看後出現的新的封禁日誌"));
                }
                if (logid > lastBlockLogIdFromBlockLogEvents) {
                    lastBlockLogIdFromBlockLogEvents = logid;
                }
                blocklogeventsContainer.children("tbody").append(blocklogevent);
            });

            if (blocklogeventsContainer.find('[data-new-log="true"]').length === 0) {
                blocklogeventsContainerRoot.addClass("nothing-new");
                blocklogCaption.append(wgULS(" [自今日上次查看以来无新的记录]", " [自今日上次查看以來無新的紀錄]"));
            }
            if (lastBlockLogIdFromBlockLogEvents > lastBlockLogIdFromLocalStorage) {
                localStorage.setItem("AnnTools-Backlog-lastBlockLogId", `${lastBlockLogIdFromBlockLogEvents}`);
            }
            return { detail: wgULS(`已加载${blocklogevents.length}条记录`, `已載入${blocklogevents.length}筆紀錄`), scrollFlag: true };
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
                throw new Error(wgULS("未能获取滥用日志数据", "未能取得濫用日誌資料"));
            }

            const veryFirstAbuselogId = /** @type {ApiAbuseLogEntry[]} */ (abuseLogResult.query.abuselog).slice(-1)[0]?.id;
            const abuseLogAcceptedFlags = ["block", "blockautopromote", "degroup"];
            const abuselogevents = abuseLogResult.query.abuselog.filter(({ result: _result }) => _result.split(/,\s*/).some((tag) => abuseLogAcceptedFlags.includes(tag))).slice(0, 10);
            const body = sections.abuse.body;
            body.empty();

            if (abuselogevents.length === 0) {
                body.html(`<div class="Anntools-backlog-placeholder">${wgULS("无新的滥用日志", "無新的濫用日誌")}</div>`);
                return { detail: wgULS("最近500条内无匹配记录", "最近500筆內無符合的紀錄"), scrollFlag: false };
            }

            const abuselogFlags = {
                tag: wgULS("标签", "標籤"),
                block: '<span class="abuselogevents-result-block">封禁</span>',
                blockautopromote: `<span style="font-weight: bold;">${wgULS("撤销自动确认", "撤銷自動確認")}</span>`,
                warn: "警告",
                degroup: `<span style="font-weight: bold;">${wgULS("从用户组移除", "從使用者群組移除")}</span>`,
                disallow: wgULS("阻止该编辑", "阻止該編輯"),
            };
            const abuselogActions = {
                edit: wgULS("编辑", "編輯"),
            };
            const lastAbuseLogIdFromLocalStorage = +(localStorage.getItem("AnnTools-Backlog-lastAbuseLogId") || "-1");
            let lastAbuseLogIdFromAbuseLogEvents = -1;
            const abuselogeventsContainerRoot = $("<div/>").addClass("abuselogevents");
            const abuselogCaption = $(`<div class="abuselogevents-table-caption" title="${wgULS("第一条日志ID：", "第一筆日誌ID：")}${veryFirstAbuselogId}">${wgULS("最近500条滥用日志中最新10条带有“禁止自动授权、从用户组移除、封禁”中部分或全部设定的过滤器的日志", "最近500筆濫用日誌中最新10筆帶有「禁止自動授權、從使用者群組移除、封禁」中部分或全部設定的過濾器的日誌")} [<a href="#">${wgULS("扩展/收缩列表", "展開／收合清單")}</a>]</div>`);
            const abuselogeventsContainer = $("<table/>").addClass("wikitable abuselogevents-table");

            body.append(abuselogeventsContainerRoot);
            abuselogeventsContainerRoot.append(abuselogCaption, abuselogeventsContainer);
            abuselogeventsContainer.html(`<thead><tr><th>${wgULS("时间", "時間")}</th><th>${wgULS("用户", "使用者")}</th><th>${wgULS("页面", "頁面")}</th><th>操作</th><th>${wgULS("过滤器", "過濾器")}</th><th>${wgULS("过滤器描述", "過濾器描述")}</th><th>${wgULS("采取的行动", "採取的行動")}</th><th>操作</th></tr></thead><tbody></tbody>`);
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
                    `<a href="/User:${encodeURIComponent(user)}" class="mw-userlink" title="User:${user}"><bdi>${user}</bdi></a><br><span class="mw-usertoollinks">（<a href="/User_talk:${encodeURIComponent(user)}" class="mw-usertoollinks-talk" title="User talk:${user}">${wgULS("讨论", "討論")}</a> | <a href="/Special:%E7%94%A8%E6%88%B7%E8%B4%A1%E7%8C%AE/${encodeURIComponent(user)}" class="mw-usertoollinks-contribs" title="Special:用户贡献/${user}">${wgULS("贡献", "貢獻")}</a><span class="checkuser-show"> | <a href="/Special:用户查核/${encodeURIComponent(user)}" class="mw-usertoollinks-checkuser" title="Special:用户查核/${user}">查核</a></span>）</span>`,
                    `<a href="/${encodeURIComponent(title)}" title="${title}">${title}</a>`,
                    `<span title="${_action}">${action}</span>`,
                    `<a href="/Special:%E6%BB%A5%E7%94%A8%E8%BF%87%E6%BB%A4%E5%99%A8/${encodeURIComponent(filterID)}" title="Special:滥用过滤器/${filterID}">${wgULS("过滤器", "過濾器")}${filterID}</a>`,
                    description,
                    `<span title="${_result}">${result.join("、")}</span>`,
                    `<a href="/Special:%E6%BB%A5%E7%94%A8%E6%97%A5%E5%BF%97/${encodeURIComponent(id)}" title="Special:滥用日志/${id}">${wgULS("详情", "詳情")}</a> | <a href="/Special:%E6%BB%A5%E7%94%A8%E8%BF%87%E6%BB%A4%E5%99%A8/examine/log/${encodeURIComponent(id)}" title="Special:滥用过滤器/examine/log/${id}">${wgULS("检查", "檢查")}</a>${_result.includes("block") ? ` | <span class="mw-logevent-actionlink"><a href="/Special:%E8%A7%A3%E9%99%A4%E5%B0%81%E7%A6%81/${encodeURIComponent(user)}" title="Special:解除封禁/${user}">解封</a> | <a href="/Special:%E5%B0%81%E7%A6%81/${encodeURIComponent(user)}" title="Special:封禁/${user}">更改封禁</a></span>` : ""}`,
                ].forEach((data, index) => {
                    abuselogevent.children("td").eq(index).html(data);
                });
                if (lastAbuseLogIdFromLocalStorage !== -1 && id > lastAbuseLogIdFromLocalStorage) {
                    abuselogevent.attr("data-new-log", "true").children().attr("title", wgULS("上次查看后出现的新的滥用日志", "上次查看後出現的新的濫用日誌"));
                }
                if (id > lastAbuseLogIdFromAbuseLogEvents) {
                    lastAbuseLogIdFromAbuseLogEvents = id;
                }
                abuselogeventsContainer.children("tbody").append(abuselogevent);
            });

            if (abuselogeventsContainer.find('[data-new-log="true"]').length === 0) {
                abuselogeventsContainerRoot.addClass("nothing-new");
                abuselogCaption.append(wgULS(" [自今日上次查看以来无新的记录]", " [自今日上次查看以來無新的紀錄]"));
            }
            if (lastAbuseLogIdFromAbuseLogEvents > lastAbuseLogIdFromLocalStorage) {
                localStorage.setItem("AnnTools-Backlog-lastAbuseLogId", `${lastAbuseLogIdFromAbuseLogEvents}`);
            }
            return { detail: wgULS(`已加载${abuselogevents.length}条记录`, `已載入${abuselogevents.length}筆紀錄`), scrollFlag: true };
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
            updateSectionState("deletion", "loading", wgULS(`请求中（${finishedSites}/${targets.length}个站点）`, `請求中（${finishedSites}/${targets.length}個站點）`));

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
                    updateSectionState("deletion", "loading", wgULS(`请求中（${finishedSites}/${targets.length}个站点）`, `請求中（${finishedSites}/${targets.length}個站點）`));
                }
            }));

            result.sort(({ domain: d1 }, { domain: d2 }) => sortIndex.indexOf(d1) - sortIndex.indexOf(d2));
            const body = sections.deletion.body;
            body.empty();

            const pageAwaitingDelectionContainerRoot = $("<div/>").addClass("pageAwaitingDelection");
            const pageAwaitingDelectionContainer = $("<div/>").addClass("pageAwaitingDelection-table");
            body.append(pageAwaitingDelectionContainerRoot);
            pageAwaitingDelectionContainerRoot.append(pageAwaitingDelectionContainer);
            pageAwaitingDelectionContainer.html(`<div class="pageAwaitingDelection-caption">${wgULS("即将删除的页面统计", "即將刪除的頁面統計")}</div><div class="br"></div>`);
            result.forEach(({ domain, cmtitle, count }, index) => {
                const self = $("<div/>");
                if (index === splitIndex) {
                    pageAwaitingDelectionContainer.append('<div class="br"></div>');
                }
                pageAwaitingDelectionContainer.append(self);
                self.html(`<a href="https://${domain}/${encodeURIComponent(cmtitle)}" target="_blank" rel="nofollow noreferrer noopener" class="external text">${domain.match(/^[^.]+/)[0]}:${cmtitle}: ${count}${wgULS("页面", "頁面")}</a>`);
                if (count > 0) {
                    self.addClass("has-page");
                } else if (count === -1) {
                    self.addClass("warning");
                }
            });
            return { detail: wgULS(`已完成${targets.length}个站点统计`, `已完成${targets.length}個站點統計`), scrollFlag: false };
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
