"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.user"], () => {
    const groups = mw.config.get("wgUserGroups") || [];
    const isAutoconfirmed = mw.user.isNamed() && groups.includes("autoconfirmed");

    $(() => {
        $(".checkuser-record-button a").removeAttr("target");
    });

    let busy = false;
    const release = () => {
        busy = false;
    };
    $(document).on("click", ".checkuser-record-button a", async (e) => {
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
                        uls(`用户查核记录申请按钮仅面向自动确认用户开放，请${info}后重试！`, `使用者查核記錄申請按鈕僅面向自動確認使用者開放，請${info}後重試！`),
                    );
                    await windowManager.openWindow(messageDialog, {
                        actions: [{
                            action: "accept",
                            label: uls("我知道了", "我知道了"),
                            flags: "primary",
                        }],
                    }).closed;
                } catch (error) {
                    console.warn("Widget:CheckuserRecordButton", error);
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

            // 与站内日期模板统一使用北京时间。
            const date = new Intl.DateTimeFormat("sv-SE", {
                timeZone: "Asia/Shanghai",
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
            }).format(new Date()).replaceAll("-", ".");
            const userName = groups.includes("checkuser") ? mw.config.get("wgUserName") || "" : "";
            const preset = { 日期: date, ...userName ? { 执行人: userName } : {} };
            await api.openTracked("checkuserRecord", preset);
        } catch (error) {
            console.warn("Widget:CheckuserRecordButton", error);
            mw.notify("无法打开申请表单，请重试。", { type: "error" });
        } finally {
            release();
        }
    });
}]);
