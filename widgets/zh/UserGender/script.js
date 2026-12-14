"use strict";
window.RLQ ||= [];
window.RLQ.push([["mediawiki.user", "jquery"], () => {
    const userid = mw.config.get("wgUserId", -1);
    if ($('.userGender[data-user=""]').length > 0 && userid > 0) {
        const userGender = mw.user.options.get("gender");
        $('.userGender[data-user=""]').each((_, ele) => {
            const self = $(ele);
            const { male, female, unknown } = ele.dataset;
            if (userGender === "unknown") {
                self.text(unknown || male);
            } else if (userGender === "female") {
                self.text(female || male);
            } else {
                self.text(male);
            }
        });
    }
}]);
