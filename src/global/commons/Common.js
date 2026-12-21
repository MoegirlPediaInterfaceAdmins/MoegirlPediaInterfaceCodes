/* 这里的任何JavaScript将为所有用户在每次页面载入时加载。 */
"use strict";
(async () => {
    const allowedInNamespace = [-1, -2, 6, 14, 8, 10, 12, 828].includes(mw.config.get("wgNamespaceNumber"));
    const allowedGroups = ["sysop", "patroller", "staff"];
    const allowedInGroup = mw.config.get("wgUserGroups").filter((group) => allowedGroups.includes(group)).length > 0;

    const $window = $(window);
    // 修复代码编辑器$.ucFirst引用错误
    jQuery.extend({
        ucFirst: (s) => `${`${s}`.charAt(0).toUpperCase()}${`${s}`.substring(1)}`,
    });
    /* 函数定义体 */
    // 禁止编辑相关
    const editSet = async () => {
        await mw.loader.using(["mediawiki.util"]);
        if (/\.(?:js|css)$/.test(mw.util.getParamValue("title") || location.pathname)) {
            return;
        }
        if ([2, 3].includes(mw.config.get("wgNamespaceNumber")) && mw.config.get("wgAction") === "edit" && mw.config.get("wgArticleId") === 0) {
            location.host = location.host.replace("commons.moegirl", "zh.moegirl");
            return;
        }
        if (mw.config.get("wgArticleId") === 0 && !allowedInNamespace && !allowedInGroup) {
            $('a[href*="veaction=edit"]').remove();
            if ($('[class*="ve-init"]').length > 0) {
                $window.off();
                location.replace(`/${mw.config.get("wgPageName")}`);
            }
            $('#wikiEditor-ui-toolbar, #wpSummaryLabel, #wpSummaryWidget, [name="wpSummary"], .editCheckboxes, #wpMinoreditWidget, [name="wpMinoredit"], #wpWatchthisWidget, [name="wpWatchthis"], #editpage-copywarn, #wpSaveWidget, [name="wpSave"], #wpPreviewWidget, [name="wpPreview"], #wpDiffWidget, [name="wpDiff"], [name="wpEditToken"]').remove();
            $(".editOptions").prepend(`<p>${wgULS("本站仅供上传图片用，请勿在本站创建页面，如有需要请到", "本站僅供上傳圖片用，請勿在本站建立頁面，如有需要請到")}<a target="_blank" rel="nofollow noreferrer noopener" class="external text" href="${mw.config.get("wgServer").replace("commons.moegirl", "zh.moegirl")}${mw.config.get("wgScriptPath")}">主站</a>。</p>`);
            $('#editform, [name="editform"]').each((_, ele) => {
                $(ele).removeAttr("action");
                ele.addEventListener("submit", (e) => {
                    e.preventDefault();
                }, {
                    capture: true,
                });
            });
        }
    };
    // 页顶返回主站
    const topGoback = () => {
        let referrer;
        try {
            referrer = new URL(document.referrer);
        } catch {
            return;
        }
        if (referrer.href.startsWith(`${`${mw.config.get("wgServer").replace("commons.moegirl", "zh.moegirl")}${mw.config.get("wgScriptPath")}`}/`)) {
            $("#back").removeAttr("style").on("click", () => {
                if (history.length > 1) {
                    history.go(-1);
                } else {
                    location.href = document.referrer;
                }
            });
        }
    };
    // 文件信息
    const fileInfo = () => {
        if ($(".fileInfo")[0]) {
            $(".mw-ui-button-group.mw-mmv-filepage-buttons:first").prepend($("<a/>", {
                "class": "mw-mmv-view-expanded mw-ui-button mw-ui-icon",
                text: wgULS("在萌娘百科上查看文件说明页", "在萌娘百科上檢視檔案說明頁"),
            }).on("click", () => {
                window.open(mw.config.get("wgServer").replace("commons.moegirl", "zh.moegirl") + mw.config.get("wgScriptPath") + location.pathname + location.search, "_blank");
            }));
        }
    };
    // 主站用户页链接
    const zhUserPage = () => {
        const scriptPath = mw.config.get("wgScriptPath");
        const zhBase = `${mw.config.get("wgServer").replace("commons.moegirl", "zh.moegirl")}${scriptPath}`;
        mw.hook("wikipage.content").add(($content) => {
            $content.find("a").each((_, ele) => {
                if (ele.dataset.zhUserPage) {
                    return;
                }
                try {
                    const link = new URL(ele.href, location.origin);
                    if (link.origin !== location.origin) {
                        return;
                    }
                    if (/\.php$/i.test(link.pathname) && (!/\/index\.php$/i.test(link.pathname) || !link.searchParams.get("title"))) {
                        return;
                    }
                    if ((link.searchParams.get("action") || link.searchParams.get("veaction")) && link.searchParams.get("redlink") !== "1" || link.searchParams.get("diff") || link.searchParams.get("oldid")) {
                        return;
                    }
                    const title = link.searchParams.get("title") || decodeURI(link.pathname.slice(scriptPath.length + 1));
                    if (/^user:[^/]+$/i.test(title)) {
                        ele.dataset.zhUserPage = "1";
                        $(ele).after($("<sub>").append(
                            "[",
                            $("<a>", {
                                target: "_blank",
                                title: wgULS(`主站上的用户 ${title.replace(/^user:/i, "")}`, `主站上的使用者 ${title.replace(/^user:/i, "")}`),
                                href: `${zhBase}/${encodeURI(title)}${link.hash}`,
                                text: "主",
                            }),
                            "]",
                        ));
                    } else if (/^user[ _]talk:[^/]+$/i.test(title)) {
                        ele.dataset.zhUserPage = "1";
                        ele.href = `${zhBase}/${encodeURI(title)}${link.hash}`;
                        ele.classList.remove("new");
                        ele.title = wgULS(`主站上的用户讨论 ${title.replace(/^user[ _]talk:/i, "")}`, `主站上的使用者討論 ${title.replace(/^user[ _]talk:/i, "")}`);
                    }
                } catch (_e) {
                    return;
                }
            });
        });
    };
    // 授权协议检测
    const license = () => {
        if (mw.config.get("wgCanonicalSpecialPageName") === "Upload") {
            const wpLicense = $("#wpLicense");
            wpLicense.val("Copyright").trigger("change");
            $("#mw-upload-form").on("submit", () => {
                if (wpLicense.val() === "Authorized") {
                    localStorage.setItem(`AnnTools-license-authorized-${encodeURIComponent(`File:${$("#wpDestFile").val().replace(/ /g, "_")}`)}`, "true");
                }
            });
        } else if (mw.config.get("wgAction") === "edit" && mw.util.getParamValue("authorized") === "1") {
            const wpTextbox1 = $("#wpTextbox1");
            wpTextbox1.val(wpTextbox1.val().replace("{{Authorized}}", "{{Authorized\n|作者名=<!--适用于作者授权百科长期使用其作品的情形，此时直接填入作者名即可-->\n|授权证明=<!--适用于作者仅授权单张图片的情形，可以在此填写授权证明的文件链接、或是相关请求授权的讨论链接等-->\n}}"));
            setTimeout(() => {
                alert(wgULS("请在编辑框内填入相关授权信息！", "請在編輯框內填入相關授權資訊！"));
            }, 0);
        } else {
            const wgPageName = encodeURIComponent((mw.config.get("wgPageName") || "").replace(/ /g, "_"));
            if (localStorage.getItem(`AnnTools-license-authorized-${wgPageName}`) === "true") {
                localStorage.removeItem(`AnnTools-license-authorized-${wgPageName}`);
                location.replace(`${mw.config.get("wgServer") + mw.config.get("wgScriptPath")}/index.php?title=${wgPageName}&action=edit&authorized=1`);
            }
        }
    };
    // 文件页面
    const filePage = async () => {
        if (mw.config.get("wgNamespaceNumber") === 6 && (mw.config.get("wgArticleId") || -1) > 0 && mw.config.get("wgAction") === "view" && (mw.config.get("wgRevisionId") || -1) === (mw.config.get("wgCurRevisionId") || -2) && !document.querySelector(".license-info")) {
            if (document.querySelector(".common-box") && mw.config.get("wgUserId", -1) > 0) {
                await mw.loader.using("mediawiki.api");
                return new mw.Api().post({
                    action: "purge",
                    pageids: mw.config.get("wgArticleId", -1),
                });
            }
            const editbutton = document.querySelector("#ca-edit a");
            const loginbutton = document.querySelector("#pt-login a");
            $("#mw-imagepage-content, #mw-imagepage-content .mw-parser-output").last().append(`<table class="common-box license-info" style="margin: 0.5em 10%; width:80%; background: var(--moe-background-color-card, var(--background-color-base, #fbfbfb)); color: var(--moe-text-color, var(--color-base, #202122)); border-left: 10px solid var(--moe-border-color-error, var(--border-color-error, salmon));"><tbody><tr><td style="padding: 2px 0 2px 0.5em"><img alt="Red copyright.svg" src="https://storage.moegirl.org.cn/moegirl/commons/1/1d/Red_copyright.svg" width="50" height="50"></td><td style="padding: 0.25em 0.5em"><div><span style="font-weight: bold;">${wgULS("由于上传者未填写授权协议", "由於上傳者未填寫授權協議")}</span>${wgULS("，本作品默认仅以介绍为目的在此百科中以非盈利性方式合理使用。", "，本作品預設僅以介紹為目的在此百科中以非營利性方式合理使用。")}</div>${loginbutton || editbutton ? `<div>${wgULS("您知道该文件的作者是如何授权的吗？如果您知道的话欢迎", "您知道該檔案的作者是如何授權的嗎？如果您知道的話歡迎")}<span style="font-weight: bold;">${editbutton ? `<a href="${editbutton.href}">${wgULS("编辑该页面", "編輯該頁面")}</a>` : `<a href="${mw.config.get("wgServer")}${mw.config.get("wgScriptPath")}/index.php?title=Special:%E7%94%A8%E6%88%B7%E7%99%BB%E5%BD%95&returntoquery=action%3Dedit&returnto=${encodeURIComponent(mw.config.get("wgPageName"))}">${wgULS("登录后编辑该页面", "登入後編輯該頁面")}</a>`}</span>${wgULS("填写授权协议~~", "填寫授權協議~~")}</div>` : ""}</td></tr></tbody></table>`);
        }
    };
    // Summary预加载
    const mwSaveDialogSummary = () => {
        let isInitSummary = false;
        mw.hook("ve.saveDialog.stateChanged").add(() => {
            if (!isInitSummary) {
                $("div.ve-ui-mwSaveDialog-summaryLabel span.mw-summary-preset-item > a")
                    .removeAttr("target")
                    .on("click", function (e) {
                        e.preventDefault();
                        const summaryBox = $("div.ve-ui-mwSaveDialog-summary > textarea");
                        summaryBox.val(`${summaryBox.val()} ${$(this).text()}`.trim());
                        summaryBox.on("focus");
                    });
                isInitSummary = true;
            }
        });
        mw.hook("ve.activationComplete").add(() => {
            isInitSummary = false;
        });
    };
    /* 函数执行体 */
    await $.ready;
    await mw.loader.using("ext.gadget.site-lib");
    // 禁止编辑相关
    editSet();
    // 页顶返回主站
    topGoback();
    // 文件信息
    fileInfo();
    // 文件页面
    filePage();
    // 主站用户页链接
    zhUserPage();
    // 授权协议检测
    license();
    // 禁止移动被挂删的页面
    if (!allowedInGroup && $(".will2Be2Deleted")[0]) {
        $("#ca-move").remove();
    }
    // Summary预加载
    if (["edit", "submit"].includes(mw.config.get("wgAction"))) {
        // 2017版wikitext编辑器
        mwSaveDialogSummary();
        // 2010版wikitext编辑器
        $('[for="wpSummary"] .mw-summary-preset-item a').on("click", function () {
            const summaryBox = $('[name="wpSummary"]');
            summaryBox.val(`${summaryBox.val()} ${$(this).text()}`.trim());
            summaryBox.on("focus");
            return false;
        });
    } else if (mw.config.get("wgAction") === "view") {
        // 可视化编辑器
        mw.hook("ve.activationComplete").add(() => {
            mwSaveDialogSummary();
        });
    }
    $window.on("load", () => {
        editSet();
    });
})();
