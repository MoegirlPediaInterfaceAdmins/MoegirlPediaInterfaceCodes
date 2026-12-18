"use strict";
$(() => {
    if (mw.config.get("skin") === "vector-2022" && !document.getElementById("pt-backlog")) {
        const menuItem = mw.util.addPortletLink("p-personal", mw.util.getUrl("Category:积压工作"), wgULS("积压工作", "積壓工作"), "pt-backlog", null, null, "#pt-mycontris");
        if (menuItem) {
            // 个人脚本可能稍后也用 addPortletLink 插入同一入口；保留个人脚本的版本。
            const portletHook = mw.hook("util.addPortletLink");
            const keepExistingEntry = (item) => {
                if (item !== menuItem && item.id === menuItem.id && item.parentElement === menuItem.parentElement) {
                    menuItem.remove();
                    portletHook.remove(keepExistingEntry);
                }
            };
            portletHook.add(keepExistingEntry);
        }
    }
});
