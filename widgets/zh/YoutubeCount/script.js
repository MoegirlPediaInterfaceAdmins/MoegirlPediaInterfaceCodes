"use strict";
window.RLQ ||= [];
window.RLQ.push([["moment", "jquery", "mediawiki.base", "ext.gadget.site-lib"], async () => {
    await $.ready;
    const DEBUGMODE = mw.config.get("wgUserId") === 69859;
    const typelist = ["publishedAt", "title", "privacyStatus", "publicStatsViewable", "viewCount", "likeCount", "commentCount"];
    const formats = ["toFixed", "plain", "separate"];
    const map = Object.create(null);
    const textNode = (tag, text) => {
        const node = document.createElement(tag);
        node.textContent = text;
        return node;
    };
    const helper = {
        sendError: (error) => {
            console.error("widget:YoutubeCount", error.type, "occurred:", error.information);
            let t = "";
            for (const i in error) {
                t += `\n${i}: ${JSON.stringify(error[i], undefined, 4)}`;
            }
            if (error.type === "network" && error.information.status === 429) {
                $(".youtubeCount").text(`${wgUVS("YoutubeCount 运行错误：非常抱歉，但由于过多的请求，现已触发数据统计服务器的临时封禁措施。", "YoutubeCount 執行錯誤：非常抱歉，但由於過多的請求，現已觸發資料統計伺服器的臨時封鎖措施。")}\n${wgUVS("这可能是因为您短时间内打开了多个页面进而产生大量请求导致的，请等待1分钟后刷新本页面，并建议您打开相关数据统计页面时每次间隔1分钟，感谢您的合作！", "這可能是因為您短時間內打開了多個頁面進而產生大量請求導致的，請等待1分鐘後重新整理本頁面，並建議您開啟相關資料統計頁面時每次間隔1分鐘，感謝您的合作！")}`);
            } else {
                $(".youtubeCount").text(`YoutubeCount ${wgUVS("运行错误", "執行錯誤")}：${t}`);
            }
        },
        format: (__r, t, f, d) => {
            const _r = `${__r}`;
            let r;
            switch (t) {
                case "value":
                    switch (f) {
                        case "toFixed":
                            if (!/\D/.test(_r)) {
                                const n = +_r;
                                if (n > 10 ** 8) {
                                    r = `${(n / 10 ** 8).toFixed(Number.isInteger(d) ? d : 2)}${wgUVS("亿", "億")}`;
                                } else if (n > 10 ** 4) {
                                    r = `${(n / 10 ** 4).toFixed(Number.isInteger(d) ? d : 2)}${wgUVS("万", "萬")}`;
                                } else {
                                    r = _r;
                                }
                            } else {
                                r = _r;
                            }
                            break;
                        case "plain":
                            r = _r;
                            break;
                        case "separate":
                            r = _r.split("").reverse().map((digit, index) => index > 0 && index % 3 === 0 ? `${digit},` : digit).reverse().join("");
                            break;
                    }
                    break;
                case "date":
                    r = moment(/^\d{12,}$/.test(_r) ? +_r : _r).format(f);
                    break;
                default:
                    r = _r;
                    break;
            }
            return r;
        },
        clear: () => {
            $('.youtubeCount.done[data-youtube-count-onlyTime="false"][data-youtube-count-noTime="true"] sub').remove();
            $('.youtubeCount.done[data-time]:not([data-time=""])[data-youtube-count-onlyTime="false"][data-youtube-count-noTime="false"]').each((_, ele) => {
                $(ele).find("sub").text(`(${helper.format(ele.dataset.time, "date", ele.dataset.dateFormat || "LLL")})`);
            });
            $('.youtubeCount.done[data-time]:not([data-time=""])[data-youtube-count-onlyTime="true"]').each((_, ele) => {
                $(ele).text(helper.format(ele.dataset.time, "date", ele.dataset.dateFormat || "LLL"));
            });
            $(".youtubeCount.done").removeClass("done");
        },
        get: (arr) => $.ajax({
            url: `https://moegirlpedia.annangela.cn/youtubeCollector/video?target=${arr.join("|")}`,
            type: "GET",
            dataType: "json",
            timeout: 60000,
            success: (d) => {
                const failed = d?.error || d?.query?.code !== 0 || !d.query.videos;
                for (const id of arr) {
                    const data = d?.query?.videos?.[id];
                    for (const type in map[id]) {
                        if (failed) {
                            map[id][type].empty().text(`(${wgUVS("请求数据出错", "請求資料出錯")}${d?.requestId ? `，requestId ${d.requestId}` : ""})`).css("font-style", "italic");
                            continue;
                        } else if (!data?.data) {
                            map[id][type].empty().append(textNode("span", `(${id} ${wgUVS("无数据", "無資料")}${d?.requestId ? `，requestId ${d.requestId}` : ""})`)).css("font-style", "italic");
                            continue;
                        }
                        map[id][type].empty().each((_, ele) => {
                            let format = ele.dataset.format;
                            const dateFormat = ele.dataset.dateFormat || "LLL";
                            if (!formats.includes(format)) {
                                format = "toFixed";
                            }
                            let decimalLength = parseInt(ele.dataset.decimalLength);
                            if (!Number.isInteger(decimalLength) || decimalLength < 1 || decimalLength > 100) {
                                decimalLength = 2;
                            }
                            $(ele).append(textNode("span", helper.format(data.data[type], type === "publishedAt" ? "date" : "value", type === "publishedAt" ? dateFormat : type.endsWith("Count") ? format : "plain", decimalLength)), document.createElement("sub")).attr("data-time", data.time);
                        });
                        map[id][type].addClass("done");
                        if (data.status !== "ok") {
                            map[id][type].css("text-decoration", "underline");
                            if (!DEBUGMODE) {
                                map[id][type].attr("title", `${wgUVS("无法获取最新数据", "無法獲取最新資料")}：${data.status} - ${data.message}`);
                            }
                        }
                        if (DEBUGMODE) {
                            map[id][type].attr("title", `onlineResult[${id}]:\n${JSON.stringify({ ...data, requestId: d.requestId }, undefined, 4)}`).addClass("done");
                        }
                    }
                }
                if (failed) {
                    console.error("WidgetYoutubeCount", d);
                }
                helper.clear();
            },
            error: (e) => {
                helper.sendError({
                    type: "network",
                    information: {
                        readyState: e.readyState,
                        state: e.state(),
                        responseText: e.responseText,
                        status: e.status,
                        statusText: e.statusText,
                    },
                });
            },
        }),
    };
    try {
        $(".youtubeCount").each((_, ele) => {
            const self = $(ele);
            const id = ele.dataset.youtubeCountId;
            let type = ele.dataset.youtubeCountType;
            if (!/^[0-9A-Za-z_-]{10}[048AEIMQUYcgkosw]$/.test(id)) {
                return self.empty().text(wgUVS("(参数 id 错误)", "(引數 id 錯誤)")).css("font-style", "italic");
            }
            if (!typelist.includes(type)) {
                type = undefined;
            }
            if (!type) {
                return self.empty().text(wgUVS("(参数 type 错误)", "(引數 type 錯誤)")).css("font-style", "italic");
            }
            if (!$.isPlainObject(map[id])) {
                map[id] = Object.create(null);
            }
            if (!map[id][type] || map[id][type].jquery !== $.prototype.jquery) {
                map[id][type] = $();
            }
            map[id][type].push(ele);
            self.empty().append(textNode("i", `${wgUVS("加载中", "載入中")}……`));
        });
        helper.clear();
        const targets = Object.keys(map).filter((key) => Object.entries(map[key]).some(([, { length }]) => length > 0));
        for (let i = 0; i * 20 < targets.length; i++) {
            await helper.get(targets.slice(i * 20, i * 20 + 20));
        }
    } catch (e) {
        // jqXHR 的错误回调已经显示了网络错误（包括 429），不要再用通用异常覆盖。
        if (e?.state?.() === "rejected") {
            return;
        }
        helper.sendError({
            type: "throw_error",
            information: {
                name: e?.name,
                message: e?.message,
                stack: e?.stack?.split("\n")[1]?.trim(),
            },
        });
    }
}]);
