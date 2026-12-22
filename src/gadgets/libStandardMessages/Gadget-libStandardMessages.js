"use strict";
(() => {
    const localObjectStorage = new LocalObjectStorage("libLoadMessagesWithCache", { expires: [1, "days"] });
    const key = mw.config.get("wgUserLanguage");
    mw.messages.set(localObjectStorage.getItem(key, {}));
    const loadMessagesIfMissing = mw.Api.prototype.loadMessagesIfMissing;
    mw.Api.prototype.loadMessagesIfMissing = async function (messages) {
        const result = await loadMessagesIfMissing.bind(this)(messages);
        if (result === true) {
            const messagesCache = localObjectStorage.getItem(key, {});
            for (const message of messages) {
                messagesCache[message] = mw.msg(message);
            }
            localObjectStorage.setItem(key, messagesCache);
        }
        return result;
    };

    const localSite = ["zh.moegirl.org.cn", "mzh.moegirl.org.cn"].includes(location.hostname) ? "zh" : "commons";
    const projectNamespaceNames = {
        zh: {
            project: "萌娘百科",
            projectTalk: wgULS("萌娘百科讨论", "萌娘百科討論"),
        },
        commons: {
            project: "萌娘共享",
            projectTalk: wgULS("萌娘共享讨论", "萌娘共享討論"),
        },
    };

    /* eslint-disable camelcase */
    mw.messages.set({
        media: wgULS("媒体", "媒體"),
        special: "特殊",
        blanknamespace: `（主${wgULS("", "", "", "", "要", "", "", "要", "")}）`,
        talk: wgULS("讨论", "討論"),
        user: wgULS("用户", "使用者", null, null, "用戶"),
        user_talk: wgULS("用户讨论", "使用者討論", null, null, "用戶討論"),
        project: projectNamespaceNames[localSite].project,
        project_talk: projectNamespaceNames[localSite].projectTalk,
        file: wgULS("文件", "檔案"),
        file_talk: wgULS("文件讨论", "檔案討論"),
        mediawiki: wgULS("界面消息", "介面訊息"),
        mediawiki_talk: wgULS("界面消息讨论", "介面訊息討論"),
        template: "模板",
        template_talk: wgULS("模板讨论", "模板討論"),
        help: wgULS("帮助", "說明"),
        help_talk: wgULS("帮助讨论", "說明討論"),
        category: wgULS("分类", "分類"),
        category_talk: wgULS("分类讨论", "分類討論"),
        creation: wgULS("萌娘创作", "萌娘創作"),
        creation_talk: wgULS("萌娘创作讨论", "萌娘創作討論"),
        document: wgULS("文档", "文檔"),
        document_talk: wgULS("文档讨论", "文檔討論"),
        draft: "草稿",
        draft_talk: wgULS("草稿讨论", "草稿討論"),
        widget: "微件",
        widget_talk: wgULS("微件讨论", "微件討論"),
        timedtext: "TimedText",
        timedtext_talk: wgULS("TimedText讨论", "TimedText討論"),
        module: wgULS("模块", "模組"),
        module_talk: wgULS("模块讨论", "模組討論"),
    });
    /* eslint-enable camelcase */
    const getLocalizedNamespaces = (site) => ({
        "-2": mw.msg("media"),
        "-1": mw.msg("special"),
        0: "",
        1: mw.msg("talk"),
        2: mw.msg("user"),
        3: mw.msg("user_talk"),
        4: projectNamespaceNames[site].project,
        5: projectNamespaceNames[site].projectTalk,
        6: mw.msg("file"),
        7: mw.msg("file_talk"),
        8: mw.msg("mediawiki"),
        9: mw.msg("mediawiki_talk"),
        10: mw.msg("template"),
        11: mw.msg("template_talk"),
        12: mw.msg("help"),
        13: mw.msg("help_talk"),
        14: mw.msg("category"),
        15: mw.msg("category_talk"),
        114: mw.msg("creation"),
        115: mw.msg("creation_talk"),
        116: mw.msg("document"),
        117: mw.msg("document_talk"),
        118: mw.msg("draft"),
        119: mw.msg("draft_talk"),
        274: mw.msg("widget"),
        275: mw.msg("widget_talk"),
        710: mw.msg("timedtext"),
        711: mw.msg("timedtext_talk"),
        828: mw.msg("module"),
        829: mw.msg("module_talk"),
    });
    const localizedNamespacesBySite = {
        zh: getLocalizedNamespaces("zh"),
        commons: getLocalizedNamespaces("commons"),
    };
    mw.config.set({
        libLocalizedNamespaces: localizedNamespacesBySite[localSite],
        libLocalizedNamespacesBySite: localizedNamespacesBySite,
    });
})();
