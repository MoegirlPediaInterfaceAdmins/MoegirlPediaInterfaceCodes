"use strict";
(window.RLQ ||= []).push([["moment", "ext.gadget.site-lib", "jquery"], () => {
    const DEBUGMODE = mw.config.get("wgUserId") === 69859;
    const render = (targets, collectorName) => {
        $.ajax({
            url: `https://moegirlpedia.annangela.cn/${collectorName}/setting`,
            type: "GET",
            timeout: 60000,
            success: (d) => {
                const {
                    query: {
                        setting,
                    },
                } = d;
                if (DEBUGMODE) {
                    targets.attr("title", JSON.stringify(d, null, 4));
                }
                targets.each((_, e) => {
                    const { property, key } = e.dataset;
                    switch (property) {
                        case "maxTTL": {
                            e.innerText = moment.duration(setting[property][key], "seconds").humanize();
                            break;
                        }
                        case "maxUpdateTimesPerMinuteConfig.lowFrequencyTimeRange": {
                            const lowFrequencyTimeRange = setting.maxUpdateTimesPerMinuteConfig.lowFrequencyTimeRange;
                            e.innerText = `${lowFrequencyTimeRange[0]}:00 ～ ${lowFrequencyTimeRange[lowFrequencyTimeRange.length - 1] + 1}:00`;
                            break;
                        }
                        case "maxUpdateTimesPerMinuteConfig.lowFrequency": {
                            e.innerText = `${setting.maxUpdateTimesPerMinuteConfig.lowFrequency[key]} ${wgULS("次/分钟", "次/分鐘")}`;
                            break;
                        }
                        case "maxUpdateTimesPerMinuteConfig.highFrequency": {
                            e.innerText = `${setting.maxUpdateTimesPerMinuteConfig.highFrequency[key]} ${wgULS("次/分钟", "次/分鐘")}`;
                            break;
                        }
                        case "maxUpdateTimesPerMinuteConfig.lowFrequencyWithProxyNode": {
                            e.innerText = `${setting.maxUpdateTimesPerMinuteConfig.lowFrequency[key] * setting.proxyNode} ${wgULS("次/分钟", "次/分鐘")}`;
                            break;
                        }
                        case "maxUpdateTimesPerMinuteConfig.highFrequencyWithProxyNode": {
                            e.innerText = `${setting.maxUpdateTimesPerMinuteConfig.highFrequency[key] * setting.proxyNode} ${wgULS("次/分钟", "次/分鐘")}`;
                            break;
                        }
                        case "proxyNode": {
                            e.innerText = `${setting.proxyNode} 个`;
                            break;
                        }
                        default: {
                            e.innerText = wgULS("（无此设置）", "（無此設置）");
                            e.classList.add("error");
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
