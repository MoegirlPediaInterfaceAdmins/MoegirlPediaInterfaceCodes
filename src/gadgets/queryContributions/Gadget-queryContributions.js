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
    const isUnderRateLimit = !userRights.includes("apihighlimits");
    const isPatrolViewable = userRights.includes("patrol") || userRights.includes("patrolmarks");
    const upperFirstCase = (s) => /^[a-z]/.test(s) ? s.substring(0, 1).toUpperCase() + s.substring(1) : s;
    const api = new mw.Api();
    const { wgUserName, libLocalizedNamespaces } = mw.config.get(["wgUserName", "libLocalizedNamespaces"]);
    const p = $('<div class="cdx-card" style="background-color:transparent;display:block"><span class="cdx-card__text"><span class="cdx-card__text__title">用户贡献分布</span><span class="cdx-card__text__description">是否需要加载用户贡献分布（对编辑数量较多的用户慎重使用！）</span><div><button id="confirmQueryContributions" class="cdx-button cdx-button--action-progressive">确认</button> <button id="cancelQueryContributions" class="cdx-button cdx-button--action-destructive">取消</button></div></span></div>').insertAfter("#mw-content-text > .mw-htmlform-ooui-wrapper");
    p.find("#confirmQueryContributions").on("click", async () => {
        p.text(`加载中${isUnderRateLimit ? "（由于您没有“在API查询中使用更高的上限”[apihighlimits]权限，本次加载将需要较长时间，请稍等）" : ""}……`);
        const list = await (async () => {
            const result = [];
            const eol = Symbol();
            let uccontinue = undefined;
            while (uccontinue !== eol) {
                const _result = await api.post({
                    action: "query",
                    assertuser: wgUserName,
                    format: "json",
                    list: "usercontribs",
                    ucuser: target,
                    ucprop: `title|flags${isPatrolViewable ? "|patrolled" : ""}`,
                    uccontinue,
                    uclimit: "max",
                });
                if (_result.continue) {
                    uccontinue = _result.continue.uccontinue;
                    p[0].innerText += "…";
                } else {
                    uccontinue = eol;
                }
                result.push(..._result.query.usercontribs);
            }
            return result;
        })();
        const nslist = Object.fromEntries(Object.keys(libLocalizedNamespaces).map((key) => [key, { count: 0, patrolled: 0, autopatrolled: 0, "new": 0, distinct: new Set() }]));
        const globalInfo = { patrolled: 0, autopatrolled: 0, "new": 0, distinct: new Set() };
        list.forEach((item) => {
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
        let GHIAEditCount = 0;
        if (["zh.moegirl.org.cn", "mzh.moegirl.org.cn"].includes(location.hostname)) {
            const { query: { pages: [{ revisions: [{ content }] }] } } = await api.post({
                action: "query",
                assertuser: wgUserName,
                titles: "MediaWiki:GHIAHistory.json",
                prop: "revisions",
                rvprop: ["content"],
                rvlimit: 1,
                rvdir: "older",
                formatversion: 2,
            });
            const GHIAHistory = JSON.parse(content);
            // changedFiles 的计数口径由 scripts/generateCommitsHistory/index.js 定义并
            // 与此处耦合：只计有实际行数变化（或 binary 变化）的文件，纯重命名提交以
            // changedFiles: 0 入库（对求和与 > 0 判断均无影响），避免重命名密集提交
            // 膨胀此处的编辑数。
            GHIAEditCount = Reflect.has(GHIAHistory, `U:${target}`) ? GHIAHistory[`U:${target}`].reduce((p, { changedFiles }) => p + changedFiles, 0) : 0;
            nslist[8].count += GHIAEditCount;
        }
        const table = $(`<table class="wikitable sortable"><thead><tr><th>命名空间</th><th>编辑次数</th>${isPatrolViewable ? "<th>被巡查次数</th><th>被手动巡查次数</th>" : ""}<th>不同页面数量</th>><th>创建页面数量</th></tr></thead><tbody></tbody></table>`).find("tbody");
        p.html(`该用户在本站未被删除的编辑共有 ${list.length} 次${isPatrolViewable ? `（其中有 ${globalInfo.patrolled} 次编辑被巡查，${globalInfo.patrolled - globalInfo.autopatrolled} 次编辑被手动巡查（注：通过api编辑不会自动巡查））` : ""}，共编辑 ${globalInfo.distinct.size} 个不同页面，创建了 ${globalInfo.new} 个页面。按命名空间划分如下：`);

        const chartData = [];
        Object.entries(nslist).filter(([, { count }]) => count > 0).sort(([a], [b]) => a - b).forEach(([nsnumber, { count, patrolled, autopatrolled, distinct, "new": newCount }]) => {
            table.append(`<tr><td data-sort-value="${nsnumber}">${+nsnumber === 0 ? mw.msg("blanknamespace") : upperFirstCase(libLocalizedNamespaces[+nsnumber])}</td><td>${count}</td>${isPatrolViewable ? `<td>${patrolled}</td><td>${patrolled - autopatrolled}</td>` : ""}<td>${distinct.size}</td><td>${newCount}</td></tr>`);
            chartData.push({ value: count, name: +nsnumber === 0 ? mw.msg("blanknamespace") : upperFirstCase(libLocalizedNamespaces[+nsnumber]) });
        });
        p.append(table.closest("table"));
        if (typeof table.closest("table").tablesorter === "function") {
            table.closest("table").tablesorter();
        }
        if (GHIAEditCount > 0) {
            const GHIAInfo = $("<p>");
            GHIAInfo.text(`注：来自 GHIA 库的未被删除的编辑共有 ${GHIAEditCount} 笔，这些编辑均会被视为 MediaWiki 命名空间下的编辑，且不会被统计为“被巡查”“被手动巡查”“不同页面”和“创建页面”。在 GHIA 库里对已被删除文件的编辑无法统计。`);
            p.append(GHIAInfo);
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
    });
    p.find("#cancelQueryContributions").on("click", () => {
        p.remove();
    });
})());
