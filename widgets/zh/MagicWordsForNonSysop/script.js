"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    if (mw.config.get("wgUserGroups").includes("sysop")) {
        return;
    }
    const magicwords = new Set();
    const acceptableMagicwords = [
        [
            "NOTOC",
            ["NOTOC", "无目录", "無目錄"],
        ],
        [
            "NOEDITSECTION",
            ["NOEDITSECTION", "无编辑段落", "无段落编辑", "無段落編輯"],
        ],
        [
            "NONEWSECTIONLINK",
            ["NONEWSECTIONLINK", "无新段落链接"],
        ],
    ];
    $(".MagicWordsForNonSysop").each((_, { dataset }) => {
        for (let i = 1; i <= 99; i++) {
            const key = `magicWord-${i}`;
            if (Reflect.has(dataset, key)) {
                dataset[key].toUpperCase().replace(/_/g, "").split(" ").forEach((v) => {
                    for (const [k, alias] of acceptableMagicwords) {
                        if (alias.includes(v)) {
                            magicwords.add(k);
                            return;
                        }
                    }
                });
            } else {
                return;
            }
        }
    });
    if (magicwords.has("NOTOC")) {
        mw.loader.addStyleTag("/* WIDGET:JS-CSS:toc */");
    }
    if (magicwords.has("NOEDITSECTION")) {
        mw.loader.addStyleTag("/* WIDGET:JS-CSS:editsection */");
    }
    if (magicwords.has("NONEWSECTIONLINK")) {
        mw.loader.addStyleTag("/* WIDGET:JS-CSS:newsection */");
    }
}]);
