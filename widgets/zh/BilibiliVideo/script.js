"use strict";
(window.RLQ ||= []).push([
    [
        "mediawiki.base",
        "jquery",
        "ext.gadget.libIframePlayer",
        "ext.gadget.site-lib",
    ],
    async () => {
        const errMsg = {
            id: wgULS(
                '此处填写的id有误，请参考<a href="/Template:BilibiliVideo#firstHeading" target="_blank">模板文档</a>修正……',
                '此處填寫的 ID 有誤，請參考<a href="/Template:BilibiliVideo#firstHeading" target="_blank">模板文件</a>修正……',
            ),
            error: wgULS(
                "执行出现问题，请复制以下内容并在提问求助区处粘贴寻求帮助：$$$",
                "執行出現問題，請複製以下內容並貼到提問求助區：$$$",
            ),
            attr: wgULS(
                '下方填写的参数 $$$ 有误，请参考<a href="/Template:BilibiliVideo#firstHeading" target="_blank">模板文档</a>修正……',
                '下方填寫的參數 $$$ 有誤，請參考<a href="/Template:BilibiliVideo#firstHeading" target="_blank">模板文件</a>修正……',
            ),
        };
        await $.ready;
        const ifNamespaceAllow = [0, 4, 10, 12].includes(mw.config.get("wgNamespaceNumber"));
        const sanNode = $(`<${"span/"}>`);
        const genErr = (type, msg = "") => Reflect.has(errMsg, type) ? `<${"div"} style="font-style: italic; border: 1px dashed red;">BilibiliVideo模板：${errMsg[type].replace("$$$", sanNode.text(msg).html())}<${"/div"}>` : "";
        const injectErrMsgBefore = ($ele, type, msg = "") => $ele.before(genErr(type, msg));
        const getErrorType = (code) => {
            switch (code) {
                case 62003: {
                    return false;
                }
                case -403: {
                    return "forbidden";
                }
                default: {
                    return "failed";
                }
            }
        };
        /**
         * @param { string } id
         */
        const idCorrector = (id) => {
            let type = false;
            // 1. 有明确的 av 前缀且符合 aid 规则
            if (/^av[1-9]\d*$/i.test(id)) {
                type = "av";
            } else if (/^[bB][vV]1[FcwAPNKTMug3GV5Lj7EJnHpWsx4tb8haYeviqBz6rkCy12mUSDQX9RdoZf]{9}$/.test(id)) {
                type = "bv";
            } else if (/^[1-9]\d*$/.test(id)) {
                type = "av";
            } else if (/^1?[FcwAPNKTMug3GV5Lj7EJnHpWsx4tb8haYeviqBz6rkCy12mUSDQX9RdoZf]{9}$/.test(id)) {
                type = "bv";
            }
            // 5. 无法判断

            if (type === "av") {
                return {
                    id: id.replace(/^av/i, ""),
                    prefix: {
                        href: "av",
                        iframe: "aid",
                    },
                };
            }
            if (type === "bv") {
                return {
                    id: id.replace(/^.*([FcwAPNKTMug3GV5Lj7EJnHpWsx4tb8haYeviqBz6rkCy12mUSDQX9RdoZf]{9})$/i, "1$1"),
                    prefix: {
                        href: "BV",
                        iframe: "bvid",
                    },
                };
            }
            return false;
        };
        try {
            const validateAttrLength = (length, defaultValue, $ele, attrName, paramName) => {
                const result = iframePlayer.validateLength(length, defaultValue);
                if (!result.valid) {
                    $ele.removeAttr(attrName);
                    if (typeof length === "string" && length.length > 0) {
                        injectErrMsgBefore($ele, "attr", paramName);
                    }
                }
                return result.value;
            };
            const fixedNumber = (number) => `${+number < 10 ? "0" : ""}${number}`;
            const secondsParser = (seconds) => `${Math.floor(+seconds / 60)}:${fixedNumber(+seconds % 60)}`;
            const submit = (ids) => {
                if (!ifNamespaceAllow) {
                    return;
                }
                if (--ids.pending > 0) {
                    return;
                }
                let changed = false;
                if (ids.failed.aid.size + ids.failed.bvid.size > 0 && !mw.config.get("wgCategories").includes("带有失效视频的条目")) {
                    changed = true;
                }
                if (ids.forbidden.aid.size + ids.forbidden.bvid.size > 0 && !mw.config.get("wgCategories").includes("带有受限视频的条目")) {
                    changed = true;
                }
                if (ids.failed.aid.size + ids.failed.bvid.size === 0 && mw.config.get("wgCategories").includes("带有失效视频的条目")) {
                    changed = true;
                }
                if (ids.forbidden.aid.size + ids.forbidden.bvid.size === 0 && mw.config.get("wgCategories").includes("带有受限视频的条目")) {
                    changed = true;
                }
                if (changed) {
                    const url = new URL("https://moegirlpedia.annangela.cn/bilibiliCollector/videoCheck");
                    url.searchParams.set("pageid", mw.config.get("wgArticleId"));
                    $.get(`${url}`);
                }
            };
            const getIframeHref = (prefix, id, page, startTime, cid) => {
                const url = new URL("https://player.bilibili.com/player.html");
                url.searchParams.set(prefix.iframe, prefix.iframe === "bvid" ? prefix.href + id : id);
                url.searchParams.set("p", page);
                url.searchParams.set("autoplay", "0");
                if (cid !== undefined) {
                    url.searchParams.set("cid", cid);
                }
                if (startTime !== undefined) {
                    url.searchParams.set("t", startTime);
                }
                return url.href;
            };
            const run = () => {
                const ids = {
                    failed: {
                        aid: new Set(),
                        bvid: new Set(),
                    },
                    forbidden: {
                        aid: new Set(),
                        bvid: new Set(),
                    },
                    pending: 0,
                };
                const targets = $(".bilibili-video-container:not(.exec)");
                ids.pending = targets.length;
                targets.addClass("exec").each((_, ele) => {
                    const { dataset } = ele;
                    const _id = dataset.id;
                    const selfbox = $(ele);
                    const validation = idCorrector(_id);
                    if (!validation) {
                        ele.outerHTML = genErr("id");
                        submit(ids);
                        return;
                    }
                    const { id, prefix } = validation;
                    let page = parseInt(+(dataset.page || 1));
                    if (isNaN(page) || page < 1) {
                        page = 1;
                        if (typeof dataset.page === "string" && dataset.page !== "") {
                            injectErrMsgBefore(selfbox, "attr", "page");
                        }
                    }
                    const { pagename, title } = dataset;
                    const height = validateAttrLength(dataset.height, "441px", selfbox, "data-height", "height");
                    const width = validateAttrLength(dataset.width, "665px", selfbox, "data-width", "width");
                    const maxHeight = validateAttrLength(dataset.maxHeight, "100vh", selfbox, "data-max-height", "maxHeight");
                    const maxWidth = validateAttrLength(dataset.maxWidth, "100%", selfbox, "data-max-width", "maxWidth");
                    const subtitle = dataset.subtitle === "true";
                    const t = parseInt(dataset.t);
                    const tIsInvalid = isNaN(t) || t <= 0;
                    const iframeContainer = selfbox.find(".bilibili-iframe-container");
                    const titleText = $("<a/>").attr("rel", "nofollow noreferrer noopener").addClass("external text").attr({
                        href: `https://www.bilibili.com/video/${prefix.href}${id}?p=${page}${tIsInvalid ? "" : `&t=${t}`}`,
                        target: "_blank",
                    }).prependTo(selfbox.find(".bilibili-title"));
                    if (!tIsInvalid) {
                        selfbox.removeAttr("data-auto-expand");
                    } else if (typeof dataset.t === "string" && dataset.t !== "") {
                        injectErrMsgBefore(selfbox, "attr", "t");
                    }
                    const time = secondsParser(t);
                    const startTimeText = tIsInvalid ? "" : wgULS(`[视频从${time}开始播放]`, `[影片從${time}開始播放]`);
                    const loadingInfoText = wgULS("【视频信息加载中……】", "【影片資訊載入中……】");
                    titleText.text(`${(title || prefix.href + id) + ([0, 1].includes(page) ? "" : ` (P${page})`) + startTimeText}${loadingInfoText}`);

                    const player = iframePlayer.mount(ele, {
                        mount: iframeContainer,
                        src: getIframeHref(prefix, id, page, tIsInvalid ? undefined : t),
                        width,
                        height,
                        maxWidth,
                        maxHeight,
                        autoExpand: tIsInvalid && dataset.autoExpand === "true",
                        toggle: selfbox.find(".bilibili-toggle"),
                        sizeContainer: true,
                        iframeClass: "bilibili-iframe",
                        overlayClass: "bilibili-loading-overlay",
                        iframeAttrs: {
                            allow: "fullscreen",
                            frameborder: 0,
                            scrolling: "no",
                        },
                        widescreen: {
                            button: selfbox.find(".bilibili-widescreen"),
                            titleBar: selfbox.find(".bilibili-title"),
                        },
                    });

                    player.preload.add(async () => {
                        try {
                            const result = await new Promise((resolve) => {
                                const jqXHR = $.ajax({
                                    url: `https://api.bilibili.com/x/web-interface/view?${prefix.iframe}=${id}&jsonp=jsonp`,
                                    type: "GET",
                                    dataType: "jsonp",
                                    timeout: 10000,
                                    success: (data) => resolve(data),
                                    error: () => resolve(null),
                                });
                                // 兼容只返回 Promise 而不调用回调函数的测试环境。
                                if (jqXHR && typeof jqXHR.then === "function") {
                                    (async () => {
                                        try {
                                            resolve(await jqXHR);
                                        } catch {
                                            resolve(null);
                                        }
                                    })();
                                }
                            });
                            if (!result || typeof result !== "object") {
                                titleText.text((title || prefix.href + id) + ([0, 1].includes(page) ? "" : ` (P${page})`) + startTimeText);
                                player.src = getIframeHref(prefix, id, page, tIsInvalid ? undefined : t);
                                return;
                            }
                            const { code, message, data } = result;
                            if (code !== 0) {
                                titleText.text((title || prefix.href + id) + ([0, 1].includes(page) ? "" : ` (P${page})`) + startTimeText);
                                player.src = getIframeHref(prefix, id, page, tIsInvalid ? undefined : t);
                                console.info("Widget:BilibiliVideo", `${prefix.href}${id}`, code, message);
                                const errorType = getErrorType(code);
                                if (errorType) {
                                    ids[errorType][prefix.iframe].add(id);
                                }
                                return;
                            }
                            const list = data.pages;
                            let _page = 1;
                            const name = title || (data.title || prefix.href + id);
                            if (pagename) {
                                for (let index = 0, { length } = list; index < length; index++) {
                                    if (list[index].part !== pagename) {
                                        continue;
                                    }
                                    _page = list[index].page;
                                    break;
                                }
                            } else {
                                _page = page;
                            }
                            const index = _page - 1;
                            const href = titleText.attr("href");
                            if (list[index] !== undefined && list[index].cid !== undefined) {
                                player.src = getIframeHref(prefix, id, _page, tIsInvalid ? undefined : t, list[index].cid);
                                titleText.attr("href", href.replace(new RegExp(`\\?p=${page}`, "g"), `?p=${_page}`));
                                titleText.text(`${name} [${_page}/${list.length}]${startTimeText}`);
                                if (subtitle) {
                                    titleText.append(document.createElement("br"), document.createTextNode(`（${_page}、${list[index].part}）`));
                                }
                            } else {
                                titleText.text(name + startTimeText);
                                player.src = getIframeHref(prefix, id, _page, tIsInvalid ? undefined : t);
                            }
                        } finally {
                            submit(ids);
                        }
                    });
                });
            };
            $(run);
            mw.hook("wikipage.content").add(run);
            $(window).on("load", run);
        } catch (e) {
            const msg = genErr("error", `${navigator.userAgent} : ${e} ${e.stack.split("\n")[1].trim()}`);
            $(".bilibili-video-container").each((_, ele) => {
                ele.outerHTML = msg;
            });
        }
    },
]);
