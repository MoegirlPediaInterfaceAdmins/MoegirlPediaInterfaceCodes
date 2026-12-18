"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base", "ext.gadget.libIframePlayer", "ext.gadget.site-lib"], () => {
    try {
        const layouts = ["classic", "visual"];
        const truthy = [1, "1", "true", "yes", "on"];
        const colorVerify = (str, defaultStr) => typeof str === "string" && /^[\da-f]{6}$/i.test(str) ? str : defaultStr;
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
                    self.addClass("soundcloud-error").text("Error in widget:Soundcloud: Invalid id.");
                    return;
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

                iframePlayer.mount(that, {
                    src: src.href,
                    width: `${width}px`,
                    height: `${height}px`,
                    overlaySize: true,
                    prepend: true,
                    iframeClass: "soundcloud-iframe",
                    overlayClass: "soundcloud-loading-overlay",
                });
            });
        };
        $(run);
        mw.hook("wikipage.content").add(run);
        $(window).on("load", run);
    } catch (e) {
        const stackLine = e.stack ? e.stack.split("\n")[1].trim() : "No stack trace";
        prompt(wgULS("Soundcloud模板执行出现问题，请复制以下内容并在提问求助区处粘贴寻求帮助：", "Soundcloud模板執行出現問題，請複製以下內容並在提問求助區貼上以尋求協助："), `${navigator.userAgent} : ${e} ${stackLine}`);
    }
}]);
