"use strict";
window.RLQ ||= [];
window.RLQ.push([["ext.gadget.libIframePlayer", "ext.gadget.libOOUIDialog", "jquery", "ext.gadget.site-lib"], () => {
    try {
        const types = ["large", "compact"];
        const embedPodcastdomain = "https://open.spotify.com/embed-podcast";
        const embedNormaldomain = "https://open.spotify.com/embed";
        const parseURI = (u) => {
            if (typeof u !== "string") {
                return false;
            }
            const cleanUrl = u.replace(/\?.*$/, "");
            const normal = /^spotify:(track|album|artist|show|episode|playlist):([a-zA-Z0-9]{22})$/.exec(cleanUrl)
                || /^https?:\/\/(?:open|play)\.spotify\.com\/(track|album|artist|show|episode|playlist)\/([a-zA-Z0-9]{22})\/?$/.exec(cleanUrl);
            if (normal) {
                return `${normal[1]}/${normal[2]}`;
            }
            const playlist = /^spotify:user:([^:]+):playlist:([a-zA-Z0-9]{22})$/.exec(cleanUrl)
                || /^https?:\/\/(?:open|play)\.spotify\.com\/user\/([^/]+)\/playlist\/([a-zA-Z0-9]{22})\/?$/.exec(cleanUrl);
            if (playlist) {
                try {
                    // 旧版歌单的用户名只占一个路径段，已编码的名称不要重复编码。
                    const owner = decodeURIComponent(playlist[1]);
                    if (!/^(?:\.|\.\.)$|[/\\?#]/.test(owner)) {
                        return `user/${encodeURIComponent(owner)}/playlist/${playlist[2]}`;
                    }
                } catch {
                    return false;
                }
            }
            return false;
        };
        const run = () => {
            $(".spotify:not(.exec)").each((_, that) => {
                const self = $(that);
                self.addClass("exec");
                const id = that.dataset.id;
                const title = that.dataset.title;
                const type = (that.dataset.type || "large").toLowerCase();
                const uri = parseURI(id);
                let float = that.dataset.float,
                    width = parseInt(that.dataset.width);
                // 检测ID是否合法，不合法则抛出异常。
                if (typeof uri !== "string") {
                    self.addClass("spotify-error").text("Error in widget:Spotify: Invalid id.");
                    return;
                }
                // 检测类型是否合法（在类型表内），不合法则抛出异常。
                if (!types.includes(type)) {
                    self.addClass("spotify-error").text("Error in widget:Spotify: Invalid type.");
                    return;
                }
                // 检测宽度是否合法（纯数字、260 < width < 510），不合法则使用默认值。
                if (isNaN(width) || width < 250 || width > 640) {
                    width = type === "large" ? 250 : 300;
                }
                // 检测浮动类型是否合法，若不为left或right则设定为none
                if (!["left", "right"].includes(float)) {
                    float = "none";
                }
                // 设置高度
                const height = type === "large" ? width + 80 : 80;
                if (float !== "none") {
                    self.addClass(`float-${float}`);
                }
                const link = $("<a>").attr({
                    href: `https://open.spotify.com/${uri}`,
                    target: "_blank",
                    rel: "nofollow noreferrer noopener",
                }).addClass("external text").append($("<img>").attr("src", "https://open.spotifycdn.com/cdn/images/favicon.0f31d2ea.ico"));
                const notice = $("<a>").attr("href", "#").addClass("spotifyCopyrightNotice").text(wgULS("著作权提示", "著作權提示"));
                self.empty().addClass("iframe-player-audio").css("--iframe-player-audio-width", `${width}px`).append($("<div>").addClass("subinfo").append(link, $("<span>").append("[", notice, "]")))
                    .attr("title", `${title || that.title || `id ${uri.replaceAll("/", ":")}`} - Spotify`);
                const isPodcast = /^(?:episode|show)\//.test(uri);
                const src = `${isPodcast ? embedPodcastdomain : embedNormaldomain}/${uri}`;
                iframePlayer.mount(that, {
                    src,
                    width: `${width}px`,
                    height: `${height}px`,
                    overlaySize: true,
                    prepend: true,
                    iframeClass: "spotify-iframe",
                    overlayClass: "spotify-loading-overlay",
                    iframeAttrs: {
                        allowtransparency: "true",
                        allow: "encrypted-media",
                    },
                    transformSrc: (rawSrc, iframe) => {
                        const url = new URL(rawSrc);
                        // 播放器初次加载时选色；切换站点主题不重载已经打开的播放器。
                        if (getComputedStyle(iframe).colorScheme === "dark") {
                            url.searchParams.set("theme", "0");
                        }
                        return url.href;
                    },
                });
                notice.on("click", (event) => {
                    event.preventDefault();
                    oouiDialog.alert(wgULS(
                        "Spotify 限制了非会员用户的站外音乐播放功能，如果您未在 Spotify 网站登录，或登录非会员账户，则只能播放前30秒。<br>此时我们建议点击 Spotify 图标，跳转到歌曲页面欣赏。",
                        "Spotify 限制了非會員使用者在站外播放音樂。如果您未在 Spotify 網站登入，或登入非會員帳號，則只能播放前 30 秒。<br>此時建議點擊 Spotify 圖示，前往歌曲頁面欣賞。",
                    ));
                });
            });
        };
        $(run);
        mw.hook("wikipage.content").add(run);
        $(window).on("load", run);
    } catch (e) {
        // eslint-disable-next-line prefer-template
        oouiDialog.alert($("<di" + "v>").text(wgULS("Spotify 模板执行出现问题，请复制以下内容并在提问求助区处粘贴寻求帮助：", "Spotify 模板執行出現問題，請複製以下內容並在提問求助區貼上以尋求協助：")).append($("<pr" + "e>").text("wgPageName: " + mw.config.get("wgPageName") + "\n" + "wgArticleId: " + mw.config.get("wgArticleId") + "\n" + "wgRevisionId: " + mw.config.get("wgRevisionId") + "\n----\nUser Agent: " + navigator.userAgent + "\n----\n" + e + "\n" + e.stack.split("\n")[1].trim())), {
            size: "medium",
        });
    }
}]);
