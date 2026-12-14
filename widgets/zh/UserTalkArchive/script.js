"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base"], () => {
    if (mw.config.get("wgNamespaceNumber") !== 3 || !mw.config.get("wgTitle").includes("/")) {
        return;
    }
    const wgUserGroups = mw.config.get("wgUserGroups");
    const isMGPMGUser = wgUserGroups.includes("patroller") || wgUserGroups.includes("sysop");
    const isOwn = mw.config.get("wgRelevantUserName") === mw.config.get("wgUserName");
    // 当检测到非维护组时，关闭段落编辑按钮
    if (!isMGPMGUser) {
        $(".mw-editsection").remove();
        // 当检测到非用户本人时，关闭全文编辑和添加话题按钮
        if (!isOwn) {
            $("li[id^='ca'][id*='edit' i], li[id^='Wikiplus' i], #ca-addsection").remove();
        }
    }
}]);
