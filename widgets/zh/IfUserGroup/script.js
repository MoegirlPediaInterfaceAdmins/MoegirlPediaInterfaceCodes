"use strict";
window.RLQ ||= [];
window.RLQ.push([["mediawiki.api", "mediawiki.jqueryMsg", "jquery"], () => {
    const wgUserGroups = mw.config.get("wgUserGroups");
    $("#mw-content-text .ifUserGroup").each(async function () {
        const $self = $(this),
            usergroups = this.dataset.usergroups,
            allUserGroups = [
                "*",
                "autoconfirmed",
                "bot",
                "bureaucrat",
                "checkuser",
                "extendedconfirmed",
                "file-maintainer",
                "flood",
                "goodeditor",
                "honoredmaintainer",
                "interface-admin",
                "ipblock-exempt",
                "manually-confirmed",
                "patroller",
                "special-contributor",
                "staff",
                "suppress",
                "sysop",
                "techeditor",
                "user",
            ];
        if (!allUserGroups.includes(usergroups)) {
            $self.addClass("error").text("Error: Wrong UserGroups.");
        } else {
            await new mw.Api().loadMessagesIfMissing([`Group-${usergroups}-member`, "Login"]);
            if (usergroups === "*") {
                String(wgUserGroups) === "*" ? $self.addClass("ifusergroup-invalidated").text(`您未${mw.msg("Login")}。`) : $self.addClass("ifusergroup-validated").text(`您已${mw.msg("Login")}。`);
            } else if (wgUserGroups.includes(usergroups)) {
                $self.addClass("ifusergroup-validated").text(`您是${mw.msg(`Group-${usergroups}-member`)}。`);
            } else {
                $self.addClass("ifusergroup-invalidated").text(`您不是${mw.msg(`Group-${usergroups}-member`)}。`);
            }
        }
    });
}]);
