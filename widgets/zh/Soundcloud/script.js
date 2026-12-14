"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base"], () => {
    try {
        const layouts = ["classic", "visual"];
        const truthy = [1, "1", "true", "yes", "on"];
        const placeholderToggle = (iframe) => {
            if (iframe.data("displayFlag")) {
                iframe.data("displayFlag", false);
                iframe.data("placeholder").fadeOut(370);
            }
        };
        const colorVerify = (str, defaultStr) => typeof str === "string" && /^[\da-f]{6}$/i.test(str) ? str : defaultStr;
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
        const run = () => {
            $(".soundcloud:not(.exec)").each((_, that) => {
                const self = $(that);
                self.addClass("exec");
                const id = that.dataset.id;
                const layout = that.dataset.layout;
                if (!layouts.includes(layout)) {
                    return;
                }
                const showRelated = truthy.includes(that.dataset.showRelated);
                const showComments = truthy.includes(that.dataset.showComments);
                const showUser = truthy.includes(that.dataset.showUser);
                const showReposts = truthy.includes(that.dataset.showReposts);
                const showTeaser = truthy.includes(that.dataset.showTeaser);
                let width = parseInt(that.dataset.width);
                let height = parseInt(that.dataset.height);
                let float = that.dataset.float;
                if (!/^\d+$/.test(id)) {
                    return self.css("color", "red").text("Error in widget:Soundcloud: Invalid id.");
                }
                const title = that.dataset.title;
                const link = that.dataset.link;
                const color = colorVerify(that.dataset.backgroundcolorColor, "ff5500");
                if (isNaN(width)) {
                    width = 0;
                }
                if (width < 300) {
                    width = 300;
                } else if (width >= 1000) {
                    width = 1000;
                }
                if (layout === "visual" && ![300, 450, 600].includes(height)) {
                    height = 450;
                } else if (layout === "classic") {
                    height = 166;
                }
                if (!["left", "right"].includes(float)) {
                    float = "none";
                }
                if (float !== "none") {
                    self.addClass(`float-${float}`);
                }
                self.empty().attr("title", `${title || that.title || `id ${id}`} - Soundcloud`);

                if (link) {
                    try {
                        const uri = new URL(link, location.href);
                        if (["https:", "http:"].includes(uri.protocol) && (uri.host === "soundcloud.com" || uri.host.endsWith(".soundcloud.com"))) {
                            const linkElement = $("<a>", { rel: "nofollow noreferrer noopener", "class": "external text", href: uri.href, target: "_blank" });
                            linkElement.append($("<img>", { src: "https://a-v2.sndcdn.com/assets/images/sc-icons/favicon-2cadd14bdb.ico", alt: "" }));
                            self.append($("<div>", { "class": "subinfo" }).append(linkElement));
                        }
                    } catch { }
                }

                const iframe = $("<iframe/>");

                const src = new URL("https://w.soundcloud.com/player/", location.href);

                src.searchParams.set("url", `https://api.soundcloud.com/tracks/${id}`);
                src.searchParams.set("color", `#${color}`);
                src.searchParams.set("auto_play", "false");
                src.searchParams.set("hide_related", `${!showRelated}`);
                src.searchParams.set("show_comments", `${showComments}`);
                src.searchParams.set("show_user", `${showUser}`);
                src.searchParams.set("show_reposts", `${showReposts}`);
                src.searchParams.set("show_teaser", `${showTeaser}`);

                if (layouts.includes(layout)) {
                    src.searchParams.set(layout, "true");
                }

                iframe.attr("data-src", `${src}`);
                iframe.height(height);
                if (width === "auto") {
                    iframe.css("width", "auto");
                } else {
                    iframe.width(width);
                }
                self.prepend(iframe);
                const div = $("<div/>");
                div.width(iframe.width()).height(height).css({
                    position: "absolute",
                    top: "0",
                    left: "0",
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
                div.append(text).appendTo(self);
                iframe.data({
                    placeholder: div,
                    displayFlag: true,
                });
                iframe[0].addEventListener("load", () => {
                    placeholderToggle(iframe);
                });
                lazyLoadObserver.observe(iframe[0]);
            });
        };
        $(run);
        mw.hook("wikipage.content").add(run);
        $(window).on("load", run);
    } catch (e) {
        const stackLine = e.stack ? e.stack.split("\n")[1].trim() : "No stack trace";
        prompt("Soundcloud模板执行出现问题，请复制以下内容并在提问求助区处粘贴寻求帮助：", `${navigator.userAgent} : ${e} ${stackLine}`);
    }
}]);
