// remake by [[User:Leranjun]]
"use strict";
$(() => {
    if (mw.config.get("wgCanonicalSpecialPageName") !== "Contributions") {
        return;
    }
    const target = (document.querySelector('[name="target"]') || {}).value;
    if (typeof target !== "string" || target.length === 0) {
        return;
    }
    const upperFirstCase = (s) => /^[a-z]/.test(s) ? s.substring(0, 1).toUpperCase() + s.substring(1) : s;
    const options = { ajax: { timeout: 30000 } };
    const localApi = new mw.Api(options);
    const localSite = ["zh.moegirl.org.cn", "mzh.moegirl.org.cn"].includes(location.hostname) ? "zh" : "commons";
    const endpoints = { zh: "https://mzh.moegirl.org.cn/api.php", commons: "https://commons.moegirl.org.cn/api.php" };
    const siteNames = { zh: "中文站", commons: "共享站", merged: wgULS("两站合计", "兩站合計") };
    const { wgUserName, libLocalizedNamespaces } = mw.config.get(["wgUserName", "libLocalizedNamespaces"]);
    const p = $('<div class="cdx-card" style="background-color:transparent;display:block"><span class="cdx-card__text"><span class="cdx-card__text__title"></span><span class="cdx-card__text__description"></span><div><button type="button" id="confirmQueryContributions" class="cdx-button cdx-button--action-progressive">中文站</button> <button type="button" id="queryCommonsContributions" class="cdx-button">共享站</button> <button type="button" id="queryMergedContributions" class="cdx-button"></button> <button type="button" id="cancelQueryContributions" class="cdx-button cdx-button--action-destructive">取消</button></div></span></div>').insertAfter("#mw-content-text > .mw-htmlform-ooui-wrapper");
    const controls = p.children().detach();
    controls.find(".cdx-card__text__title").text(wgULS("用户贡献分布", "使用者貢獻分布"));
    controls.find(".cdx-card__text__description").text(wgULS("是否需要加载用户贡献分布（对编辑数量较多的用户慎重使用！）", "是否需要載入使用者貢獻分布（對編輯數量較多的使用者慎重使用！）"));
    controls.find("#queryMergedContributions").text(wgULS("合并", "合併"));

    const readSite = async (site, loading) => {
        const local = site === localSite;
        const api = local ? localApi : new mw.ForeignApi(endpoints[site], options);
        let namespaces = Object.fromEntries(Object.entries(libLocalizedNamespaces).map(([id, name]) => [id, { name }]));
        let rights;
        if (local) {
            rights = await mw.user.getRights();
        } else {
            // 跨站时用目标站的权限和命名空间显示名称。
            const { query: { namespaces: remoteNamespaces, userinfo } } = await api.get({
                action: "query",
                meta: "siteinfo|userinfo",
                siprop: "namespaces",
                uiprop: "rights",
                assertuser: wgUserName,
                formatversion: 2,
            });
            namespaces = remoteNamespaces;
            rights = userinfo.rights;
        }
        const isPatrolViewable = rights.includes("patrol") || rights.includes("patrolmarks");
        if (!rights.includes("apihighlimits")) {
            loading.append(wgULS(` ${siteNames[site]}没有 apihighlimits 权限，查询可能较慢。`, ` ${siteNames[site]}沒有 apihighlimits 權限，查詢可能較慢。`));
        }
        const list = [];
        let continuation = {};
        do {
            const response = await api.post({
                action: "query",
                assertuser: wgUserName,
                format: "json",
                list: "usercontribs",
                ucuser: target,
                ucprop: `title|flags${isPatrolViewable ? "|patrolled" : ""}`,
                uclimit: "max",
                ...continuation,
            });
            list.push(...response.query.usercontribs);
            continuation = response.continue;
            if (continuation) {
                loading.append("…");
            }
        } while (continuation);
        return { site, namespaces, api, isPatrolViewable, list };
    };

    const query = async (mode) => {
        const merged = mode === "merged";
        const siteName = siteNames[mode];
        const loading = $("<span role='status'>").text(wgULS(`正在查询${siteName}……`, `正在查詢${siteName}……`));
        p.empty().append(loading);
        const sites = merged ? ["zh", "commons"] : [mode];
        // 两边都完成才显示合计。失败后等另一路结束，避免重试同时启动重复分页。
        const results = await Promise.allSettled(sites.map((site) => readSite(site, loading)));
        const failed = results.flatMap((result, i) => result.status === "rejected" ? [{ site: sites[i], error: result.reason }] : []);
        if (failed.length > 0) {
            mw.log.warn("[QueryContributions] 查询贡献失败", failed);
            const failedNames = failed.map(({ site }) => siteNames[site]).join("、");
            p.empty().append($("<p role='alert'>").text(`${wgULS("无法查询", "無法查詢")}${failedNames}${wgULS("贡献，请确认已登录对应站点后重试。", "貢獻，請確認已登入對應站點後重試。")}`), controls);
            return;
        }
        const data = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
        const isPatrolViewable = data.every((site) => site.isPatrolViewable);
        const nslist = new Map();
        const readNamespace = (namespaces, id) => {
            const namespace = namespaces[id];
            if (!nslist.has(id)) {
                const name = id === 0 ? mw.msg("blanknamespace") : upperFirstCase(namespace?.name || String(id));
                nslist.set(id, { id, name, count: 0, patrolled: 0, autopatrolled: 0, "new": 0, distinct: new Set() });
            }
            return nslist.get(id);
        };
        const globalInfo = { count: 0, patrolled: 0, autopatrolled: 0, "new": 0, distinct: new Set() };
        for (const { site, namespaces, list } of data) {
            globalInfo.count += list.length;
            for (const item of list) {
                const stats = readNamespace(namespaces, item.ns);
                stats.count++;
                for (const flag of ["patrolled", "autopatrolled", "new"]) {
                    if (Reflect.has(item, flag)) {
                        stats[flag]++;
                        globalInfo[flag]++;
                    }
                }
                // 两站同名页面仍是两个不同页面。
                const page = `${site}:${item.title}`;
                stats.distinct.add(page);
                globalInfo.distinct.add(page);
            }
        }
        let githubEdits = { generatedAt: undefined, rows: [] };
        const chinese = data.find(({ site }) => site === "zh");
        if (chinese) {
            const { query: { pages } } = await chinese.api.post({
                action: "query",
                assertuser: wgUserName,
                titles: "MediaWiki:GHIAHistory.json",
                prop: "revisions",
                rvprop: ["content"],
                rvslots: "main",
                rvlimit: 1,
                rvdir: "older",
                formatversion: 2,
            });
            const content = pages[0]?.revisions?.[0]?.slots?.main?.content;
            if (typeof content === "string") {
                try {
                    // 文件结构由 scripts/generateCommitsHistory/summarizeHistory.js 定义并与此处耦合：
                    // 三个时间范围的计数在生成时算好，这里只读取，不重新计算。
                    // 页面可能仍是旧的逐提交数组（新文件尚未部署），那时没有 users，按没有记录处理。
                    const history = JSON.parse(content);
                    const entry = history?.users?.[`U:${target}`];
                    const readCounts = (counts) => ["all", "365d", "180d"].every((range) => typeof counts?.[range] === "number") ? counts : undefined;
                    const interfaceCounts = readCounts(entry?.interface);
                    const widgetCounts = readCounts(entry?.widget);
                    // 中文站单查保留原来的 GitHub 统计；合并时单列，不计入两站的站内编辑。
                    if (!merged) {
                        if (interfaceCounts?.all) {
                            readNamespace(chinese.namespaces, 8).count += interfaceCounts.all;
                        }
                        const widgetNamespace = localSite === "zh" ? mw.config.get("wgNamespaceIds")?.widget : Number(Object.keys(chinese.namespaces).find((id) => chinese.namespaces[id].canonical?.toLowerCase() === "widget"));
                        if (Number.isInteger(widgetNamespace) && widgetCounts?.all) {
                            readNamespace(chinese.namespaces, widgetNamespace).count += widgetCounts.all;
                        }
                    }
                    githubEdits = {
                        generatedAt: typeof history?.generatedAt === "string" ? history.generatedAt : undefined,
                        rows: [[wgULS("界面代码", "介面程式碼"), interfaceCounts], ["Widget", widgetCounts]].filter(([, counts]) => counts && Object.values(counts).some((count) => count > 0)),
                    };
                } catch (error) {
                    mw.log.warn("Failed to parse MediaWiki:GHIAHistory.json", error);
                }
            }
        }
        const statisticsTable = $('<table class="wikitable sortable"><thead><tr></tr></thead><tbody></tbody></table>');
        statisticsTable.find("thead tr").append([
            wgULS("命名空间", "命名空間"),
            wgULS("编辑次数", "編輯次數"),
            ...isPatrolViewable ? [wgULS("被巡查次数", "被巡查次數"), wgULS("被手动巡查次数", "被手動巡查次數")] : [],
            wgULS("不同页面数量", "不同頁面數量"),
            wgULS("创建页面数量", "建立頁面數量"),
        ].map((label) => $("<th>").text(label)));
        const table = statisticsTable.find("tbody");
        const summary = merged ? wgULS("该用户在两站未被删除的编辑", "該使用者在兩站未被刪除的編輯") : wgULS(`该用户在${siteName}未被删除的编辑`, `該使用者在${siteName}未被刪除的編輯`);
        const patrolSummary = isPatrolViewable
            ? wgULS(
                `（其中有 ${globalInfo.patrolled} 次编辑被巡查，${globalInfo.patrolled - globalInfo.autopatrolled} 次编辑被手动巡查（注：通过 API 编辑不会自动巡查））`,
                `（其中有 ${globalInfo.patrolled} 次編輯被巡查，${globalInfo.patrolled - globalInfo.autopatrolled} 次編輯被手動巡查（註：透過 API 編輯不會自動巡查））`,
            )
            : "";
        p.text(wgULS(
            `${summary}共有 ${globalInfo.count} 次${patrolSummary}，共编辑 ${globalInfo.distinct.size} 个不同页面，创建了 ${globalInfo.new} 个页面。按命名空间划分如下：`,
            `${summary}共有 ${globalInfo.count} 次${patrolSummary}，共編輯 ${globalInfo.distinct.size} 個不同頁面，建立了 ${globalInfo.new} 個頁面。依命名空間劃分如下：`,
        ));

        const chartData = [];
        Array.from(nslist.values()).sort((a, b) => a.id - b.id).forEach(({ id, name, count, patrolled, autopatrolled, distinct, "new": newCount }) => {
            const values = [count, ...isPatrolViewable ? [patrolled, patrolled - autopatrolled] : [], distinct.size, newCount];
            table.append($("<tr>").append($("<td>").attr("data-sort-value", id).text(name), values.map((value) => $("<td>").text(value))));
            chartData.push({ value: count, name });
        });
        p.append(table.closest("table"));
        if (typeof table.closest("table").tablesorter === "function") {
            table.closest("table").tablesorter();
        }
        if (githubEdits.rows.length > 0) {
            // 统计时间按北京时间显示，不随访问者所在时区变化；generatedAt 缺失或无法解析时标题不写统计时间
            const generatedAt = new Date(githubEdits.generatedAt);
            const validGeneratedAt = !Number.isNaN(generatedAt.getTime());
            const parts = validGeneratedAt ? Object.fromEntries(new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(generatedAt).filter(({ type }) => type !== "literal").map(({ type, value }) => [type, value])) : {};
            const githubTable = $('<table class="wikitable"><caption></caption><thead><tr></tr></thead><tbody></tbody></table>');
            githubTable.find("thead tr").append([
                wgULS("类型", "類型"),
                wgULS("总数", "總數"),
                wgULS("过去365日内", "過去365日內"),
                wgULS("过去180日内", "過去180日內"),
            ].map((label) => $("<th>").text(label)));
            const title = wgULS("来自 GitHub 仓库的编辑", "來自 GitHub 儲存庫的編輯");
            const timeNote = validGeneratedAt ? `（${wgULS("统计于", "統計於")} ${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}）` : "";
            githubTable.find("caption").text(`${title}${timeNote}`);
            const githubTableBody = githubTable.find("tbody");
            for (const [type, counts] of githubEdits.rows) {
                githubTableBody.append($("<tr>").append([type, counts.all, counts["365d"], counts["180d"]].map((text) => $("<td>").text(text))));
            }
            p.append(githubTable);
        }
        p.append($('<button id="toChartQueryContributions" class="cdx-button cdx-button--action-progressive">').text(wgULS("显示饼图", "顯示圓餅圖")));
        p.find("#toChartQueryContributions").on("click", async (e) => {
            $(e.target).remove();
            p.append($('<div id="contributionChart" style="width:100%;height:400px;">').text(wgULS("加载中……", "載入中……")));
            const container = document.getElementById("contributionChart");
            try {
                // ECharts 约 1.12 MB（未压缩），慢网给每个下载源稍多一点时间。
                await libCachedCode.loadFirst([
                    "https://registry.npmmirror.com/echarts/6.1.0/files/dist/echarts.min.js",
                    ...libCachedCode.jsDelivrURLs("https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.min.js"),
                ], (url) => libCachedCode.injectCachedCode(url, "script", 15000));
            } catch (error) {
                container.textContent = wgULS("图表加载失败。", "圖表載入失敗。");
                console.error("[QueryContributions] 加载 ECharts 失败", error);
                return;
            }
            const darkModeQuery = window.matchMedia("(prefers-color-scheme: dark)");
            const isDarkMode = () => {
                const { classList } = document.documentElement;
                return classList.contains("dark")
                    || classList.contains("skin-theme-clientpref-night")
                    || classList.contains("skin-theme-clientpref-os") && darkModeQuery.matches;
            };
            const getBorderColor = (dark) => getComputedStyle(document.body).getPropertyValue("--moe-background-color-card").trim() || (dark ? "#101418" : "#fff");
            let lastDark = isDarkMode();
            let lastBorderColor = getBorderColor(lastDark);
            const chart = echarts.init(container, lastDark ? "dark" : "default");
            chart.setOption({
                backgroundColor: "transparent",
                tooltip: {
                    trigger: "item",
                    formatter: "{c} ({d}%)",
                },
                toolbox: {
                    show: true,
                    feature: {
                        saveAsImage: {
                            excludeComponents: ["toolbox"],
                        },
                    },
                },
                legend: {
                    top: "5%",
                    left: "center",
                },
                series: [
                    {
                        name: wgULS("用户贡献分布", "使用者貢獻分布"),
                        type: "pie",
                        radius: ["40%", "70%"],
                        avoidLabelOverlap: false,
                        itemStyle: {
                            borderRadius: 10,
                            borderColor: lastBorderColor,
                            borderWidth: 2,
                        },
                        label: {
                            show: false,
                            position: "center",
                        },
                        emphasis: {
                            label: {
                                show: true,
                                fontSize: "40",
                                fontWeight: "bold",
                            },
                        },
                        labelLine: {
                            show: false,
                        },
                        data: chartData,
                    },
                ],
            });
            const applyTheme = () => {
                const dark = isDarkMode();
                const borderColor = getBorderColor(dark);
                if (dark === lastDark && borderColor === lastBorderColor) {
                    return;
                }
                lastDark = dark;
                lastBorderColor = borderColor;
                chart.setTheme(dark ? "dark" : "default");
                chart.setOption({
                    backgroundColor: "transparent",
                    series: [{ itemStyle: { borderColor } }],
                });
            };
            new MutationObserver(applyTheme).observe(document.documentElement, {
                attributes: true,
                attributeFilter: ["class"],
            });
            darkModeQuery.addEventListener("change", applyTheme);
            $(window).on("resize", () => chart.trigger("resize"));
        });
    };
    const start = async (mode) => {
        controls.detach();
        try {
            await query(mode);
        } catch (error) {
            mw.log.warn("[QueryContributions] 查询贡献失败", error);
            p.empty().append($("<p role='alert'>").text(wgULS("无法生成贡献统计，请重试。", "無法產生貢獻統計，請重試。")), controls);
        }
    };
    controls.find("#confirmQueryContributions").on("click", () => start("zh"));
    controls.find("#queryCommonsContributions").on("click", () => start("commons"));
    controls.find("#queryMergedContributions").on("click", () => start("merged"));
    controls.find("#cancelQueryContributions").on("click", () => {
        p.remove();
    });
    p.append(controls);
});
