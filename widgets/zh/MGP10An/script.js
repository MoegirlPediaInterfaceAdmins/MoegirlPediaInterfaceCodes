"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base", "mediawiki.util"], () => {
    const userids = [22397, 163404, 53197, 86212, 191203, 235836, 9108, 155591, 2623, 24664, 490188, 1135, 167772, 313387, 175381, 375856, 428626, 113415, 44794, 69688, 61949, 113929, 1, 343341, 92141, 160687, 45257, 188572, 69859, 57767, 559940, 272253, 217800, 399382, 458950, 262152, 160497, 173118, 433398, 393356, 365972, 268710, 93251, 5163, 182522, 369402, 481716, 360410, 158486, 502542];
    const { wgMoeNickname, wgUserId, wgUserName } = mw.config.get(["wgUserName", "wgMoeNickname", "wgUserId"]);
    if (typeof wgUserId === "number" && wgUserId > 0 && !userids.includes(wgUserId)) {
        const title = `User:${wgUserName}`;
        const link = $("<a>").attr({ href: mw.util.getUrl(title), title }).text(wgMoeNickname || wgUserName);
        $("#mgp10an_idlist").append("以及你，", link, "！");
    } else {
        $("#mgp10an_idlist [data-username]").filter((_, element) => element.dataset.username === wgUserName).find("a").css({
            "font-weight": "700",
            "text-decoration": "underline",
        }).after("（你在这里~）");
    }
}]);
