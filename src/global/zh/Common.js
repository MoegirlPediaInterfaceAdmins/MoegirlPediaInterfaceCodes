/* 这里的任何JavaScript将在全站加载
 * 请尊重萌娘百科著作权，以下代码复制需要注明原自萌娘百科，并且附上URL地址http://zh.moegirl.org.cn/MediaWiki:Common.js
 * 著作权协定：知识共享 署名-非商业性使用-相同方式共享 4.0
 */
"use strict";
(async () => {
    // 三个域名共用页面缓存，按访问端校正配置与缓存中的链接。
    const fixSharedCacheServer = () => {
        const appHost = "mobile.moegirl.org.cn";
        const mzhHost = "mzh.moegirl.org.cn";
        const sharedHosts = new Set(["zh.moegirl.org.cn", mzhHost, appHost]);
        const { hostname, protocol } = location;
        if (!sharedHosts.has(hostname)) {
            return;
        }

        // 页面反馈小工具也使用这个原生桥接函数识别萌娘百科 App。
        const isMoepadApp = /Moepad/i.test(navigator.userAgent) || typeof Reflect.get(window, "callFlutterUserFeedback") === "function";
        // zh 和 mzh 是不同皮肤的桌面站，浏览器沿用当前桌面站的域名。
        const webHost = hostname === appHost ? mzhHost : hostname;
        const expectedHost = isMoepadApp ? appHost : webHost;
        const server = mw.config.get("wgServer");
        const expectedServer = server?.startsWith("//") ? `//${expectedHost}` : `${protocol}//${expectedHost}`;
        if (server !== expectedServer || mw.config.get("wgServerName") !== expectedHost) {
            mw.config.set({ wgServer: expectedServer, wgServerName: expectedHost });
        }

        const linkSelector = "a[href]";
        /** @param {Element} link */
        const fixLink = (link) => {
            const href = link.getAttribute("href")?.trim();
            if (!href || !/^(?:https?:)?\/\//i.test(href) || link.closest("pre, code, .no-fix-server")) {
                return;
            }

            try {
                const url = new URL(href, document.baseURI);
                if (!sharedHosts.has(url.hostname) || url.hostname === expectedHost) {
                    return;
                }
                url.hostname = expectedHost;
                link.setAttribute("href", href.startsWith("//") ? url.href.slice(url.protocol.length) : url.href);
            } catch {
                // 无效的链接保留原值。
            }
        };

        /** @param {JQuery | Element} $content */
        const fixLinks = ($content) => {
            $($content).find(linkSelector).addBack(linkSelector).each((_, link) => fixLink(link));
        };
        $(() => fixLinks(document.body));
        mw.hook("wikipage.content").add(fixLinks);

        /** @param {Event} event */
        const fixEventLink = (event) => {
            const link = event.target instanceof Element && event.target.closest(linkSelector);
            if (link) {
                fixLink(link);
            }
        };
        // 弹窗等可能在正文钩子触发之后插入。在链接处理器读取 href 前补正。
        for (const eventName of ["mousedown", "touchstart", "focusin", "click", "contextmenu"]) {
            document.addEventListener(eventName, fixEventLink, { capture: true, passive: true });
        }
    };
    fixSharedCacheServer();

    /* 函数定义体 */
    const { wgUserGroups, wgServer, wgScriptPath, wgPageName, wgAction, skin, wgNamespaceNumber, wgMainPageTitle } = mw.config.get();
    /* 以下为允许添加著作权声明的命名空间列表 */
    const copyRightsNameSpaces = [
        0, // （主）
        4, // 萌娘百科
        8, // MediaWiki
        10, // Template
        12, // Help
        274, // Widget
        828, // Module
    ];
    /* 检查是否为维护人员 */
    const allowedGroups = ["sysop", "patroller", "staff"];
    const allowedInGroup = wgUserGroups.filter((group) => allowedGroups.includes(group)).length > 0;
    /* MediaViewer#populateStatsFromXhr 错误屏蔽 */
    const { getResponseHeader } = XMLHttpRequest.prototype;
    XMLHttpRequest.prototype.getResponseHeader = function (name) {
        return `\n${this.getAllResponseHeaders().toLowerCase()}`.includes(`\n${name.toLowerCase()}: `) ? getResponseHeader.bind(this)(name) : (console.info(`Refused to get unsafe header "${name}"\n`, this, "\n", new Error().stack), null);
    };
    // Extension:MultimediaViewer的半透明化修改，用于保持背景文字处于原位，本应修改插件达成的，暂时先用JavaScript应急处理下
    const multimediaViewer = () => {
        const _scrollTo = window.scrollTo;
        let flag = location.hash.startsWith("#/media/");
        window.scrollTo = (xORoption, y) => {
            if (flag) {
                console.info("Prevent multimediaViewer called");
            } else if (y === undefined) {
                _scrollTo(xORoption);
            } else {
                _scrollTo(xORoption, y);
            }
        };
        setInterval(() => {
            $("a.image img[data-file-width], a.image img[data-file-height], .mw-mmv-filepage-buttons a.mw-mmv-view-expanded").not(".multimediaViewerScrollSet").each((_, ele) => {
                ele.addEventListener("click", (e) => {
                    const tabOrToggle = $(e.target).closest(".TabLabelText, .moe-tabs-label")[0] || $(e.target).closest("a").closest(".mw-customtoggle")[0];
                    if (tabOrToggle) {
                        e.preventDefault();
                        e.stopPropagation();
                        e.stopImmediatePropagation();
                        $(tabOrToggle).trigger("click");
                        return false;
                    }
                    flag = true;
                }, {
                    capture: true,
                });
                $(ele).addClass("multimediaViewerScrollSet");
            });
            if (document.querySelector(".mw-mmv-close")) {
                if (mw.config.get("wgMultimediaViewerInjected") !== "on") {
                    mw.config.set("wgMultimediaViewerInjected", "on");
                    $(".mw-mmv-image").off("click")[0].addEventListener("click", (e) => {
                        if ($(e.target).is("img")) {
                            window.open($(e.target).attr("src").replace(/(img\.moegirl\.org\.cn\/common\/)thumb\/([a-z\d]+\/[a-z\d]+\/)([^/]+)\/\d+px-\3/i, "$1$2$3"), "_blank").focus();
                            e.preventDefault();
                            e.stopPropagation();
                            e.stopImmediatePropagation();
                            return false;
                        } else if ($(e.target).closest(".error-box")[0]) {
                            return;
                        }
                        $(".mw-mmv-close").trigger("click");
                    }, {
                        capture: true,
                    });
                }
            } else if (mw.config.get("wgMultimediaViewerInjected") === "on") {
                flag = false;
                mw.config.set("wgMultimediaViewerInjected", "off");
            }
        }, 137);
    };
    /**
     * 跨站重定向页顶链接
     * @param { URL } url
     */
    const crossDomainLink = (url) => {
        const link = url.searchParams.get("title");
        const domain = url.hostname;
        const crossDomain = $("<div/>");
        const anchor = $("<a/>").addClass("no-fix-server");
        crossDomain.text("＜");
        anchor.attr("href", `${url}`).text(`${link} ${wgULS(`【来自 ${domain} 的跨站重定向】`, `【來自 ${domain} 的跨站重新導向】`)}`);
        crossDomain.append(anchor);
        $("#contentSub").prepend(crossDomain);
    };
    /**
     * 跨站重定向页顶链接
     * @param { URL } url
     */
    const crossDomainLinkMoeskin = (url) => {
        const link = url.searchParams.get("title");
        const domain = url.hostname;
        const crossDomain = $("<div/>");
        const anchor = $("<a/>").addClass("no-fix-server");
        crossDomain.html('<span class="moe-icon"><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 256 512"><path d="M31.7 239l136-136c9.4-9.4 24.6-9.4 33.9 0l22.6 22.6c9.4 9.4 9.4 24.6 0 33.9L127.9 256l96.4 96.4c9.4 9.4 9.4 24.6 0 33.9L201.7 409c-9.4 9.4-24.6 9.4-33.9 0l-136-136c-9.5-9.4-9.5-24.6-.1-34z" fill="currentColor"></path></svg></span>');
        anchor.attr("href", `${url}`).text(`${link} ${wgULS(`【来自 ${domain} 的跨站重定向】`, `【來自 ${domain} 的跨站重新導向】`)}`);
        crossDomain.append(anchor);
        $("#tagline").after(crossDomain);
    };
    // 复制修改内容
    const copyRights = async () => {
        await mw.loader.using("mediawiki.util");
        const div = $("<div>", {
            css: {
                position: "absolute",
                left: "-99999px",
                "z-index": "-99999",
            },
            html: `<pre></pre><br>\n${wgULS("阅读更多：", "閱讀更多：")}${/%/.test(mw.util.wikiUrlencode(wgPageName)) ? `${wgPageName}（${wgServer}${wgScriptPath}/${encodeURIComponent(wgPageName)} ）` : `${wgServer}${wgScriptPath}/${wgPageName}`}<br>\n本文引自萌娘百科(${wgServer.replace(/^\/\//, "https://")} )${wgULS("，文字内容默认使用《知识共享 署名-非商业性使用-相同方式共享 4.0》协议。", "，文字內容預設使用《知識共享 署名-非商業性使用-相同方式共享 4.0》協議。")}`,
        }).appendTo("body");
        const valueNode = div.find("pre");
        $("#mw-content-text").on("copy", () => {
            const selection = window.getSelection(),
                value = selection.toString(),
                range = selection.getRangeAt(0);
            if (!value.length || value.length < 128 // 当复制内容为空或长度小于定值时不添加声明
                || $(selection.anchorNode).add(selection.basenode).add(selection.focusNode).closest(".Wikiplus-InterBox")[0]) { // 如果选中了wikiplus的内容
                return;
            }
            valueNode.text(value);
            /* if (e.originalEvent.clipboardData?.setData) {
                e.originalEvent.clipboardData.setData("text/plain", div.text());
                e.originalEvent.clipboardData.setData("text/html", div.html());
            } else { */
            selection.selectAllChildren(div[0]);
            window.setTimeout(() => { // 以下将还原选区
                selection.removeAllRanges();
                selection.addRange(range);
                valueNode.empty();
            }, 0);
            // }
        });
    };
    // 页顶活动通知
    const noticeActivityClose = async () => {
        const noticeActivity = $("body").children("#content, #app").find("#notice-activity");
        const isMoeskin = skin === "moeskin";
        const styles = skin === "moeskin"
            ? {
                visible: {
                    "user-select": "none",
                    "text-align": "center",
                    "box-sizing": "inherit",
                    background: "none",
                    margin: "0",
                    border: "0",
                    font: "inherit",
                    "vertical-align": "baseline",
                    "text-decoration": "none",
                    position: "absolute",
                    top: ".2rem",
                    color: "#fff",
                    "background-color": "#00000080",
                    "border-radius": "99em",
                    padding: ".1rem .5rem",
                    "line-height": "1.5",
                    right: ".2rem",
                    "z-index": "999999",
                    cursor: "pointer",
                },
                hidden: {
                    top: "-0.8rem",
                },
            }
            : {
                visible: {
                    position: "absolute",
                    right: "1rem",
                    top: "50%",
                    transform: "translate(0,-50%)",
                    fontSize: "1rem",
                },
                hidden: {
                    transform: "translate(0,0)",
                },
            };
        if (noticeActivity.length > 0) {
            await mw.loader.using(["user.options"]);
            if (+mw.user.options.get("gadget-noticeActivity") === 1) {
                // noticeActivity.hide();
                // return;
            }
            const topNoticeId = noticeActivity.data("topNoticeId");
            const container = isMoeskin ? noticeActivity.parent() : noticeActivity;
            container.css("position", "relative");
            const children = container.children();
            const button = $("<span>");
            button.css(styles.visible);
            const link = $("<a>");
            link.attr({
                href: "javascript:void(0);",
            }).text(wgULS("隐藏活动通知", "隱藏活動通知"));
            button.append(link);
            if (!isMoeskin) {
                button.prepend("[").append(link).append("]");
            } else {
                link.css({
                    color: "white",
                });
            }
            container.append(button);
            let status = true;
            link.on("click", () => {
                if (status) {
                    status = false;
                    children.hide();
                    noticeActivity.css({
                        height: "0px",
                    });
                    container.css({
                        overflow: "visible",
                        "background-color": "transparent",
                    });
                    button.css(styles.hidden);
                    localStorage.setItem("AnnTools-notice-activity", topNoticeId);
                    link.text(wgULS("显示活动通知", "顯示活動通知"));
                } else {
                    status = true;
                    children.show();
                    noticeActivity.css({
                        height: "auto",
                    });
                    container.css({
                        overflow: "visible",
                        "background-color": isMoeskin ? "var(--theme-card-background-color)" : "transparent",
                    });
                    button.css(styles.visible);
                    localStorage.removeItem("AnnTools-notice-activity");
                    link.text(wgULS("隐藏活动通知", "隱藏活動通知"));
                }
            });
            const localStorageValue = localStorage.getItem("AnnTools-notice-activity");
            if (localStorageValue === topNoticeId) {
                link.trigger("click");
            }
        }
    };
    // 页顶通知
    const parseLocalStorageItemAsArray = (key) => {
        try {
            const result = JSON.parse(localStorage.getItem(key));
            return Array.isArray(result) ? result : [];
        } catch {
            return [];
        }
    };
    const topNoticeScroll = async () => {
        const siteNotice = $("body.skin-vector-2022 > #content > #siteNotice, body.skin-moeskin > #app > #moe-full-container > #moe-main-container > main > #moe-global-sidenav #moe-sidenav-sitenotice");
        if (siteNotice.length === 0) {
            return;
        }
        const noticeType = {
            pinnedAnnouncement: wgULS("置顶公告", "置頂公告"),
            newAnnouncement: wgULS("7日内新公告", "7日內新公告"),
            discussing: wgULS("新的讨论中提案、申请", "新的討論中提案、申請"),
            voting: wgULS("新的投票中提案、申请", "新的投票中提案、申請"),
            voted: wgULS("新的已投票结束提案、申请", "新的已投票結束提案、申請"),
        };
        const newNotices = [];
        Object.keys(noticeType).forEach((type) => {
            const id = type;
            const $notice = siteNotice.find(`#topNotice-${type}`);
            if ($notice.length === 0) {
                return;
            }
            const links = $notice.find("a");
            const existLinks = parseLocalStorageItemAsArray(`AnnTools-top-notice-exist-${id}`);
            const currentLinks = [];
            const newLinks = [];
            links.each((_, link) => {
                const { href } = link;
                const text = link.text.trim();
                currentLinks.push(href);
                if (!existLinks.includes(href)) {
                    newLinks.push({
                        href: href,
                        text: text,
                    });
                }
            });
            localStorage.setItem(`AnnTools-top-notice-exist-${id}`, JSON.stringify(currentLinks));
            if (newLinks.length > 0) {
                newNotices.push({
                    type: noticeType[id],
                    links: newLinks,
                });
            }
        });
        if (newNotices.length > 0) {
            $("#mw-notification-area").appendTo("body");
            const notification = $("<dl>");
            newNotices.forEach((newNotice) => {
                notification.append(`<dt class="mw-parser-output" style="font-weight: 400;">${newNotice.type}：</dt>`);
                const dd = $("<dd>");
                const ul = $("<ul>");
                dd.css("marginLeft", ".9em");
                newNotice.links.forEach((link) => {
                    const li = $("<li>");
                    const a = $("<a>");
                    a.attr({
                        href: link.href,
                        target: "_blank",
                        "class": "external",
                    }).text(link.text);
                    a.appendTo(li);
                    li.appendTo(ul);
                });
                ul.appendTo(dd);
                dd.appendTo(notification);
            });
            notification.find("a").on("click", (e) => {
                e.stopImmediatePropagation();
                e.stopPropagation();
            });
            await mw.loader.using(["mediawiki.notification", "mediawiki.notify"]);
            mw.notify(notification, {
                autoHide: false,
                title: wgULS("有新的站务通知（点击通知空白处关闭）", "有新的站務通知（點擊通知空白處關閉）"),
            });
        }
    };
    // 跨站重定向允许的来源站点：仅萌娘百科姊妹站（本站 zh/mzh/mobile 不算跨站），
    // 口径与 Gadget-deletion.js、Gadget-backlog.js 的站点列表保持一致
    const CROSS_DOMAIN_SOURCE_HOSTS = new Set([
        "commons.moegirl.org.cn",
        "en.moegirl.org.cn",
        "ja.moegirl.org.cn",
        "library.moegirl.org.cn",
    ]);
    /**
     * 校验 rdfrom 是否为允许的跨站来源
     * @param { string } raw rdfrom 参数原值
     * @returns { URL | null } 通过校验的来源地址；协议、站点、路径或参数任一不符时为 null
     */
    const parseCrossDomainSource = (raw) => {
        let uri;
        try {
            uri = new URL(raw);
        } catch {
            return null;
        }
        // hostname 不含端口，也不含内嵌账号：命中白名单的主机换用非默认端口（或带 userinfo）时，
        // 仍会以「来自姊妹站」的名义把用户导向别处，因此一并拒绝
        if (uri.port !== "" || uri.username !== "" || uri.password !== "") {
            return null;
        }
        // 只接受 HTTPS 的条目路径：放行 javascript: 等伪协议会让页顶链接变成可执行脚本
        if (uri.protocol !== "https:" || !CROSS_DOMAIN_SOURCE_HOSTS.has(uri.hostname) || !uri.pathname.endsWith("/index.php")) {
            return null;
        }
        return uri.searchParams.get("title") && uri.searchParams.get("redirect") === "no" ? uri : null;
    };
    // 跨站重定向页顶链接
    const crossDomainDetect = () => {
        try {
            const rdfrom = new URLSearchParams(location.search).get("rdfrom");
            if (!rdfrom) {
                return;
            }
            const rdfromUri = parseCrossDomainSource(rdfrom);
            if (!rdfromUri) {
                return;
            }
            if (skin === "moeskin") {
                crossDomainLinkMoeskin(rdfromUri);
            } else {
                crossDomainLink(rdfromUri);
            }
        } catch (e) {
            console.error("Error in crossDomainDetect\n", e);
        }
    };
    // 修正hash跳转错误
    const hashJump = async () => {
        await mw.loader.using(["jquery.makeCollapsible"]);
        $(".mw-collapsible").makeCollapsible();
        const { hash } = location;
        location.hash = "";
        location.hash = hash;
    };
    /* 函数执行体 */
    await $.ready;
    await mw.loader.using("ext.gadget.site-lib");
    // Extension:MultimediaViewer的半透明化修改
    multimediaViewer();
    // Add "mainpage" class to the body element
    if (wgMainPageTitle === wgPageName && wgAction === "view") {
        $("body").addClass("mainpage");
    }
    // 复制内容著作权声明
    if (window.getSelection && !allowedInGroup && !["edit", "submit"].includes(wgAction) && copyRightsNameSpaces.includes(wgNamespaceNumber)) {
        copyRights();
    }
    // 修复代码编辑器$.ucFirst引用错误
    $.extend({
        ucFirst: (_s) => {
            const s = `${_s}`;
            return s.charAt(0).toUpperCase() + s.substring(1);
        },
    });
    // 注释内列表
    $(".reference-text > ul,.reference-text > ol").each((_, ele) => {
        if (ele.parentElement.childNodes[0] === ele) {
            $(ele).addClass("listInRef");
        }
    });
    // 修正hash跳转错误
    if ($(".mw-collapsible")[0] && location.hash !== "") {
        hashJump();
    }
    noticeActivityClose();
    // 跨站重定向页顶链接
    crossDomainDetect();
    if (wgUserGroups.includes("user")) {
        topNoticeScroll();
    }
    // 禁止移动被挂删的页面
    if (!allowedInGroup && $(".will2Be2Deleted")[0]) {
        $("#ca-move").remove();
    }
    // 以下代码必须在全部内容加载完成后才能正常工作
    $(window).on("load", () => {
        // 语言对应
        $(".mw-helplink").each((_, ele) => {
            if (!ele.href.endsWith("/zh")) {
                ele.href += "/zh";
            }
        });
    });
})();
