"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    const sort = (() => {
        const chinesenumSort = (() => {
            const normalizationList = {
                一: "1",
                二: "2",
                三: "3",
                四: "4",
                五: "5",
                六: "6",
                七: "7",
                八: "8",
                九: "9",
            };
            const alphanum = (a, b) => {
                const chunkify = (t) => {
                    const tz = new Array();
                    let x = 0,
                        y = -1,
                        n = 0,
                        i, j;
                    while (i = (j = t.charAt(x++)).charCodeAt(0), !!i) {
                        const m = i === 46 || i >= 48 && i <= 57;
                        if (m !== n) {
                            tz[++y] = "";
                            n = m;
                        }
                        tz[y] += j;
                    }
                    return tz;
                };
                const aa = chunkify(a);
                const bb = chunkify(b);
                for (let x = 0; aa[x] && bb[x]; x++) {
                    if (aa[x] !== bb[x]) {
                        const c = Number(aa[x]),
                            d = Number(bb[x]);
                        if (Number.isFinite(c) && Number.isFinite(d) && c !== d) {
                            return c - d;
                        }
                        return aa[x] > bb[x] ? 1 : -1;
                    }
                }
                return aa.length - bb.length;
            };
            const chineseNorm = (_title) => {
                let title = _title.replace(/([一二三四五六七八九])十([一二三四五六七八九])/g, "$1$2").replace(/([一二三四五六七八九])十/g, (_, digit) => `${digit}0`).replace(/十(?=[一二三四五六七八九])/g, "1").replace(/十/g, "10");
                title = title.replace(/[一二三四五六七八九]/g, (c) => normalizationList[c]);
                return title;
            };
            return (a, b) => {
                const na = chineseNorm(a);
                const nb = chineseNorm(b);
                return alphanum(na, nb);
            };
        })();
        const proposalSort = (() => {
            const methods = ["setFullYear", "setMonth", "setDate"];
            const nowTime = new Date().getTime();
            const parse = ($ele, cB) => {
                const text = $ele.text();
                const isPinned = text.startsWith("【置顶】");
                if (!text) {
                    return -1;
                }
                const date = new Date(0);
                const match = Array.from(text.match(/\((\d{4}\.\d{1,2}\.\d{1,2})\)/) || []);
                if (!match[1]) {
                    return -1;
                }
                match[1].split(".").forEach((_v, i) => {
                    const v = +_v;
                    date[methods[i]](i === 1 ? v - 1 : v);
                });
                if (cB && (isPinned || date.getTime() > nowTime - 7 * 24 * 60 * 60 * 1000)) {
                    $ele.css("font-weight", "700");
                }
                return { time: date.getTime(), isPinned };
            };
            return (a, b, cB) => {
                const { time: aT, isPinned: aP } = parse(a, cB);
                const { time: bT, isPinned: bP } = parse(b, cB);
                if (cB) {
                    if (aP && !bP) {
                        return -1;
                    }
                    if (!aP && bP) {
                        return 1;
                    }
                }
                return aT - bT;
            };
        })();
        return (a, b, t, cB) => {
            switch (t) {
                case "chinesenum":
                    return chinesenumSort($(a).text(), $(b).text());
                case "proposal":
                    return proposalSort($(a), $(b), cB);
                default:
                    return 0;
            }
        };
    })();
    $(".subpagelist").each((_, ele) => {
        const $table = $(ele);
        const config = $table.find(".subpagelistConfig")[0];
        const $list = $table.find(".mw-prefixindex-list");
        const list = $list.find("li").toArray();
        if (config && config.dataset) {
            if (config.dataset.sort) {
                list.sort((a, b) => sort(a, b, config.dataset.sort, config.dataset.closeBolb === "true"));
            }
            if (config.dataset.blueborder) {
                const table = $("<table/>");
                table.addClass("mw-prefixindex-list-table");
                list.forEach((li, idx) => {
                    if (idx % 3 === 0) {
                        $("<tr/>").appendTo(table);
                    }
                    $("<td/>").append($(li).children()).appendTo(table.find("tr").last());
                });
                const lastRow = table.find("tr").last();
                const l = 3 - lastRow.find("td").length;
                for (let i = 0; i < l; i++) {
                    lastRow.append("<td/>");
                }
                $table.append(table);
                $list.remove();
            } else {
                list.forEach((li) => {
                    $list.append(li);
                });
                if (config.dataset.noAdditionalLineBreak === "true") {
                    const l = 3 - list.length % 3;
                    for (let i = 0; i < l; i++) {
                        $list.append("<br>"); // 黑科技，用 <br> 来调整
                    }
                }
            }
        }
    });
}]);
