"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.user"], () => {
    const groups = mw.config.get("wgUserGroups") || [];
    const isAutoconfirmed = mw.user.isNamed() && groups.includes("autoconfirmed");

    $(() => {
        $(".vandal-report-button a").removeAttr("target");
    });

    $(document).on("click", ".vandal-report-button a", async (e) => {
        e.preventDefault();

        if (!isAutoconfirmed) {
            try {
                await mw.loader.using(["oojs-ui", "ext.gadget.site-lib"]);
                const uls = typeof window.wgULS === "function" ? window.wgULS : (hans) => hans;
                const messageDialog = new OO.ui.MessageDialog();
                const windowManager = new OO.ui.WindowManager();
                $("body").append(windowManager.$element);
                windowManager.addWindows([messageDialog]);

                const info = mw.user.isNamed()
                    ? uls("成为自动确认用户", "成為自動確認使用者")
                    : uls("登录", "登入");
                messageDialog.title.$label.empty().append(
                    uls("萌娘百科提醒您", "萌娘百科提醒您"),
                    $("<br>"),
                    uls(`请${info}后再尝试发起申请！`, `請${info}後再嘗試發起申請！`),
                );
                messageDialog.message.$label.empty().append(
                    $("<br>"),
                    uls(`反破坏举报申请按钮仅面向自动确认用户开放，请${info}后重试！`, `反破壞舉報申請按鈕僅面向自動確認使用者開放，請${info}後重試！`),
                );
                await windowManager.openWindow(messageDialog, {
                    actions: [{
                        action: "accept",
                        label: uls("我知道了", "我知道了"),
                        flags: "primary",
                    }],
                }).closed;
                windowManager.destroy();
            } catch (error) {
                console.warn("Widget:VandalReportButton", error);
            }
            return;
        }

        const { href, protocol } = e.currentTarget;
        const fallbackUrl = ["https:", "http:"].includes(protocol) && href;
        const targetUser = (
            e.currentTarget.dataset.user
            || $(e.currentTarget).closest(".vandal-report-button").attr("data-user")
            || mw.config.get("wgRelevantUserName")
            || ""
        ).trim();
        const preset = targetUser ? { 1: targetUser } : undefined;
        const openQuickRequest = () => {
            if (window.libQuickRequest) {
                const { open } = window.libQuickRequest;
                open("vandalReport", preset);
            } else if (fallbackUrl) {
                location.href = fallbackUrl;
            }
        };

        if (window.libQuickRequest) {
            openQuickRequest();
        } else {
            try {
                await mw.loader.using("ext.gadget.QuickRequest");
            } catch {
                // 加载失败时由下方统一回退到原链接。
            }
            openQuickRequest();
        }
    });
}]);
