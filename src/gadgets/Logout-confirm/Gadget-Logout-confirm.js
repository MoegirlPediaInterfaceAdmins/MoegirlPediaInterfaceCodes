"use strict";
$(() => {
    // mediawiki.page.ready 在点击时触发 skin.logout 直接退出，保留链接默认跳转以显示原生确认表单。
    document.querySelector('#pt-logout a[data-mw="interface"]')?.addEventListener("click", (event) => {
        event.stopImmediatePropagation();
    }, true);
});
