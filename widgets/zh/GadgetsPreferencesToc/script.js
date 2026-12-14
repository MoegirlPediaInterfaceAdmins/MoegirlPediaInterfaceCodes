"use strict";
(window.RLQ ||= []).push([
    [
        "mediawiki.base",
        "jquery",
        // "ext.gadget.site-lib",
    ],
    async () => {
        // 老是提示没有加载成功，先手动加载一下
        const needManuallyLoadModulesDependencies = [
            "ext.gadget.libBottomRightCorner",
            "ext.gadget.libRequestAnimationFrame",
            "ext.gadget.site-lib",
        ];
        const needManuallyLoadModules = [
            "ext.gadget.GiveYouUp",
            "ext.gadget.site-js",
            "site",
        ];
        await Promise.all(needManuallyLoadModulesDependencies.map((module) => $.getScript(`/load.php?lang=zh-cn&modules=${module}&skin=${mw.config.get("skin")}`).catch(() => { })));
        await Promise.all(needManuallyLoadModules.map((module) => $.getScript(`/load.php?lang=zh-cn&modules=${module}&skin=${mw.config.get("skin")}`).catch(() => { })));
        await $.ready;
        await mw.loader.using(needManuallyLoadModulesDependencies);
        await mw.loader.using(needManuallyLoadModules);
        const root = $("#mw-prefsection-gadgets");
        const tocRoot = $("<div>").attr({
            id: "toc",
            "class": "toc",
        });
        tocRoot.html(`<div class="toctitle"><h2>${wgULS("目录", "目錄")}</h2></div>`);
        const container = $("<div>").addClass("gadgetsTocContainer").appendTo(tocRoot);
        root.find(".mw-prefs-fieldset-wrapper").each((_, ele) => {
            const $ele = $(ele);
            const list = $ele.find(".oo-ui-fieldsetLayout-group .mw-htmlform-field-HTMLCheckField");
            if (list.length === 0) {
                return;
            }
            const toc = $("<div>");
            toc.append($("<h3>").text($ele.find(".oo-ui-fieldsetLayout-header").text().trim()));
            const ul = $("<ul>").appendTo(toc);
            for (const li of list) {
                const $li = $(li);
                const a = $("<a>").attr("href", `#${$li.find("input").parent().attr("id")}`);
                const c = $li.find("label").clone();
                c.find("small, sub, sup").remove();
                a.text(c.text().replace(/[\s（）|()]+/g, "").trim());
                $("<li>").append(a).appendTo(ul);
            }
            container.append(toc);
        });
        if (container.children().length > 0) {
            root.find("#mw-input-wpgadgets-intro").append(tocRoot);
        }
        $(window).on("hashchange", () => {
            try {
                root.find(".highlight.GadgetsPreferencesToc").removeClass("highlight GadgetsPreferencesToc");
                if (!location.hash.startsWith("#mw-input-wpgadget-")) {
                    return;
                }
                const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
                if (target && root[0]?.contains(target)) {
                    target.classList.add("highlight", "GadgetsPreferencesToc");
                }
            } catch { }
        }).trigger("hashchange");
    },
]);
