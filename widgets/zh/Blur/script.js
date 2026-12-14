"use strict";
window.RLQ ||= [];
window.RLQ.push([["ext.gadget.libBottomRightCorner", "jquery"], () => {
    const target = $("#content, #mw-head, #mw-panel, #footer, #moe-article, #moe-global-header, #moe-global-sidenav, #moe-global-footer").addClass("blur");
    insertToBottomRightCorner("切换模糊").on("click", () => {
        target.toggleClass("blur-disable");
    });
}]);
