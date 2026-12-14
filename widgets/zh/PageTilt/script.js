"use strict";
window.RLQ ||= [];
window.RLQ.push(() => {
    const date = new Date();
    if (date.getDate() === 1 && date.getMonth() === 3 && $("body").is(".page-Mainpage")) {
        $("body").addClass("foolish");
    }
    if (!$("body").is(".page-Mainpage.foolish, .page-Template_首页_专题_愚人节_2018, .page-强迫症")) {
        return;
    }
    setInterval(() => {
        $(`${['#mw-head [id^="p-"]', '#mw-head [id^="pt-"]', '#mw-panel [id^="n-"]', "#firstHeading", "#siteSub", "#mw-content-text > .mw-parser-output > *:not(#mf-centercontainer)", 'body.mainpage #mw-content-text > .mw-parser-output #mainpage > [id^="mainpage-"]', 'body.mainpage #mw-content-text > .mw-parser-output #mainpage > [class^="mainpage-"]', "#mw-normal-catlinks > ul > li", "#mw-data-after-content", '[id^="comment"]', "#footer-info-lastmod", "#footer-moegirl > ul > *", ".copyright", "#footer-places > *", "#footer-icons > *", "#heimu_toggle", ".backToTop"].join(":not(.fixtheobsession), ")}:not(.fixtheobsession)`).each(function (i) {
            const deg = $(this).width() < $(window).width() / 2 ? 2 : 1;
            $(this).addClass("fixtheobsession").css("transform", `rotate(${i % 2 ? "-" : ""}${deg}deg)`);
            if ($(this).closest('#mw-content-text, [id^="comment"]')[0] && deg === 1) {
                const margin = `${$(this).width() * 0.02}px`;
                $(this).css("margin-top", margin).css("margin-bottom", margin);
            }
        });
    }, 1000);
});
