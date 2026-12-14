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
        if (thisClass.match(/\bmw-changeslist-ns-?8\b/)) {
            // MediaWiki namespace
            if (!title.includes(".js") && !title.includes(".css") && !title.includes("Gadgets-definition")) {
                // Remove all non-JS/CSS files, but preserve gadget definitions
                self.remove();
            }
        } else if (thisClass.match(/\bmw-changeslist-ns-?274\b/)) {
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

        const counts = new Map();
        self.find(".mw-changeslist-line .mw-userlink[data-username]").each((_, link) => {
            const user = link.dataset.username;
            counts.set(user, (counts.get(user) || 0) + 1);
        });
        // 仅替换用户名链接后的计数文本，保留原链接和监听器。
        self.find(".changedby").each((_, summary) => {
            const walker = document.createTreeWalker(summary, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
            let count;
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (node.nodeType === Node.ELEMENT_NODE && node.matches("a[data-username]")) {
                    count = counts.get(node.dataset.username);
                } else if (count && node.nodeType === Node.TEXT_NODE && !node.parentElement.closest("a") && /（\d+×/.test(node.data)) {
                    node.data = node.data.replace(/（\d+×/, `（${count}×`);
                    count = undefined;
                }
            }
        });
    });
}]);
