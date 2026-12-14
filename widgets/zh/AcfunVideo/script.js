"use strict";
(window.RLQ ||= []).push([["mediawiki.base", "jquery"], () => {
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
        const iframeHrefBase = "https://www.acfun.cn/player/";
        const run = () => {
            $(".acfun-video-container:not(.exec)").addClass("exec").each((_, ele) => {
                const dataset = ele.dataset,
                    _id = dataset.id ?? "",
                    id = _id.replace(/^ac/i, ""),
                    selfbox = $(ele);
                let prefix;
                if (/^(?:ac)?\d{1,9}$/i.test(_id)) {
                    prefix = {
                        href: "ac",
                        iframe: "ac",
                    };
                } else {
                    return ele.outerHTML = "<i>id错误</i>";
                }
                let page = parseInt(+(dataset.page || 1));
                if (isNaN(page) || page < 1) {
                    page = 1;
                }
                const { title } = dataset;
                const height = cssLengthUnitValidator(dataset.height, "441px", (isValidated) => isValidated || selfbox.removeAttr("data-height"));
                const width = cssLengthUnitValidator(dataset.width, "665px", (isValidated) => isValidated || selfbox.removeAttr("data-width"));
                const maxHeight = cssLengthUnitValidator(dataset.maxHeight, undefined, (isValidated) => isValidated || selfbox.removeAttr("data-max-height"));
                const maxWidth = cssLengthUnitValidator(dataset.maxWidth, undefined, (isValidated) => isValidated || selfbox.removeAttr("data-max-width"));
                const iframeContainer = selfbox.find(".acfun-iframe-container");
                const titleText = $("<a/>").attr("rel", "nofollow noreferrer noopener").addClass("external text").attr({
                    href: `https://www.acfun.cn/v/${prefix.href}${id}_${page}`,
                    target: "_blank",
                }).prependTo(selfbox.find(".acfun-title"));
                const iframe = $("<iframe/>").attr({
                    frameborder: 0,
                    scrolling: "no",
                    src: "",
                    allowfullscreen: true,
                    "class": "acfun-iframe",
                }).css({
                    width: width,
                    height: height,
                    "max-width": maxWidth,
                    "max-height": maxHeight,
                });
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
                titleText.text((title || prefix.href + id) + ([0, 1].includes(page) ? ` (${page})` : ""));
                iframe.attr("data-src", `${iframeHrefBase + prefix.iframe}${id}`);
                lazyLoadObserver.observe(iframe[0]);
                // toggle
                selfbox.find(".acfun-toggle").on("click", ({ currentTarget }) => {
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
            });
        };
        $(run);
        mw.hook("wikipage.content").add(run);
        $(window).on("load", run);
        setTimeout(() => {
            $('.acfun-video-container.exec[data-auto-expand="true"]').find(".acfun-toggle").trigger("click");
        }, 100);
    } catch (e) {
        // eslint-disable-next-line prefer-template
        prompt("AcfunVideo模板执行出现问题，请复制以下内容并在提问求助区处粘贴寻求帮助：", navigator.userAgent + " : " + e + " " + e.stack.split("\n")[1].trim());
    }
}]);
