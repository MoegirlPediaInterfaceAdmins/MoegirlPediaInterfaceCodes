"use strict";
(window.RLQ ||= []).push([
    [
        "jquery",
        "mediawiki.base",
        "ext.gadget.site-lib",
    ],
    () => {
        $("#watchTalkPages").on("click", async () => {
            if (!confirm(wgULS("您是否想将所有讨论页面加入监视列表？", "您是否想將所有討論頁面加入監視清單？"))) {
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
            const result = $("<div>").text(wgULS("已将下列页面加入监视列表：", "已將下列頁面加入監視清單："));
            const list = $("<ol>").css("margin-left", "2em");
            for (const page of pages) {
                list.append($("<li>").text(page));
            }
            mw.notify(result.append(list));
        });
        mw.loader.using(["mediawiki.notification", "mediawiki.api"]);
    },
]);
