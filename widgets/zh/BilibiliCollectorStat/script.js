"use strict";
window.RLQ ||= [];
window.RLQ.push([["moment", "jquery"], async () => {
    /* const DEBUGMODE = mw.config.get("wgUserId") === 69859;
    const dbLatencyTypes = ["ping", "show", "insert", "select", "update", "create", "drop"];
    const dbLatencyTypeOrder = (type) => dbLatencyTypes.includes(type) ? dbLatencyTypes.indexOf(type) : 999;
    const latencyDataOrder = ["sampleSize", "average", "variance", "min", "median", "p90", "p95", "p99", "max"];
    const latencyDataName = {
        sampleSize: "样本量",
        average: "平均值",
        variance: "方差",
        min: "最小值",
        median: "中位数",
        p90: "第90个百分位",
        p95: "第95个百分位",
        p99: "第99个百分位",
        max: "最大值",
    }; */
    const helper = {
        sendError: (error) => {
            console.error("widget:BilibiliCount", error.type, "occurred:", error.information);
            let t = "";
            for (const i in error) {
                t += `\n${i}: ${JSON.stringify(error[i], undefined, 4)}`;
            }
            alert(`BilibiliCount 运行错误：${t}`);
        },
        createStatsCell: (total) => $("<td>").append(
            $("<dl>").append($("<dt>").text("Total:"), $("<dd>").text(`${total}`)),
            $("<hr>"),
            $("<b>").text("top20:"),
        ),
        entriesToTable: (json) => {
            const table = $("<table>").addClass("wgBilibiliCountStatCollectorEntriesTable");
            const tbody = $("<tbody>").appendTo(table);
            json.forEach(([first, last]) => {
                const tdRow = $("<tr>");
                const firstTd = $("<td>");
                if (first instanceof $) {
                    firstTd.append(first);
                } else {
                    firstTd.text(first);
                }
                tdRow.append(firstTd).append($("<td>").text(": ")).append($("<td>").text(`${last}`)).appendTo(tbody);
            });
            return table;
        },
    };
    try {
        const target = $("#wgBilibiliCountStatCollector");
        const statsResult = await $.get("https://moegirlpedia.annangela.cn/bilibiliCollector/stats");
        if (statsResult && statsResult?.query?.code === 0) {
            const table = $("<table>").addClass("wikitable");
            const caption = $("<caption>").text(moment(statsResult.query.stats.time).format("LLL"));
            table.prepend(caption).appendTo(target.empty());
            for (const k of Object.keys(statsResult.query.stats).filter((k) => k !== "id")) {
                switch (k) {
                    /* case "dbLatency": {
                        headRowTop.append($("<th>").text(k));
                        const td = $("<td>");
                        const order = Object.keys(localCache.query.stats[k]).sort((a, b) => dbLatencyTypeOrder(a) - dbLatencyTypeOrder(b));
                        order.forEach((type, index) => {
                            if (index > 0) {
                                td.append("<hr>");
                            }
                            td.append(`<b>${type}:</b>`).append(helper.entriesToTable(Object.entries(localCache.query.stats[k][type]).sort(([a], [b]) => latencyDataOrder.indexOf(a) - latencyDataOrder.indexOf(b)).map(([k, v]) => [k in latencyDataName ? latencyDataName[k] : k, v])));
                        });
                        bodyRow.append(td);
                        break;
                    }
                    case "biliLatency": {
                        headRowTop.append($("<th>").text(k));
                        const td = $("<td>");
                        const order = Object.keys(localCache.query.stats[k]).sort();
                        order.forEach((type, index) => {
                            if (index > 0) {
                                td.append("<hr>");
                            }
                            td.append(`<b>${type}:</b>`).append(helper.entriesToTable(Object.entries(localCache.query.stats[k][type]).sort(([a], [b]) => latencyDataOrder.indexOf(a) - latencyDataOrder.indexOf(b)).map(([k, v]) => [k in latencyDataName ? latencyDataName[k] : k, v])));
                        });
                        bodyRow.append(td);
                        break;
                    } */
                    /* case "entrypoint": {
                        headRowTop1.append($("<th>").attr("rowspan", "2").text(k));
                        const td = $("<td>");
                        statsResult.query.stats[k].forEach(({ name, success_count, failed_count }, index) => {
                            if (index > 0) {
                                td.append("<hr>");
                            }
                            td.append(`<b>${name}:</b>`).append(helper.entriesToTable([["success_count", success_count], ["failed_count", failed_count]]));
                        });
                        bodyRow1.append(td);
                        break;
                    } */
                    /* case "UP": {
                        headRowTop.append($("<th>").text(k));
                        const td = $("<td>");
                        td.html(`<dl><dt>Total:</dt><dd>${statsResult.query.stats[k].total}</dl><hr><b>top20:</b>`);
                        const UPInfo = await $.get(`https://moegirlpedia.annangela.cn/bilibiliCollector/UP?mid=${encodeURIComponent(statsResult.query.stats[k].top20.map(([mid]) => mid).join("|"))}`);
                        td.append(helper.entriesToTable(statsResult.query.stats[k].top20.map(([mid, count]) => [$("<a>").attr({
                            href: `https://space.bilibili.com/${encodeURI(mid)}`,
                            target: "_blank",
                            rel: "nofollow noreferrer noopener",
                        }).addClass("external text").text(`${UPInfo.query.users.mid[mid].data.name}`), count])));
                        bodyRow.append(td);
                        break;
                    }
                    case "Video": {
                        headRowTop.append($("<th>").text(k));
                        const td = $("<td>");
                        td.html(`<dl><dt>Total:</dt><dd>${statsResult.query.stats[k].total}</dl><hr><b>top20:</b>`);
                        td.append(helper.entriesToTable(statsResult.query.stats[k].top20.map(([id, count]) => [$("<a>").attr({
                            href: `https://www.bilibili.com/video/${encodeURI(id)}`,
                            target: "_blank",
                            rel: "nofollow noreferrer noopener",
                        }).addClass("external text").text(id), count])));
                        bodyRow.append(td);
                        break;
                    } */
                    case "stats": {
                        for (const i of Object.keys(statsResult.query.stats[k]).sort()) {
                            const table = $("<table>").addClass("wikitable");
                            const head = $("<thead>");
                            const headRowTop = $("<tr>").appendTo(head);
                            const headRowBottom = $("<tr>").appendTo(head);
                            const body = $("<tbody>");
                            const bodyRow = $("<tr>").appendTo(body);
                            table.append(head).append(body).appendTo(target);
                            const stat = statsResult.query.stats[k][i];
                            const th = $("<th>").text(i);
                            headRowTop.append(th);
                            let colspan = 0;
                            if (Reflect.has(stat, "UP")) {
                                colspan++;
                                headRowBottom.append($("<th>").text("UP"));
                                const td = helper.createStatsCell(stat.UP.total);
                                const needUPInfo = stat.UP.top20.filter(([, , name]) => !name).map(([mid]) => mid);
                                const UPInfo = needUPInfo.length === 0 ? {} : await $.get(`https://moegirlpedia.annangela.cn/${encodeURIComponent(i)}Collector/UP?mid=${encodeURIComponent(needUPInfo.join("|"))}`);
                                td.append(helper.entriesToTable(stat.UP.top20.map(([mid, count, name]) => [$("<a>").attr({
                                    href: `https://space.bilibili.com/${encodeURIComponent(mid)}`,
                                    target: "_blank",
                                    rel: "nofollow noreferrer noopener",
                                }).addClass("external text").text(`${name || UPInfo.query?.users?.mid?.[mid]?.data?.name || mid}`), count])));
                                bodyRow.append(td);
                            }
                            if (Reflect.has(stat, "Channel")) {
                                colspan++;
                                headRowBottom.append($("<th>").text("Channel"));
                                const td = helper.createStatsCell(stat.Channel.total);
                                const needChannelInfo = stat.Channel.top20.filter(([, , name]) => !name).map(([target]) => target);
                                const ChannelInfo = needChannelInfo.length === 0 ? {} : await $.get(`https://moegirlpedia.annangela.cn/${encodeURIComponent(i)}Collector/channel?target=${encodeURIComponent(needChannelInfo.join("|"))}`);
                                td.append(helper.entriesToTable(stat.Channel.top20.map(([target, count, name]) => [$("<a>").attr({
                                    href: `https://www.youtube.com/channel/${encodeURIComponent(target)}`,
                                    target: "_blank",
                                    rel: "nofollow noreferrer noopener",
                                }).addClass("external text").text(`${name || ChannelInfo.query?.channels?.[target]?.data?.title || ChannelInfo.query?.channel?.[target]?.data?.title || target}`), count])));
                                bodyRow.append(td);
                            }
                            if (Reflect.has(stat, "Video")) {
                                colspan++;
                                headRowBottom.append($("<th>").text("Video"));
                                const td = helper.createStatsCell(stat.Video.total);
                                if (i === "youtube") {
                                    const needVideoInfo = stat.Video.top20.filter(([, , name]) => !name).map(([entry]) => entry);
                                    const VideoInfo = needVideoInfo.length === 0 ? {} : await $.get(`https://moegirlpedia.annangela.cn/youtubeCollector/video?target=${encodeURIComponent(needVideoInfo.join("|"))}`);
                                    td.append(helper.entriesToTable(stat.Video.top20.map(([id, count, title]) => [$("<a>").attr({
                                        href: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
                                        target: "_blank",
                                        rel: "nofollow noreferrer noopener",
                                    }).addClass("external text").text(`${title || VideoInfo.query?.videos?.[id]?.data?.title || id}`), count])));
                                } else if (i === "bilibili") {
                                    const needVideoInfo = stat.Video.top20.filter(([, , name]) => !name).map(([entry]) => entry);
                                    const needVideoInfoAid = needVideoInfo.filter((n) => /^av/i.test(n)).map((n) => n.slice(2));
                                    const needVideoInfoBvid = needVideoInfo.filter((n) => /^bv/i.test(n)).map((n) => n.slice(2));
                                    const VideoInfo = needVideoInfo.length === 0 ? {} : await $.get(`https://moegirlpedia.annangela.cn/bilibiliCollector/video?aid=${encodeURIComponent(needVideoInfoAid.join("|"))}&bvid=${encodeURIComponent(needVideoInfoBvid.join("|"))}`);
                                    td.append(helper.entriesToTable(stat.Video.top20.map(([id, count, title]) => [$("<a>").attr({
                                        href: `https://www.bilibili.com/video/${encodeURIComponent(id)}`,
                                        target: "_blank",
                                        rel: "nofollow noreferrer noopener",
                                    }).addClass("external text").text(`${title || VideoInfo.query?.videos?.[/^av/i.test(id) ? "aid" : "bvid"]?.[id.slice(2)]?.data?.title || id}`), count])));
                                } else {
                                    const needVideoInfo = stat.Video.top20.filter(([, , name]) => !name).map(([entry]) => entry);
                                    const VideoInfo = needVideoInfo.length === 0 ? {} : await $.get(`https://moegirlpedia.annangela.cn/niconicoCollector/video?target=${encodeURIComponent(needVideoInfo.join("|"))}`);
                                    td.append(helper.entriesToTable(stat.Video.top20.map(([id, count, title]) => [$("<a>").attr({
                                        href: `https://www.nicovideo.jp/watch/${encodeURIComponent(id)}`,
                                        target: "_blank",
                                        rel: "nofollow noreferrer noopener",
                                    }).addClass("external text").text(`${title || VideoInfo.query?.videos?.[id]?.data?.title || id}`), count])));
                                }
                                bodyRow.append(td);
                            }
                            th.attr({ colspan });
                        }
                    }
                }
            }
        } else {
            target.text("（暂无数据）");
            helper.sendError({
                type: "backend_error",
                information: {
                    result: statsResult,
                },
            });
        }
    } catch (e) {
        helper.sendError({
            type: "throw_error",
            information: {
                name: e.name,
                message: e.message,
                stack: e.stack?.split?.("\n")?.[1]?.trim?.() || e,
            },
        });
    }
}]);
