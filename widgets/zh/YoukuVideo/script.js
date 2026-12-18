"use strict";
(window.RLQ ||= []).push(["jquery", () => {
    try {
        const isNaN = Number.isNaN || window.isNaN;
        const cssLengthUnitValidator = (length, defaultValue, callback) => {
            if (typeof length !== "string" || length.length === 0) {
                callback(false);
                return defaultValue;
            }
            const parsedNumber = parseFloat(length.replace(/[a-z]+/i, ""));
            if (isNaN(parsedNumber) || parsedNumber <= 0) {
                callback(false);
                return defaultValue;
            }
            if (/^(?:\d+|\d*\.\d+)(?:em|ex|ch|rem|vw|vh|vmin|vmax|cm|mm|Q|in|pc|pt|px|%)$/.test(length)) {
                callback(true);
                return length;
            }
            if (/^(?:\d+|\d*\.\d+)$/.test(length)) {
                callback(true);
                return `${length}px`;
            }
            callback(false);
            return defaultValue;
        };
        const placeholderToggle = (iframe) => {
            if (iframe.data("displayFlag")) {
                iframe.data("displayFlag", false);
                iframe.data("placeholder").fadeOut(370);
            }
        };
        let lazyLoadObserver;
        if (Reflect.has(window, "IntersectionObserver")
            && Reflect.has(window, "IntersectionObserverEntry")
            && Reflect.has(window.IntersectionObserverEntry.prototype, "intersectionRatio")
            && Reflect.has(window.IntersectionObserverEntry.prototype, "isIntersecting")) {
            lazyLoadObserver = new IntersectionObserver((entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        entry.target.src = entry.target.dataset.src;
                        setTimeout(() => {
                            placeholderToggle($(entry.target));
                        }, 13070);
                        lazyLoadObserver.unobserve(entry.target);
                    }
                });
            });
        } else {
            lazyLoadObserver = {
                observe: (target) => {
                    target.src = target.dataset.src;
                    setTimeout(() => {
                        placeholderToggle($(target));
                    }, 13070);
                },
            };
        }
        const iframeHrefBase = "https://player.youku.com/embed/";
        const run = () => {
            $(".youku-video-container:not(.exec)").addClass("exec").each((_, ele) => {
                const dataset = ele.dataset,
                    id = dataset.id ?? "",
                    selfbox = $(ele);
                if (!/^[a-z\d]+={0,2}$/i.test(id)) {
                    return ele.outerHTML = "<i>id错误</i>";
                }
                const { title } = dataset;
                const height = cssLengthUnitValidator(dataset.height, "404px", (isValidated) => isValidated || selfbox.removeAttr("data-height"));
                const width = cssLengthUnitValidator(dataset.width, "510px", (isValidated) => isValidated || selfbox.removeAttr("data-width"));
                const maxHeight = cssLengthUnitValidator(dataset.maxHeight, "100vh", (isValidated) => isValidated || selfbox.removeAttr("data-max-height"));
                const maxWidth = cssLengthUnitValidator(dataset.maxWidth, "100vw", (isValidated) => isValidated || selfbox.removeAttr("data-max-width"));
                const iframeContainer = selfbox.find(".youku-iframe-container");
                const titleText = $("<a/>").attr("rel", "nofollow noreferrer noopener").addClass("external text").attr({
                    href: `https://v.youku.com/v_show/id_${id}.html`,
                    target: "_blank",
                }).prependTo(selfbox.find(".youku-title"));
                const iframe = $("<iframe/>").attr({
                    frameborder: 0,
                    scrolling: "no",
                    src: "",
                    allowfullscreen: true,
                    "class": "youku-iframe",
                }).css({
                    width: width,
                    height: height,
                    "max-width": maxWidth,
                    "max-height": maxHeight,
                });
                titleText.text(title || `Youku 视频：${id}`);
                iframeContainer.css({
                    width: width,
                    height: height,
                    "max-width": maxWidth,
                    "max-height": maxHeight,
                });
                iframe.appendTo(iframeContainer);
                const div = $("<div/>");
                div.css({
                    position: "absolute",
                    top: "0",
                    left: "0",
                    bottom: "0",
                    right: "0",
                    "z-index": "99",
                    display: "flex",
                    "align-items": "center",
                    background: "rgba(255, 255, 255, .37)",
                });
                const text = $("<div/>");
                text.css({
                    "text-align": "center",
                    width: "100%",
                }).text("正在加载中，若长时间空白则说明是网络问题……");
                div.append(text).appendTo(iframeContainer);
                iframe.data({
                    placeholder: div,
                    displayFlag: true,
                });
                iframe[0].addEventListener("load", () => {
                    placeholderToggle(iframe);
                });
                iframe.attr("data-src", `${iframeHrefBase}${id}`);
                // toggle
                selfbox.find(".youku-toggle").on("click", ({ currentTarget }) => {
                    const self = $(currentTarget);
                    selfbox.width(iframeContainer.outerWidth(true));
                    selfbox.toggleClass("onshow");
                    iframeContainer.toggle();
                    if (selfbox.hasClass("onshow")) {
                        self.text("隐藏视频");
                        $(window).trigger("resize");
                    } else {
                        self.text("显示视频");
                        selfbox.removeAttr("style");
                    }
                });
                lazyLoadObserver.observe(iframe[0]);
            });
        };
        $(run);
        mw.hook("wikipage.content").add(run);
        $(window).on("load", run);
        setTimeout(() => {
            $('.youku-video-container.exec[data-auto-expand="true"]').find(".youku-toggle").trigger("click");
        }, 100);
    } catch (e) {
        // eslint-disable-next-line prefer-template
        prompt("YoukuVideo模板执行出现问题，请复制以下内容并在提问求助区处粘贴寻求帮助：", navigator.userAgent + " : " + e + " " + e.stack.split("\n")[1].trim());
    }
}]);
