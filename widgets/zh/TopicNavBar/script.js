"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base", "ext.gadget.LocalObjectStorage"], async () => {
    await $.ready;
    if (document.body.clientWidth < 550) {
        $(".menu-item").on("click", function () {
            $(this).children(".menu-content").toggle();
        });
        return;
    }
    const localObjectStorage = new LocalObjectStorage("AnnTools-TopicNavBar");
    const showall = ($container) => {
        $container.toggleClass("ztdh-showall");
        const status = localObjectStorage.getItem("status", {});
        status[$container.attr("id").trim()] = "show";
        localObjectStorage.setItem("status", status);
        $container.find(".ztdh-hsctrl").html("[ 隐藏全部 ]");
    };
    const hideall = ($container) => {
        $container.toggleClass("ztdh-showall");
        const status = localObjectStorage.getItem("status", {});
        status[$container.attr("id").trim()] = "hide";
        localObjectStorage.setItem("status", status);
        $container.find(".ztdh-hsctrl").html("[ 显示全部 ]");
    };
    $(".ztdh-hsctrl").on("click", ({ target }) => {
        const $target = $(target);
        const $container = $target.closest(".ztdh");
        if ($target.text().includes("显示全部")) {
            showall($container);
        } else {
            hideall($container);
        }
    });
    const status = localObjectStorage.getItem("status", {});
    for (const ele of $(".ztdh")) {
        const $container = $(ele);
        const id = ele.id.trim();
        if (status[id] === "show") {
            showall($container);
        } else {
            status[id] = "hide";
        }
    }
    localObjectStorage.setItem("status", status);
}]);
