"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    // Remove p
    $(".mgp-isa .mw-changeslist-line p").contents().unwrap();

    $(".mgp-isa .mw-changeslist-line").each((_, ele) => {
        const self = $(ele);

        // For normal or grouped edits, find .mw-title
        // For log entries, find all the links after .mw-usertoollinks (should be the log targets)
        // Some log entries have more than one link (e.g. move), so we need to consider all
        const title = self.find(".mw-title").text() || self.find(".mw-usertoollinks").nextAll("a").text();
        if (!title) {
            return;
        }

        const thisClass = self.attr("class");
        if (thisClass.match(/\bmw-changeslist-ns-?8/)) {
            // MediaWiki namespace
            if (!title.includes(".js") && !title.includes(".css") && !title.includes("Gadgets-definition")) {
                // Remove all non-JS/CSS files, but preserve gadget definitions
                self.remove();
            }
        } else if (thisClass.match(/\bmw-changeslist-ns-?274/)) {
            // Widget namespace
            if (title.includes("/doc")) {
                // Remove all documentation files
                self.remove();
            }
        }
    });

    // Remove all empty h4
    $(".mgp-isa .mw-changeslist h4").each((_, ele) => {
        const self = $(ele);
        const next = self.next();
        if (next.is("div") && next.html().trim() === "") {
            next.remove();
            self.remove();
        }
    });

    // Remove all empty grouped logs
    $(".mgp-isa .mw-changeslist-line.mw-collapsible").each((_, ele) => {
        const self = $(ele);
        if (self.find("tr").length < 2) {
            self.remove();
            return;
        }

        const counts = {};
        self.find(".mw-changeslist-line .mw-userlink").each((_, ele) => {
            const user = $(ele).data("username");
            counts[user] = (counts[user] || 0) + 1;
        });
        const changedby = self.find(".changedby");
        for (const user in counts) {
            const regex = new RegExp(`(<a.*?data-username="${user}".*?（)\\d+×`, "g");
            changedby.html(changedby.html().replace(regex, `$1${counts[user]}×`));
        }
    });
}]);
