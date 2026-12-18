"use strict";
window.RLQ ||= [];
window.RLQ.push([["mediawiki.base", "jquery", "ext.gadget.libOOUIDialog", "ext.gadget.site-lib"], () => {
    try {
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
        const run = () => {
            $(".appleMusic:not(.exec)").each((_, that) => {
                const self = $(that);
                self.addClass("exec");
                const id = that.dataset.id;
                const area = that.dataset.area || "cn";
                const song = that.dataset.song;
                const title = that.dataset.title;
                let float = that.dataset.float;
                const width = 660;
                const isSong = /^\d+$/.test(song);
                const height = isSong ? 150 : 450;
                if (!/^[a-z]{2}$/i.test(area)) {
                    return self.addClass("appleMusic-error").text("Error in widget:AppleMusic: Invalid area.");
                }
                if (!/^\d+$/.test(id)) {
                    return self.addClass("appleMusic-error").text("Error in widget:AppleMusic: Invalid id.");
                }
                if (!["left", "right"].includes(float)) {
                    float = "none";
                }
                if (float !== "none") {
                    self.addClass(`float-${float}`);
                }
                const path = `/${area}/album/${id}${isSong ? `?i=${song}` : ""}`;
                const link = $("<a>").attr({
                    rel: "nofollow noreferrer noopener",
                    "class": "external text",
                    href: `https://music.apple.com${path}`,
                    target: "_blank",
                }).append($("<img>").attr("src", "https://music.apple.com/assets/favicon/favicon-32.png"));
                const notice = $("<a>").attr("href", "#").addClass("appleMusicCopyrightNotice").text(wgULS("会员提示", "會員提示"));
                self.empty().attr("title", `${title || that.title || `id ${id}${isSong ? ` song ${song}` : ""}`} - Apple Music`)
                    .append($("<div>").addClass("subinfo").append(link, $("<br>"), "[", notice, "]"));
                const iframe = $("<iframe/>");
                iframe.attr({
                    allow: "encrypted-media; clipboard-write",
                    "data-src": `https://embed.music.apple.com${path}${isSong ? "&" : "?"}theme=auto`,
                });
                iframe.width(width).height(height);
                const div = $("<div/>").addClass("appleMusic-loading-overlay").width(width).height(height)
                    .text(wgULS("正在加载中，若长时间空白则说明是网络问题……", "正在載入中，若長時間空白則表示網路有問題……", null, null, "正在載入中，若長時間空白則表示網絡有問題……")).appendTo(self);
                iframe.data({
                    placeholder: div,
                    displayFlag: true,
                });
                self.prepend(iframe);
                iframe[0].addEventListener("load", () => {
                    placeholderToggle(iframe);
                });
                notice.on("click", (event) => {
                    event.preventDefault();
                    oouiDialog.alert(wgULS(
                        "Apple Music 限制了未订阅 Apple Music 用户的站外音乐播放功能，如果您未在 Apple Music 网站登录订阅了 Apple Music 的账户，则只能播放随机30秒片段。<br>此时我们建议点击播放器右侧 Apple Music 图标，跳转到歌曲页面欣赏。",
                        "Apple Music 限制了未訂閱 Apple Music 的使用者在站外播放音樂。如果您未在 Apple Music 網站登入已訂閱 Apple Music 的帳號，則只能播放隨機 30 秒的片段。<br>此時建議點擊播放器右側的 Apple Music 圖示，前往歌曲頁面欣賞。",
                    ));
                });
                lazyLoadObserver.observe(iframe[0]);
            });
        };
        $(run);
        mw.hook("wikipage.content").add(run);
        $(window).on("load", run);
    } catch (e) {
        // eslint-disable-next-line prefer-template
        oouiDialog.alert($("<di" + "v>").text(wgULS("AppleMusic模板执行出现问题，请复制以下内容并在提问求助区处粘贴寻求帮助：", "AppleMusic模板執行出現問題，請複製以下內容並在提問求助區貼上以尋求協助：")).append($("<pr" + "e>").text("wgPageName: " + mw.config.get("wgPageName") + "\n" + "wgArticleId: " + mw.config.get("wgArticleId") + "\n" + "wgRevisionId: " + mw.config.get("wgRevisionId") + "\n----\nUser Agent: " + navigator.userAgent + "\n----\n" + e + "\n" + e.stack.split("\n")[1].trim())), {
            size: "medium",
        });
    }
}]);
