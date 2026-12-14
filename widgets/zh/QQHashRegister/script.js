// <pre>
"use strict";
window.RLQ ||= [];
window.RLQ.push([["mediawiki.base", "jquery", "ext.gadget.site-lib"], () => {
    const isAutoconfirmedUser = mw.config.get("wgUserGroups").includes("autoconfirmed");
    const QQHashRegisterText = wgULS("点此登记QQ号码", "點此登記QQ號碼");
    const QQHashRegisterEditingText = wgULS("登记中……", "登記中……");
    const errorTextPrefix = wgULS("错误信息", "錯誤訊息");
    const autoconfirmedUser = wgULS("自动确认用户", "自動確認使用者", null, null, "自動確認用戶");
    const autoconfirmedUserLink = `<a target="_blank" rel="nofollow noreferrer noopener" class="external text" href="/萌娘百科:自动确认用户" title="${autoconfirmedUser}">${autoconfirmedUser}</a>`;
    const notAutoconfirmedUser = wgULS(`您尚未成为${autoconfirmedUserLink}，您需要手动登记您的QQ号码，点击确定将会引导您到编辑界面，按提示保存即可完成登记`, `您尚未成為${autoconfirmedUserLink}，您需要手動登記您的QQ號碼，點選確定將會引導您到編輯介面，按提示儲存即可完成登記`);
    const QQHashRegister = $("<button>").addClass("mw-ui-button mw-ui-progressive").text(QQHashRegisterText).appendTo("#QQHashRegister");
    const wgUserName = mw.config.get("wgUserName"); // 此处需要原始用户名
    if (typeof wgUserName !== "string" || wgUserName.length === 0) {
        QQHashRegister.prop("disabled", true).text(wgULS("您尚未登录，请登录后刷新本页面再试", "您尚未登入，請登入後重新整理本頁面再試"));
        return;
    }
    const loadingPromise = mw.loader.using(["oojs-ui", "oojs-ui-widgets", "oojs-ui.styles.indicators", "oojs-ui.styles.icons-alerts", "mediawiki.api", "ext.gadget.libHashwasm", "ext.gadget.libOOUIDialog"]);
    const oouiDialogOption = {
        title: QQHashRegister.closest(".infoBoxContent").children(".infoBoxTitle").text(),
        textInput: {
            validate: /^[1-9]\d{4,9}$/,
        },
    };
    QQHashRegister.on("click", async () => {
        QQHashRegister.prop("disabled", true);
        await loadingPromise;
        const QQ = (await oouiDialog.prompt(wgULS("请输入您的QQ号（5-10位纯数字）", "請輸入您的QQ號（5-10位純數字）"), oouiDialogOption))?.trim?.();
        if (typeof QQ !== "string") {
            QQHashRegister.prop("disabled", false);
            return;
        }
        if (typeof QQ !== "string" || !/^[1-9]\d{4,9}$/.test(QQ)) {
            await oouiDialog.alert(wgULS("您输入的内容格式有误，请重试！", "您輸入的內容格式有誤，請重試！"), oouiDialogOption);
            QQHashRegister.prop("disabled", false);
            return;
        }

        if (!await oouiDialog.confirm(`${wgULS("请确认您的QQ号为", "請確認您的QQ號為")}：${QQ}<br>${isAutoconfirmedUser ? wgULS("点击确认将会提交", "點選確認將會提交") : notAutoconfirmedUser}。`, oouiDialogOption)) {
            QQHashRegister.prop("disabled", false);
            return;
        }
        const hash = await hashwasm.sha3(`MoegirlPediaUserQQHash-${wgUserName}-${QQ}`, 512);
        if (!isAutoconfirmedUser) {
            open(`/User:${wgUserName}/QQHash?action=edit&summary=登记QQ号信息&preload=Template%3AQQHashRegister%2Fpreload&preloadparams%5B%5D=${hash}#wpTextbox1`, "_blank");
            QQHashRegister.prop("disabled", false);
            return;
        }
        QQHashRegister.text(QQHashRegisterEditingText);
        try {
            const result = await new mw.Api().postWithToken("csrf", {
                action: "edit",
                title: `User:${wgUserName}/QQHash`,
                text: `{{QQHash|${hash}}}`,
                summary: "登记QQ号信息",
                tags: "Automation tool",
                watchlist: "watch",
            });
            if (Reflect.has(result, "error")) {
                throw result.error;
            }
            console.info("QQHashRegister [edit]", result);
            if (await oouiDialog.confirm(wgULS("登记成功！您是否要查看登记页面？", "登記成功！您是否要檢視登記頁面？"), oouiDialogOption)) {
                open(`/User:${wgUserName}/QQHash`, "_blank");
            }
        } catch (e) {
            console.error("QQHashRegister [edit]", e);
            await oouiDialog.alert(`${wgULS("登记失败，请稍候再试=。=", "登記失敗，請稍候再試=。=")}<hr>${errorTextPrefix}：${JSON.stringify(e, (_, v) => {
                if (v instanceof Error) {
                    return v.toString();
                }
                return v;
            }, 4)}`, oouiDialogOption);
        }
        QQHashRegister.text(QQHashRegisterText);
        QQHashRegister.prop("disabled", false);
    });
}]);
// </pre>
