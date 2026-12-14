"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.user"], () => {
    const groups = mw.config.get("wgUserGroups") || [];
    const isAutoconfirmed = mw.user.isNamed() && groups.includes("autoconfirmed");

    $(() => {
        $(".vandal-report-button a").removeAttr("target");
    });

    let busy = false;
    const release = () => {
        busy = false;
    };
    $(document).on("click", ".vandal-report-button a", async (e) => {
        e.preventDefault();
        if (busy) {
            return;
        }
        busy = true;
        const link = e.currentTarget;
        try {
            if (!isAutoconfirmed) {
                let windowManager;
                try {
                    await mw.loader.using(["oojs-ui", "ext.gadget.site-lib"]);
                    const uls = typeof window.wgULS === "function" ? window.wgULS : (hans) => hans;
                    const messageDialog = new OO.ui.MessageDialog();
                    windowManager = new OO.ui.WindowManager();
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
                } catch (error) {
                    console.warn("Widget:VandalReportButton", error);
                    mw.notify("请登录并成为自动确认用户后再尝试发起申请。", { type: "warn" });
                } finally {
                    windowManager?.destroy();
                }
                return;
            }

            if (typeof window.libQuickRequest?.openTracked !== "function") {
                try {
                    await mw.loader.using("ext.gadget.QuickRequest");
                } catch {
                    // 新接口不可用时统一回退到原链接。
                }
            }
            const api = window.libQuickRequest;
            if (typeof api?.openTracked !== "function") {
                if (["https:", "http:"].includes(link.protocol)) {
                    location.href = link.href;
                } else {
                    mw.notify("无法打开申请表单。", { type: "error" });
                }
                return;
            }

            const targetUser = link.dataset.user?.trim()
                || $(link).closest(".vandal-report-button").attr("data-user")?.trim()
                || mw.config.get("wgRelevantUserName")?.trim();
            const preset = targetUser ? { 1: targetUser } : undefined;
            await api.openTracked("vandalReport", preset);
        } catch (error) {
            console.warn("Widget:VandalReportButton", error);
            mw.notify("无法打开申请表单，请重试。", { type: "error" });
        } finally {
            release();
        }
    });
}]);
