"use strict";
(window.RLQ ||= []).push([
    [
        "jquery",
        "mediawiki.base",
    ],
    () => {
        if (mw.config.get("wgArticleId") !== 392624) {
            return;
        }
        const $body = $("body");
        if (!mw.config.get("wgUserGroups").includes("sysop")) {
            $body.find("#ca-nstab-project, #ca-edit, #ca-viewsource, #Wikiplus-Edit-TopBtn, #ca-history, #ca-move, #catlinks, #p-cactions").remove();
        } else {
            const $toggleBotton = $(decodeURIComponent("%3Ca%20href%3D%22javascript%3Avoid(0)%3B%22%3E%3C%2Fa%3E"));
            const $current = $(decodeURIComponent("%3Cspan%2F%3E"));
            const $menu = $(decodeURIComponent("%3Cdiv%20class%3D%22vectorMenu%22%3E%3Cspan%20id%3D%22widget-talkpage-change-label%22%3E%3C%2Fspan%3E%3Cspan%20id%3D%22widget-talkpage-change-action%22%3E%3C%2Fspan%3E%3C%2Fdiv%3E%3C%2Fdiv%3E"));
            $menu.find("#widget-talkpage-change-action").append($toggleBotton);
            $menu.find("#widget-talkpage-change-label").append($current);
            $body.find("#left-navigation").append($menu);
            $toggleBotton.on("click", () => {
                $body.toggleClass("is-sysop");
                $current.text(`当前：${$body.is(".is-sysop") ? "管理员" : "普通用户"}视角`);
                $toggleBotton.text(`切换到${$body.is(".is-sysop") ? "普通用户" : "管理员"}视角`);
            }).trigger("click");
        }
    },
]);
