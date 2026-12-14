"use strict";
window.addEventListener("load", () => {
    if (new Date().getTime() - 1554086400000 > 1000 * 60 * 60 * 24) {
        return;
    }
    if (!$("body").is(".skin-vector.page-Mainpage.rootpage-Mainpage.action-view")) {
        return;
    }
    if (window.innerWidth < 1280) {
        return;
    }
    const logo = $("<img>");
    logo.attr({
        title: "愚人节从2019-4-1 11:40(JST)开始（x",
        src: "https://storage.moegirl.org.cn/moegirl/commons/d/d4/%E8%8F%85%E4%B9%89%E4%BC%9F_%E4%BB%A4%E5%92%8C.png",
    });
    logo.css({
        position: "absolute",
        top: "0",
        left: "0",
        "z-index": "9999",
        height: "320px",
        cursor: "pointer",
    });
    logo.on("click", () => {
        window.open("https://zh.moegirl.org.cn/Mainpage", "_self");
    });
    $("body").css({
        position: "relative",
        background: "#f6f6f6",
    });
    $("#bodyContent").css({
        position: "relative",
        "z-index": "9999999",
    });
    $("#mainpage").css({
        background: "white",
    });
    $("#localNotice").css({
        "margin-bottom": "2em",
    });
    $("body").append(logo);
});
