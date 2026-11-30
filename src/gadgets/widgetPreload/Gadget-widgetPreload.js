"use strict";
$(() => {
    const toUpperFirstCase = (t) => `${`${t[0]}`.substring(0, 1).toUpperCase()}${`${t}`.substring(1)}`;
    if (!mw.config.get("wgCurRevisionId")) {
        const regex = /[-_,./\\]/;
        if (regex.test(mw.config.get("wgPageName"))) {
            window.onbeforeunload = undefined;
            $(window).off("beforeunload");
            // 直接跳转也要遵循主站 Common.js 的域名选择规则。
            const server = new URL(location.origin);
            const appHost = "mobile.moegirl.org.cn";
            const mzhHost = "mzh.moegirl.org.cn";
            if (["zh.moegirl.org.cn", mzhHost, appHost].includes(server.hostname)) {
                const isMoepadApp = /Moepad/i.test(navigator.userAgent) || typeof Reflect.get(window, "callFlutterUserFeedback") === "function";
                const webHost = server.hostname === appHost ? mzhHost : server.hostname;
                server.hostname = isMoepadApp ? appHost : webHost;
            }
            location.replace(`${server.origin}${mw.config.get("wgScriptPath")}/index.php?action=edit&title=${mw.config.get("wgPageName").replace(/ |_/g, "").replace(/^([^/]*)[/\\].*$/i, "$1").split(regex).map((n) => toUpperFirstCase(n)).join("")}`);
            return;
        }
        const flag = `wg${mw.config.get("wgTitle")}`.replace(/ /g, "");
        $("#wpTextbox1").val(`<noinclude> </noinclude><includeonly><!--{if !isset($${flag}) || !$${flag}}--><!--{assign var="${flag}" value=true scope="global"}--><script>\n"use strict";\nwindow.RLQ = window.RLQ || [];\nwindow.RLQ.push(["jquery", () => {\n\n}]);\n</script><!--{/if}--></includeonly>`);

        if ($("#mw-content-text > .mw-parser-output > .noarticletext")[0]) {
            $(document.body).addClass("noWidget");
        }
    }
});
