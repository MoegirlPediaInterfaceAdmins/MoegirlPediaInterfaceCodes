"use strict";
window.RLQ ||= [];
window.RLQ.push([["ext.gadget.site-lib", "ext.gadget.skin-variable-bridge", "jquery", "ext.gadget.libOOUIDialog"], () => {
    if (!mw.config.get("talkTocLoaded", false)) {
        mw.config.set("talkTocLoaded", true);
        if (!$("#talkTocBox")[0]) {
            if (localStorage.getItem("widgetTalkToc") === "disable") {
                $("body").addClass("widgetTalkTocDisable");
                $(".toctitle").after("<" + "div style=\"text-align: center;\">[<" + `a class="enableWidgetTalkToc">${wgUVS("启用讨论页面整理工具", "啟用討論頁面整理工具")}<` + "/a>]<" + "/div>");
                $(".enableWidgetTalkToc").on("click", function () {
                    localStorage.setItem("widgetTalkToc", "enable");
                    $(this).text(wgUVS("启用成功！刷新页面中……", "啟用成功！重新整理頁面中……"));
                    setTimeout(location.reload.bind(location), 150);
                });
                return;
            }

            $("body").addClass("widgetTalkTocEnable");
            const toclist = ["tocBox", "talkTocBox", "toc"],

                $toc = $("#toc");

            /* 预处理 */
            // 备份目录
            $toc.after($toc.clone().hide().attr("id", "tocClone"));
            // 整理讨论串
            $("#mw-content-text > .mw-parser-output > h2").each(function () {
                const head = $(this);
                const container = $("<" + "div/>");
                container.addClass("discussionContainer");
                head.addClass("discussionHead");
                head.before(container);
                head.nextUntil("h2").not("h2").appendTo(container);
                head.prependTo(container);
                if (container.find(".saveNotice")[0] && head.nextUntil(".saveNotice").length === 0) {
                    const headline = head.find(".mw-headline")[0];
                    if (headline) {
                        $toc.find("a[href]").filter((_, link) => link.getAttribute("href") === `#${headline.id}`).parent().addClass("savedDiscussion hiddenDiscussion");
                    }
                    container.addClass("savedDiscussion");
                } else if (window.CSS && CSS.supports && CSS.supports("position", "sticky")) {
                    head.css({
                        position: "sticky",
                        top: 0,
                        "background-color": "var(--moe-background-color-card, Canvas)",
                        "z-index": 999999,
                    });
                    container.css("position", "relative");
                }
            });

            // Temporary padding fix for Microsoft Edge
            // TODO: Report this issue to Edge team
            if (/Edge/.test(navigator.userAgent)) {
                $(".discussionContainer").css("padding-top", "10px");
            }

            // 整理标题列表
            $toc.append("<" + "ol style='margin-left: 1.7em;'><" + "/ol>").after("<" + 'div id="tocBox"><' + "/div>");
            $toc.children("ul").children().appendTo($toc.find("ol"));
            $toc.find(".toclevel-1 > a > .tocnumber").remove();
            $toc.appendTo("#tocBox");

            /* 定义变量 */
            const $tocBox = $("#tocBox");
            const $level2 = $toc.find(".toclevel-2").hide();
            const $svdDcs = $toc.find(".savedDiscussion");
            const $title = $toc.find(".toctitle").css("margin-right", "1em").append("<" + 'span id="toctoggle"><' + "/span>");
            const $toggle = $title.append("<" + 'div id="toggle"><' + "/div>").find("#toggle");
            const $tocText = $title.after("<" + 'div id="tocText"><' + "/div>").parents("#toc").find("#tocText");
            const appendToggleButton = ($Obj, $set, shTx, hiTx, fun) => {
                if (!$Obj[0]) {
                    return false;
                }
                $set.append($("<" + "a/>", {
                    text: () => {
                        if ($Obj.is(":visible")) {
                            return hiTx;
                        }
                        return shTx;
                    },
                    "class": "toggleButton",
                    href: "javascript:void(0);",
                    bind: {
                        click: function () {
                            if ($Obj.is(":visible")) {
                                $Obj.hide();
                                $(this).text(shTx);
                            } else {
                                $Obj.show();
                                $(this).text(hiTx);
                            }
                        },
                    },
                }));
                if (typeof fun === "function") {
                    fun();
                }
            };

            /* 业务处理 */
            // 添加存档讨论串标题 toggle 按钮
            if ($svdDcs[0]) {
                $toggle.append($("<" + "a/>", {
                    text: wgUVS("显示已被存档标题", "顯示已被存檔標題"),
                    "class": "toggleButton",
                    href: "javascript:void(0);",
                    on: {
                        click: function () {
                            if ($svdDcs.hasClass("hiddenDiscussion")) {
                                $svdDcs.removeClass("hiddenDiscussion");
                                $(this).text(wgUVS("隐藏已被存档标题", "隱藏已被存檔標題"));
                            } else {
                                $svdDcs.addClass("hiddenDiscussion");
                                $(this).text(wgUVS("显示已被存档标题", "顯示已被存檔標題"));
                            }
                        },
                    },
                }));
                $tocText.append("<" + `div class='tocText'>（${wgUVS("有下划线标题是已被存档标题", "有下劃線標題是已被存檔標題")}）<` + "/div>");
            }
            // 添加二三四五级标题 toggle 按钮和标题数量
            appendToggleButton($level2, $toggle, wgUVS("显示段落", "顯示段落"), wgUVS("隐藏段落", "隱藏段落"), () => {
                $tocText.append("<" + `div class='tocText'>（${wgUVS("中括号内数字是该大段下小段数量", "中括號內數字是該大段下小段數量")}）<` + "/div>");
                $toc.find(".toclevel-1").each(function () {
                    const subtitleLength = $(this).find(".toctext").length - 1;
                    if (subtitleLength) {
                        $(this).children("a").after(`[${subtitleLength}]`);
                    }
                });
            });
            // 添加整体 toggle 按钮
            appendToggleButton($toc.find("ol"), $title.find("#toctoggle"), wgUVS("显示", "顯示"), wgUVS("隐藏", "隱藏"));
            $("#toc").addClass("noOrigin");

            const containers = $(".discussionContainer");
            containers.first().before("<" + 'div id="talkTocBox"><' + "table><" + "/table><" + "/div>");
            const self = $("#talkTocBox table"),
                a = $("<" + "a/>").text(wgUVS("显示已存档讨论串标题", "顯示已存檔討論串標題"));
            self.append("<" + "caption/>").find("caption").append(document.createTextNode(`${mw.config.get("wgTitle")}${wgUVS("现有讨论串", "現有討論串")}`)).append(" [").append(a).append("]<" + "br>").append(wgUVS("（有下划线标题是已被存档讨论串标题）", "（有下劃線標題是已被存檔討論串標題）"))
                .end().append("<" + "tbody/>");

            containers.not(".savedDiscussion").each(function (i) {
                if (i % 4 === 0) {
                    self.find("tbody:last").append("<" + "tr/>");
                }
                const headline = $(this).find(".mw-headline:first");
                const content = headline.clone();
                content.find("a").replaceWith(function () {
                    return document.createTextNode(this.textContent);
                });
                const link = $("<a>").attr("href", `#${headline.attr("id")}`).append(content.contents());
                self.find("tr:last").append($("<td>").append(link));
            });

            self.append("<" + 'tbody class="hr"><' + "tr><" + 'td colspan="4"> <' + "/td><" + "/tr><" + "/tbody>").append("<" + "tbody/>").find("tbody").not(":first").hide();
            containers.filter(".savedDiscussion").each(function (i) {
                if (i % 4 === 0) {
                    self.find("tbody:last").append("<" + "tr/>");
                }
                const headline = $(this).find(".mw-headline:first");
                const content = headline.clone();
                content.children(".mw-headline-number").remove();
                const link = $("<a>").addClass("savedTitle")
                    .attr("href", `#${headline.attr("id")}`)
                    .text(`${containers.index(this) + 1} ${content.text()}`);
                self.find("tr:last").append($("<td>").append(link));
            });
            a.on("click", function () {
                self.find("tbody").not(":first").fadeToggle();
                $(this).text($(this).text() === wgUVS("显示已存档讨论串标题", "顯示已存檔討論串標題") ? wgUVS("隐藏已存档讨论串标题", "隱藏已存檔討論串標題") : wgUVS("显示已存档讨论串标题", "顯示已存檔討論串標題"));
            });
            self.find("tbody").not(".hr").each(function () {
                const that = $(this).find("tr:last");
                that.append(("<" + "td>&#32;<" + "/td>").repeat(4 - that.find("td").length));
            });
            $("#talkTocBox caption").append("<" + "br>[").append($("<" + "a/>").addClass("cbutton")).append("]");
            $("#tocText").append("<" + "br>[").append($("<" + "a/>").addClass("cbutton")).append("]");
            $(".cbutton").on("click", () => {
                if (!localStorage.wgTocStyle || localStorage.wgTocStyle !== "list") {
                    $("#talkTocBox").hide();
                    $("#tocBox").show();
                    localStorage.setItem("wgTocStyle", "list");
                    $(".cbutton").text(wgUVS("点击切换至表格格式", "點選切換至表格格式", null, null, "點擊切換至表格格式"));
                    $(toclist.filter((l) => l !== "tocBox").map((l) => `a[href="#${l}"]`).join(", ")).attr("href", "#tocBox");
                } else {
                    $("#talkTocBox").show();
                    $("#tocBox").hide();
                    localStorage.setItem("wgTocStyle", "table");
                    $(".cbutton").text(wgUVS("点击切换至列表格式", "點選切換至列表格式", null, null, "點擊切換至列表格式"));
                    $(toclist.filter((l) => l !== "talkTocBox").map((l) => `a[href="#${l}"]`).join(", ")).attr("href", "#talkTocBox");
                }
            });
            if (!localStorage.wgTocStyle || localStorage.wgTocStyle !== "list") {
                $("#talkTocBox").show();
                $(".cbutton").text(wgUVS("点击切换至列表格式", "點選切換至列表格式", null, null, "點擊切換至列表格式"));
                $(toclist.filter((l) => l !== "talkTocBox").map((l) => `a[href="#${l}"]`).join(", ")).attr("href", "#talkTocBox");
            } else {
                $("#tocBox").show();
                $(".cbutton").text(wgUVS("点击切换至表格格式", "點選切換至表格格式", null, null, "點擊切換至表格格式"));
                $(toclist.filter((l) => l !== "tocBox").map((l) => `a[href="#${l}"]`).join(", ")).attr("href", "#tocBox");
            }
            $(".cbutton").parent().append(" [<" + `a class="disableWidgetTalkToc">${wgUVS("禁用讨论页面整理工具", "禁用討論頁面整理工具")}<` + "/a>]");
            $(".disableWidgetTalkToc").on("click", function () {
                localStorage.setItem("widgetTalkToc", "disable");
                $(this).text(wgUVS("禁用成功！刷新页面中……", "禁用成功！重新整理頁面中……"));
                setTimeout(location.reload.bind(location), 150);
            });
            $tocBox.css({
                position: "relative",
                "z-index": 10,
            });
            $(window).on("hashchange", () => {
                try {
                    const hash = location.hash.substring(1);
                    const target = $(document.getElementById(decodeURIComponent(hash)));
                    if (target[0]) {
                        let scrollTop = target.offset().top;
                        if (target.closest(".discussionHead").length === 0) {
                            const parent = target.closest("h1, h2, h3, h4, h5, h6");
                            if (parent.length > 0) {
                                scrollTop -= parent.outerHeight(true) - parent.height();
                                const h = parent.prevAll("h1, h2, h3, h4, h5, h6").filter(function () {
                                    return $(this).css("position") === "sticky";
                                });
                                if (h.length > 0) {
                                    scrollTop -= h.outerHeight();
                                }
                            }
                        } else { scrollTop = target.closest(".discussionContainer").offset().top; }
                        setTimeout(() => {
                            $("html,body").animate({
                                scrollTop: scrollTop,
                            }, 0);
                        }, 1);
                        return false;
                    }
                } catch {
                    return;
                }
            }).trigger("hashchange");
            const g = ["sysop", "patroller"];
            if (mw.config.get("wgUserGroups").filter((n) => g.includes(n)).length === 0 && mw.config.get("wgPageName").startsWith("萌娘百科_talk:讨论版/")) {
                $("#right-navigation, #moe-page-tools-container").addClass("no-need-to-edit-whole-page").find("#p-views > ul").append(`<li id="ca-no-need-to-edit-whole-page-notice" class="collapsible"><span><a href="javascript:void(0);">${wgULS("请勿编辑全文", "請勿編輯全文")}</a></span></li>`).find("#ca-no-need-to-edit-whole-page-notice a").on("click", () => {
                    oouiDialog.alert(wgULS("讨论版属于公共讨论页，一般来说无须编辑全文，故我们隐藏了入口。<hr>您可以点击下方标题旁的<b>【编辑】链接</b>来编辑对应段落，也可以点击右上方<b>【添加话题】链接</b>来新增话题。", "討論版屬於公共討論頁，一般來說無須編輯全文，故我們隱藏了入口。<hr>您可以點選下方標題旁的<b>【編輯】連結</b>來編輯對應段落，也可以點選右上方<b>【新增話題】連結</b>來新增話題。", null, null, "討論版屬於公共討論頁，一般來説無須編輯全文，故我們隱藏了入口。<hr>您可以點擊下方標題旁的<b>【編輯】連結</b>來編輯對應段落，也可以點擊右上方<b>【新增話題】連結</b>來新增話題。"), {
                        title: "萌娘百科提醒您",
                        size: "medium",
                    });
                });
            }
        }
    }
}]);
