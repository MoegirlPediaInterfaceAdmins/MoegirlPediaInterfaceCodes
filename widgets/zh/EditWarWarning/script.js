"use strict";
window.RLQ ||= [];
window.RLQ.push([["mediawiki.base", "jquery", "oojs-ui", "ext.gadget.site-lib"], () => {
    if ($("#EditWarWarning").is(":visible")) {
        const messageDialog = new OO.ui.MessageDialog();
        const windowManager = new OO.ui.WindowManager();
        $("body").append(windowManager.$element);
        windowManager.addWindows([messageDialog]);
        messageDialog.title.$label.html(
            `${wgULS("萌娘百科提醒您", "萌娘百科提醒您")}<br>${
                wgULS("本条目正处于编辑战中！", "本條目正處於編輯戰中！")}`,
        );
        messageDialog.message.$label.html(
            `<br>${
                wgULS(
                    "条目内容可能不是正确的，萌娘百科维护人员及相关编辑者正在协商解决本次编辑战。",
                    "條目內容可能不是正確的，萌娘百科維護人員及相關編輯者正在協商解決本次編輯戰。",
                )
            }<br><br>${
                wgULS(
                    "请不要以当前任何内容作为依据使用，并请自行分辨内容真伪！",
                    "請不要以當前任何內容作為依據使用，並請自行分辨內容真偽！",
                )
            }<br><br>${
                wgULS(
                    "如果您有意见或建议，欢迎依照本页面中编辑战模板内容的指引前往相应讨论页讨论。",
                    "如果您有意見或建議，歡迎依照本頁面中編輯戰模板內容的指引前往相應討論頁討論。",
                )}`,
        );
        windowManager.openWindow(messageDialog, {
            actions: [{
                action: "accept",
                label: wgULS("我知道了", "我知道了"),
                flags: "primary",
            }],
        });
    }
}]);
