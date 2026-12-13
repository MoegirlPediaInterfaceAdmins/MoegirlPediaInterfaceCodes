"use strict";
(window.RLQ ||= []).push([
    [
        "jquery",
        "mediawiki.base",
    ],
    () => {
        $("#watchTalkPages").on("click", async () => {
            if (!confirm("您是否想将所有讨论页面加入监视列表")) {
                return;
            }
            const pages = [
                "萌娘百科_talk:讨论版/技术实现",
                "萌娘百科_talk:讨论版/权限变更",
                "萌娘百科_talk:讨论版/操作申请",
                "萌娘百科_talk:讨论版/方针政策",
                "萌娘百科_talk:讨论版/页面相关",
                "萌娘百科_talk:讨论版/提问求助",
                "萌娘百科_talk:讨论版/群组信息",
            ];
            await mw.loader.using(["mediawiki.notification", "mediawiki.api"]);
            await new mw.Api().watch(pages);
            mw.notify($(`<div>已将下列页面加入监视列表：<ol style="margin-left: 2em">${pages.map((p) => `<li>${p}</li>`).join("")}</ol></div>`));
        });
        mw.loader.using(["mediawiki.notification", "mediawiki.api"]);
    },
]);
