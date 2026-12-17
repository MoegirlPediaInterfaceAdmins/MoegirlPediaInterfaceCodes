// remake by [[User:Leranjun]]
"use strict";
$(() => (async () => {
    if (mw.config.get("wgCanonicalSpecialPageName") !== "Contributions") {
        return;
    }
    const target = (document.querySelector('[name="target"]') || {}).value;
    if (typeof target !== "string" || target.length === 0) {
        return;
    }
    const userRights = await mw.user.getRights();
    const upperFirstCase = (s) => /^[a-z]/.test(s) ? s.substring(0, 1).toUpperCase() + s.substring(1) : s;
    const localApi = new mw.Api();
    const isMainSite = ["zh.moegirl.org.cn", "mzh.moegirl.org.cn"].includes(location.hostname);
    const { wgUserName, libLocalizedNamespaces } = mw.config.get(["wgUserName", "libLocalizedNamespaces"]);
    const p = $('<div class="cdx-card" style="background-color:transparent;display:block"><span class="cdx-card__text"><span class="cdx-card__text__title">用户贡献分布</span><span class="cdx-card__text__description">是否需要加载用户贡献分布（对编辑数量较多的用户慎重使用！）</span><div><button id="confirmQueryContributions" class="cdx-button cdx-button--action-progressive">确认</button> <button id="cancelQueryContributions" class="cdx-button cdx-button--action-destructive">取消</button></div></span></div>').insertAfter("#mw-content-text > .mw-htmlform-ooui-wrapper");
    const controls = p.children().detach();
    if (isMainSite) {
        $('<button type="button" id="queryCommonsContributions" class="cdx-button">').text(wgULS("查询共享站", "查詢共享站")).insertAfter(controls.find("#confirmQueryContributions")).before(" ");
    }
    const query = async (shared) => {
        const siteName = shared ? "共享站" : "本站";
        p.empty().append($("<span role='status'>").text(`正在查询${siteName}……`));
        const api = shared ? new mw.ForeignApi("https://commons.moegirl.org.cn/api.php", { ajax: { timeout: 30000 } }) : localApi;
        let namespaces = libLocalizedNamespaces;
        let rights = userRights;
        if (shared) {
            // 权限与命名空间取自被查询站，不沿用主站配置。
            const { query: { namespaces: remoteNamespaces, userinfo } } = await api.get({
                action: "query",
                meta: "siteinfo|userinfo",
                siprop: "namespaces",
                uiprop: "rights",
                assertuser: wgUserName,
                formatversion: 2,
            });
            namespaces = Object.fromEntries(Object.values(remoteNamespaces).map(({ id, name }) => [id, name]));
            rights = userinfo.rights;
        }
        const isUnderRateLimit = !rights.includes("apihighlimits");
        const isPatrolViewable = rights.includes("patrol") || rights.includes("patrolmarks");
        const loading = p.find("[role='status']");
        loading.text(`正在查询${siteName}${isUnderRateLimit ? "（没有 apihighlimits 权限，可能需要较长时间）" : ""}……`);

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
                loading[0].append("…");
            }
        } while (continuation);
        const emptyNamespace = () => ({ count: 0, patrolled: 0, autopatrolled: 0, "new": 0, distinct: new Set() });
        const nslist = Object.fromEntries(Object.keys(namespaces).map((key) => [key, emptyNamespace()]));
        const globalInfo = { patrolled: 0, autopatrolled: 0, "new": 0, distinct: new Set() };
        list.forEach((item) => {
            nslist[item.ns] ??= emptyNamespace();
            nslist[item.ns].count++;
            if (Reflect.has(item, "patrolled")) {
                nslist[item.ns].patrolled++;
                globalInfo.patrolled++;
            }
            if (Reflect.has(item, "autopatrolled")) {
                nslist[item.ns].autopatrolled++;
                globalInfo.autopatrolled++;
            }
            if (Reflect.has(item, "new")) {
                nslist[item.ns].new++;
                globalInfo.new++;
            }
            nslist[item.ns].distinct.add(item.title);
            globalInfo.distinct.add(item.title);
        });
        let githubEdits = { generatedAt: undefined, rows: [] };
        if (!shared && isMainSite) {
            const { query: { pages } } = await api.post({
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
                    nslist[8].count += interfaceCounts?.all ?? 0;
                    const widgetNamespace = mw.config.get("wgNamespaceIds")?.widget;
                    if (typeof widgetNamespace === "number" && Reflect.has(nslist, widgetNamespace)) {
                        nslist[widgetNamespace].count += widgetCounts?.all ?? 0;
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
        const table = $(`<table class="wikitable sortable"><thead><tr><th>命名空间</th><th>编辑次数</th>${isPatrolViewable ? "<th>被巡查次数</th><th>被手动巡查次数</th>" : ""}<th>不同页面数量</th><th>创建页面数量</th></tr></thead><tbody></tbody></table>`).find("tbody");
        p.text(`该用户在${siteName}未被删除的编辑共有 ${list.length} 次${isPatrolViewable ? `（其中有 ${globalInfo.patrolled} 次编辑被巡查，${globalInfo.patrolled - globalInfo.autopatrolled} 次编辑被手动巡查（注：通过api编辑不会自动巡查））` : ""}，共编辑 ${globalInfo.distinct.size} 个不同页面，创建了 ${globalInfo.new} 个页面。按命名空间划分如下：`);

        const chartData = [];
        Object.entries(nslist).filter(([, { count }]) => count > 0).sort(([a], [b]) => a - b).forEach(([nsnumber, { count, patrolled, autopatrolled, distinct, "new": newCount }]) => {
            const name = +nsnumber === 0 ? mw.msg("blanknamespace") : upperFirstCase(namespaces[nsnumber] || String(nsnumber));
            const values = [count, ...isPatrolViewable ? [patrolled, patrolled - autopatrolled] : [], distinct.size, newCount];
            table.append($("<tr>").append($("<td>").attr("data-sort-value", nsnumber).text(name), values.map((value) => $("<td>").text(value))));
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
        p.append("<button id=\"toChartQueryContributions\" class=\"cdx-button cdx-button--action-progressive\">显示饼图</button>");
        p.find("#toChartQueryContributions").on("click", async (e) => {
            $(e.target).remove();
            p.append('<div id="contributionChart" style="width:100%;height:400px;">加载中……</div>');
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
            const chart = echarts.init(container);
            chart.setOption({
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
                        name: "用户贡献分布",
                        type: "pie",
                        radius: ["40%", "70%"],
                        avoidLabelOverlap: false,
                        itemStyle: {
                            borderRadius: 10,
                            borderColor: "#fff",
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
            $(window).on("resize", () => chart.trigger("resize"));
        });
    };
    const start = async (shared) => {
        controls.detach();
        try {
            await query(shared);
        } catch (error) {
            mw.log.warn("[QueryContributions] 查询贡献失败", error);
            p.empty().append($("<p role='alert'>").text(shared ? wgULS("无法查询共享站贡献，请确认已登录共享站后重试。", "無法查詢共享站貢獻，請確認已登入共享站後重試。") : wgULS("无法查询本站贡献，请重试。", "無法查詢本站貢獻，請重試。")), controls);
        }
    };
    controls.find("#confirmQueryContributions").on("click", () => start(false));
    controls.find("#queryCommonsContributions").on("click", () => start(true));
    controls.find("#cancelQueryContributions").on("click", () => {
        p.remove();
    });
    p.append(controls);
})());
