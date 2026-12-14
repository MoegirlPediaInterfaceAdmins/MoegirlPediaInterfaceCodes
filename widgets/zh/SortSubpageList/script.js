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
                    const chunks = [];
                    let numeric = false;
                    for (let i = 0; i < t.length; i++) {
                        const char = t.charAt(i);
                        const code = char.charCodeAt(0);
                        if (code === 0) {
                            break;
                        }
                        const nextNumeric = code === 46 || code >= 48 && code <= 57;
                        if (chunks.length === 0 || nextNumeric !== numeric) {
                            chunks.push("");
                            numeric = nextNumeric;
                        }
                        chunks[chunks.length - 1] += char;
                    }
                    return chunks;
                };

                const aa = chunkify(a);
                const bb = chunkify(b);
                for (let i = 0; aa[i] && bb[i]; i++) {
                    if (aa[i] !== bb[i]) {
                        const c = Number(aa[i]),
                            d = Number(bb[i]);
                        if (!Number.isNaN(c) && !Number.isNaN(d)) {
                            return c - d;
                        }
                        return aa[i] > bb[i] ? 1 : -1;
                    }
                }
                return aa.length - bb.length;
            };

            const chineseNorm = (title) => {
                const normalized = title.replace(/([一二三四五六七八九])十([一二三四五六七八九])/g, "$1$2").replace(/十(?=[一二三四五六七八九])/g, "1").replace(/十/g, "10");
                return normalized.replace(/[一二三四五六七八九]/g, (c) => normalizationList[c]);
            };

            return (a, b) => {
                const na = chineseNorm(a);
                const nb = chineseNorm(b);
                return alphanum(na, nb);
            };
        })();
        const proposalSort = (() => {
            const methods = ["setFullYear", "setMonth", "setDate"];

            const parse = (text) => {
                const date = new Date(0);
                if (!text) {
                    return -1;
                }
                const match = text.match(/\((\d{4}\.\d{2}\.\d{2})\)/);
                if (!match?.[1]) {
                    return -1;
                }
                match[1].split(".").forEach((v, i) => {
                    date[methods[i]](v);
                });
                return date.getTime();
            };
            return (a, b) => parse(a) - parse(b);
        })();

        return (a, b, t) => {
            switch (t) {
                case "chinesenum":
                    return chinesenumSort(a, b);
                case "proposal":
                    return proposalSort(a, b);
                default:
                    throw new ReferenceError("Widget:SortSubpageList: Type is not defined");
            }
        };
    })();

    $(".subpagelist").each((_, table) => {
        const $table = $(table);
        const config = $table.find(".subpagelistConfig")[0];
        if (!config || !config.dataset || !config.dataset.sort) {
            return;
        }
        const $list = $table.find(".mw-prefixindex-list");
        const list = $list.find("li").toArray();
        list.sort((a, b) => sort($(a).text(), $(b).text(), config.dataset.sort));
        list.forEach((li) => {
            $list.append(li);
        });
    });
}]);
