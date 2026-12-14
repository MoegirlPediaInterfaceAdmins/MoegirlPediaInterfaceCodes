"use strict";
(window.RLQ ||= []).push([
    [
        "mediawiki.base",
        "jquery",
        "ext.gadget.site-styles",
        "site.styles",
        // "ext.gadget.GiveYouUp",
        // "ext.gadget.site-js",
        // "ext.gadget.site-lib",
        // "site",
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
        await $.ready;
        await Promise.all(needManuallyLoadModules.map((module) => $.getScript(`/load.php?lang=zh-cn&modules=${module}&skin=${mw.config.get("skin")}`).catch(() => { })));
        await mw.loader.using(needManuallyLoadModulesDependencies);
        await mw.loader.using(needManuallyLoadModules);
        const $root = $("#mw-content-text");
        const $tocRoot = $("<div>").attr({
            id: "toc",
            "class": "toc",
        });
        const $tocTitle = $("<div>").addClass("mw-heading mw-heading2").appendTo($tocRoot);
        $tocTitle.append($("<h2>").text(wgULS("目录", "目錄")));
        const $editsection = $("<span>").addClass("mw-editsection").appendTo($tocTitle);
        $editsection.append($("<span>").addClass("mw-editsection-bracket").text("["));
        const $invisibleGadgetsToggle = $("<a>").attr("href", "javascript:void(0);").addClass("gadgetsTocToggle").appendTo($editsection);
        const invisibleGadgetsToggleTexts = {
            show: wgULS("显示隐藏的小工具", "顯示隱藏的小工具"),
            hide: wgULS("隐藏隐藏的小工具", "隱藏隱藏的小工具"),
        };
        $editsection.append($("<span>").addClass("mw-editsection-bracket").text("]"));
        const $container = $("<div>").addClass("gadgetsTocContainer").appendTo($tocRoot);
        $invisibleGadgetsToggle.text(invisibleGadgetsToggleTexts.show).on("click", () => {
            $container.toggleClass("showInvisibleGadgets");
            if ($container.hasClass("showInvisibleGadgets")) {
                $invisibleGadgetsToggle.text(invisibleGadgetsToggleTexts.hide);
            } else {
                $invisibleGadgetsToggle.text(invisibleGadgetsToggleTexts.show);
            }
        });
        $root.find("h2").each((_, ele) => {
            const $ele = $(ele);
            const $next = $ele.next();
            if (!$next.is("ul")) {
                return;
            }
            const list = $next.children("li");
            if (list.length === 0) {
                return;
            }
            $next.addClass("gadgetsTocList");
            const clone = $ele.find(".mw-headline").clone();
            const toc = $("<div>");
            toc.append($("<h3>").text(clone.text().trim()));
            const ul = $("<ul>").appendTo(toc);
            for (const li of list) {
                const $li = $(li);
                const a = $("<a>").attr("href", `#${li.id}`);
                const c = $li.clone();
                const br = c[0].querySelector("br");
                while (br.nextSibling) {
                    br.nextSibling.remove();
                }
                br.remove();
                c.find("a").filter((_, { href }) => /[?&]action=edit|\/export\//.test(href)).remove();
                c.find("small, sub, sup").remove();
                a.text(c.text().replace(/[\s（）|()]+/g, "").trim());
                const $tocLi = $("<li>");
                $tocLi.append(a).appendTo(ul);
                if ($li.find(".cdx-message.cdx-message--block.cdx-message--warning").length > 0) {
                    $tocLi.addClass("invisibleGadget");
                }
            }
            $container.append(toc);
        });
        if ($container.children().length > 0) {
            $root.find("h2").first().before($tocRoot);
        }
        $(window).on("hashchange", () => {
            try {
                $(".highlight.GadgetsToc").removeClass("highlight GadgetsToc");
                if (!location.hash.startsWith("#gadget-")) {
                    return;
                }
                const target = $root.find(location.hash);
                if (target.length > 0) {
                    target.addClass("highlight GadgetsToc");
                }
            } catch { }
        }).trigger("hashchange");
        for (const node of $root.find("a")) {
            try {
                const url = new URL(node.href, location.origin);
                const title = url.searchParams.get("title");
                if (title && /\/[a-z-]+$/.test(title)) {
                    url.searchParams.set("title", title.replace(/\/[a-z-]+$/, ""));
                    node.href = url;
                } else if (/\/[a-z-]+$/.test(url.pathname)) {
                    url.pathname = url.pathname.replace(/\/[a-z-]+$/, "");
                    node.href = url;
                }
            } catch { }
        }
        $(".cdx-message.cdx-message--block.cdx-message--warning").each((_, ele) => {
            const $ele = $(ele);
            const $content = $ele.find(".cdx-message__content");
            const text = $content.text().trim();
            switch (text) {
                case "下列权限不存在：disabled":
                    $ele.removeClass("cdx-message--warning");
                    $content.text("该小工具已被界面管理员禁用");
                    break;
                case "下列权限不存在：hidden":
                    $ele.removeClass("cdx-message--warning");
                    $content.text("该小工具已被界面管理员隐藏，一般用于测试、或作为其他小工具的依赖项使用");
                    break;
            }
        });
    },
]);
