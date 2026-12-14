"use strict";
(window.RLQ ||= []).push([["moment", "ext.gadget.site-lib", "jquery"], () => {
    const DEBUGMODE = mw.config.get("wgUserId") === 69859;
    const render = (targets, collectorName) => {
        $.ajax({
            url: `https://moegirlpedia.annangela.cn/${collectorName}/setting`,
            type: "GET",
            dataType: "json",
            jsonp: false,
            timeout: 60000,
            success: (d) => {
                const setting = d?.query?.setting;
                if (!setting || typeof setting !== "object") {
                    targets.addClass("error").text(wgULS("（无此设置）", "（無此設置）"));
                    return;
                }
                const config = setting.maxUpdateTimesPerMinuteConfig;
                if (DEBUGMODE) {
                    targets.attr("title", JSON.stringify(d, null, 4));
                }
                targets.each((_, e) => {
                    const { property, key } = e.dataset;
                    const missing = () => {
                        e.innerText = wgULS("（无此设置）", "（無此設置）");
                        e.classList.add("error");
                    };
                    const valueFor = (table) => {
                        const value = table && typeof table === "object" && Reflect.getOwnPropertyDescriptor(table, key)?.value;
                        return ["number", "string"].includes(typeof value) && Number.isFinite(Number(value)) ? Number(value) : undefined;
                    };
                    switch (property) {
                        case "maxTTL": {
                            const value = valueFor(setting.maxTTL);
                            if (value === undefined) {
                                missing();
                                break;
                            }
                            e.innerText = moment.duration(value, "seconds").humanize();
                            break;
                        }
                        case "maxUpdateTimesPerMinuteConfig.lowFrequencyTimeRange": {
                            const lowFrequencyTimeRange = config?.lowFrequencyTimeRange;
                            if (!Array.isArray(lowFrequencyTimeRange) || !lowFrequencyTimeRange.length) {
                                missing();
                                break;
                            }
                            e.innerText = `${lowFrequencyTimeRange[0]}:00 ～ ${lowFrequencyTimeRange[lowFrequencyTimeRange.length - 1] + 1}:00`;
                            break;
                        }
                        case "maxUpdateTimesPerMinuteConfig.lowFrequency":
                        case "maxUpdateTimesPerMinuteConfig.highFrequency":
                        case "maxUpdateTimesPerMinuteConfig.lowFrequencyWithProxyNode":
                        case "maxUpdateTimesPerMinuteConfig.highFrequencyWithProxyNode": {
                            const value = valueFor(property.includes(".lowFrequency") ? config?.lowFrequency : config?.highFrequency);
                            const factor = property.endsWith("WithProxyNode") ? Number(setting.proxyNode) : 1;
                            if (value === undefined || !Number.isFinite(factor)) {
                                missing();
                                break;
                            }
                            e.innerText = `${value * factor} ${wgULS("次/分钟", "次/分鐘")}`;
                            break;
                        }
                        case "proxyNode": {
                            if (setting.proxyNode === null || setting.proxyNode === undefined) {
                                missing();
                                break;
                            }
                            e.innerText = `${setting.proxyNode} 个`;
                            break;
                        }
                        default: {
                            missing();
                            break;
                        }
                    }
                });
            },
            error: (e) => {
                targets.text(e instanceof Error ? e : JSON.stringify(e));
            },
        });
    };
    const bilibiliSettingTargets = $(".bilibiliCollectorSetting").filter("[data-property][data-key]");
    const niconicoSettingTargets = $(".niconicoCollectorSetting").filter("[data-property][data-key]");
    const youtubeSettingTargets = $(".youtubeCollectorSetting").filter("[data-property][data-key]");
    if (bilibiliSettingTargets.length > 0) {
        render(bilibiliSettingTargets, "bilibiliCollector");
    }
    if (niconicoSettingTargets.length > 0) {
        render(niconicoSettingTargets, "niconicoCollector");
    }
    if (youtubeSettingTargets.length > 0) {
        render(youtubeSettingTargets, "youtubeCollector");
    }
    const total = $(".bilibiliCollectorSetting, .niconicoCollectorSetting, .youtubeCollectorSetting");
    const selectors = [];
    const wgPageName = mw.config.get("wgPageName");
    if (/^(?:Widget|Template):BilibiliCount/.test(wgPageName)) {
        selectors.push(".bilibiliCollectorSettingVideo");
    } else if (/^(?:Widget|Template):BilibiliUP/.test(wgPageName)) {
        selectors.push(".bilibiliCollectorSettingUP");
    }
    if (/^(?:Widget|Template):NiconicoCo/.test(wgPageName)) {
        selectors.push(".niconicoCollectorSetting");
    }
    if (/^(?:Widget|Template):YoutubeCount/.test(wgPageName)) {
        selectors.push(".youtubeCollectorSettingVideo");
    } else if (/^(?:Widget|Template):YoutubeChannel/.test(wgPageName)) {
        selectors.push(".youtubeCollectorSettingChannel");
    }
    const target = $(selectors.join(", "));
    const not = total.not(target);
    target.css("font-weight", "700");
    not.css("font-weight", "400");
}]);
