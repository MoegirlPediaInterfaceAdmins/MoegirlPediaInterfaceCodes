/* 这里的任何JavaScript将在全站加载
 * 请尊重萌娘百科著作权，以下代码复制需要注明原自萌娘百科，并且附上URL地址 http://zh.moegirl.org.cn/MediaWiki:Gadget-site-js.js
 * 著作权协定：知识共享 署名-非商业性使用-相同方式共享 4.0
 */
"use strict";
(async () => {
    /* 检查是否为维护组成员 */
    const wgUserGroups = mw.config.get("wgUserGroups");
    const isMGPMGUser = wgUserGroups.includes("patroller") || wgUserGroups.includes("sysop");

    const wgNamespaceNumber = mw.config.get("wgNamespaceNumber");
    const wgAction = mw.config.get("wgAction");

    const body = document.body;
    const html = document.documentElement;
    const $body = $(body);
    const $window = $(window);
    const sleep = (ms = 1000) => new Promise((res) => setTimeout(res, ms));
    const getComputedStyle = window.getComputedStyle;
    const instanceRAF = new libRequestAnimationFrame.LibRequestAnimationFrame();

    /* 共享站相关 */
    if (["Listfiles", "ListDuplicatedFiles", "Unusedimages", "Uncategorizedimages", "MediaStatistics", "TimedMediaHandler"].includes(mw.config.get("wgCanonicalSpecialPageName"))) {
        const url = new URL(location.href);
        url.hostname = url.hostname.replace(/^[^.]+/g, "commons");
        url.pathname = mw.config.get("wgScript");
        url.searchParams.set("title", mw.config.get("wgPageName"));
        location.replace(url);
    }
    /* 浮动滚动条 */
    const forbiddenScroll = ["hidden", "clip"];
    const scrollbarCalc = () => {
        const innerWidth = window.innerWidth;
        let scrollbarWidth;
        if (!forbiddenScroll.includes(getComputedStyle(body).overflowY)) {
            scrollbarWidth = innerWidth - body.clientWidth;
        } else if (!forbiddenScroll.includes(getComputedStyle(html).overflowY)) {
            scrollbarWidth = innerWidth - html.clientWidth;
        } else {
            const backup = body.style.overflowY;
            body.style.overflowY = "scroll";
            scrollbarWidth = innerWidth - body.clientWidth;
            body.style.overflowY = backup;
        }
        $body[scrollbarWidth <= 0 ? "addClass" : "removeClass"]("overlay-scrollbars");
    };
    $window.on("resize", () => {
        instanceRAF.request(scrollbarCalc);
    }).trigger("resize");
    /* Tabs */
    const tabSides = {
        top: {
            className: "tabLabelTop",
            labelColorSide: "top",
            labelBorderSide: ["left", "right"],
            labelColorSideReverse: "bottom",
            dividerSizeType: "height",
        },
        bottom: {
            className: "tabLabelBottom",
            labelColorSide: "bottom",
            labelBorderSide: ["left", "right"],
            labelColorSideReverse: "top",
            dividerSizeType: "height",
        },
        left: {
            className: "tabLabelLeft",
            labelColorSide: "left",
            labelBorderSide: ["top", "bottom"],
            labelColorSideReverse: "right",
            dividerSizeType: "width",
        },
        right: {
            className: "tabLabelRight",
            labelColorSide: "right",
            labelBorderSide: ["top", "bottom"],
            labelColorSideReverse: "left",
            dividerSizeType: "width",
        },
    };
    const tabTruthy = ["1", "on", "true", "yes"];
    const tabIndexAttribute = "data-tabs-index";
    const getTabsData = (ele) => {
        const dataset = ele.dataset || {};
        return $.extend({
            labelPadding: "2px",
            labelBorderColor: "#aaa",
            labelColor: "green",
            labelBackgroundColor: $("#content").css("background-color") || "rgba(247,251,255,0.8)",
            textPadding: "20px 30px",
            textBorderColor: "#aaa",
            textBackgroundColor: "white",
            defaultTab: 1,
        }, dataset, {
            styleData: dataset,
        });
    };
    const normalizeTabsData = (data) => {
        const labelSide = Reflect.has(tabSides, data.labelSide) ? data.labelSide : "top";
        return {
            labelPadding: data.labelPadding,
            labelColor: data.labelColor,
            labelSide,
            side: tabSides[labelSide],
            labelColorSideReverse: tabTruthy.includes(data.labelColorSideReverse),
            dividerSize: parseInt(data.dividerSize),
            defaultTab: parseInt(data.defaultTab),
        };
    };
    const createTabContainers = ($tabs) => {
        const $tabLabel = $("<div>", {
            "class": "TabLabel",
        }).appendTo($tabs);
        const $tabDivider = $("<div>", {
            "class": "TabDivider",
        }).appendTo($tabs);
        const $tabContent = $("<div>", {
            "class": "TabContent",
        }).appendTo($tabs);
        return {
            $tabLabel,
            $tabDivider,
            $tabContent,
        };
    };
    const arrangeTabContainers = (labelSide, $tabLabel, $tabDivider, $tabContent) => {
        if (labelSide === "top") {
            $tabLabel.after($tabDivider);
            $tabDivider.after($tabContent);
        } else if (labelSide === "bottom") {
            $tabContent.after($tabDivider);
            $tabDivider.after($tabLabel);
        }
    };
    const getTabIndex = (ele) => ele.dataset.tabsIndex;
    const activateTab = ($labels, $contents, tabIndex) => {
        const normalizedTabIndex = `${tabIndex}`;
        const $label = $labels
            .filter((_, ele) => getTabIndex(ele) === normalizedTabIndex)
            .first();
        const $content = $contents
            .filter((_, ele) => getTabIndex(ele) === normalizedTabIndex)
            .first();

        if ($label.length === 0 || $content.length === 0) {
            return;
        }

        $labels.removeClass("selected");
        $label.addClass("selected");

        $contents.removeClass("selected");
        $content.addClass("selected");

        setTimeout(() => {
            $window.triggerHandler("scroll");
        }, 1);
    };
    const moveTabPanels = ($tabs, $tabLabel, $tabContent) => {
        $tabs.children(".Tab").each((index, ele) => {
            const $tab = $(ele);
            const $tabLabelText = $tab.children(".TabLabelText");
            // Keep the historical contract: tabs without a visible label are discarded even if they still have content.
            if ($tabLabelText.text().replace(/\s/g, "").length || $tabLabelText.children().length) {
                const tabIndex = `${index}`;
                $tabLabelText.attr(tabIndexAttribute, tabIndex).appendTo($tabLabel);
                $tab.children(".TabContentText").attr(tabIndexAttribute, tabIndex).appendTo($tabContent);
            }
            $tab.remove();
        });
    };
    const bindTabLabels = ($labels, $contents) => {
        $labels.each((_, ele) => {
            ele.addEventListener("click", (event) => {
                if (event.target === event.currentTarget) {
                    return;
                }
                // Tab labels own click semantics, so nested interactive elements only switch tabs.
                event.preventDefault();
                event.stopPropagation();
                event.stopImmediatePropagation();
                $(event.currentTarget).triggerHandler("click");
            }, {
                capture: true,
            });
        });
        $labels.on("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            activateTab($labels, $contents, getTabIndex(event.currentTarget));
        });
    };
    const populateTabStyleSheet = ($tabs, data) => {
        const styleData = data.styleData || data;
        const styleMap = {
            labelPadding: ["--tab-label-padding"],
            labelBorderColor: [
                "--tab-label-border-color",
                "--tab-label-border-top-color",
                "--tab-label-border-right-color",
                "--tab-label-border-bottom-color",
                "--tab-label-border-left-color",
            ],
            labelColor: ["--tab-label-color"],
            labelBackgroundColor: ["--tab-label-background-color"],
            textPadding: ["--tab-text-padding"],
            textBorderColor: [
                "--tab-text-border-color",
                "--tab-text-border-top-color",
                "--tab-text-border-right-color",
                "--tab-text-border-bottom-color",
                "--tab-text-border-left-color",
            ],
            textBackgroundColor: ["--tab-text-background-color"],
        };

        const style = {};

        Object.entries(styleMap).forEach(([name, variables]) => {
            if (styleData[name] && (name !== "labelColor" || styleData[name].trim())) {
                variables.forEach((variable) => {
                    style[variable] = styleData[name];
                });
            }
        });

        $tabs.css(style);
    };
    const getDefaultTabIndex = (defaultTab, labelCount) => isNaN(defaultTab) || defaultTab <= 0 || defaultTab > labelCount ? 0 : defaultTab - 1;
    const applyTabModifiers = ($tabs, data) => {
        if (data.autoWidth === "yes") {
            $tabs.addClass("AutoWidth");
        }
        if (data.float === "left") {
            $tabs.addClass("FloatLeft");
        }
        if (data.float === "right") {
            $tabs.addClass("FloatRight");
        }
    };
    const initTabsContainer = (tab) => {
        const $tab = $(tab);
        if ($tab.children(".TabLabel")[0]) {
            return;
        }
        const data = getTabsData(tab);
        const {
            labelSide,
            side,
            labelColorSideReverse,
            dividerSize,
            defaultTab,
        } = normalizeTabsData(data);
        const {
            $tabLabel,
            $tabDivider,
            $tabContent,
        } = createTabContainers($tab);
        arrangeTabContainers(labelSide, $tabLabel, $tabDivider, $tabContent);
        if (!isNaN(dividerSize) && dividerSize > 0) {
            $tabDivider[side.dividerSizeType](dividerSize);
        }
        $tab.addClass(side.className);
        if (labelColorSideReverse) {
            $tab.addClass("reverse");
        }
        moveTabPanels($tab, $tabLabel, $tabContent);
        const $labels = $tabLabel.children(".TabLabelText");
        const $contents = $tabContent.children(".TabContentText");
        populateTabStyleSheet($tab, data);
        bindTabLabels($labels, $contents);
        $labels.eq(getDefaultTabIndex(defaultTab, $labels.length)).trigger("click");
        applyTabModifiers($tab, data);
    };
    const initTabsInContent = ($content) => {
        $content.find(".Tabs").each((_, ele) => {
            initTabsContainer(ele);
        });
    };
    const tabs = () => {
        $body.addClass("tab");
        document.querySelectorAll(".mw-parser-output").forEach((content) => initTabsInContent($(content)));
        mw.hook("wikipage.content").add(initTabsInContent);
    };
    /* T:注解 */
    $("body").on("mouseenter mousemove mouseleave", ".annotation", (event) => {
        const $target = $(event.currentTarget);
        let popup = $target.data("popup");
        let hideTimer = $target.data("hideTimer");

        // 惰性创建popup
        if (!popup) {
            const $content = $target.children(".annotation-content");
            if ($content.length === 0) {
                return;
            }
            // 创建不可见的标记元素当锚点，后续移到鼠标所在的文字行，使anchor定位准确
            const $marker = $("<span>")
                .addClass("annotation-marker")
                .appendTo(document.body);

            // 逐个注解保存移动前的来源，供稍后载入的事件委托脚本读取。
            $content.each((_, root) => {
                const ancestors = [];
                for (let parent = root.parentElement; parent; parent = parent.parentElement) {
                    ancestors.push(parent);
                }
                $(root).data("annotationTooltipOrigin", {
                    ancestors,
                    noPopups: !!root.closest(".nopopups"),
                    inToc: !!root.closest("#toc"),
                });
            });
            mw.hook("moegirl.annotation.beforeMove").fire($content);
            popup = new OO.ui.PopupWidget({
                $content: $content,
                padded: true,
                autoFlip: false,
                $floatableContainer: $marker,
                align: "center",
            });
            popup.$element.addClass("annotation-popup");
            $(document.body).append(popup.$element);

            // 鼠标进入popup时取消关闭
            popup.$element.on("mouseenter", () => {
                clearTimeout($target.data("hideTimer"));
            });

            // 鼠标离开popup后延迟关闭，与annotation的mouseleave对称，给鼠标从popup移回annotation留出时间
            popup.$element.on("mouseleave", () => {
                const timer = setTimeout(() => {
                    if (!popup.$element.is(":hover") && !$target.is(":hover")) {
                        popup.toggle(false);
                    }
                }, 500);
                $target.data("hideTimer", timer);
            });

            $target.data({ popup, marker: $marker });
        }

        if (event.type === "mouseleave") {
            // 延迟关闭，给鼠标从annotation移动到popup留出时间
            clearTimeout(hideTimer);
            hideTimer = setTimeout(() => {
                if (!popup.$element.is(":hover")) {
                    popup.toggle(false);
                }
            }, 500);

            $target.data("hideTimer", hideTimer);
            return;
        }

        // 鼠标重新进入annotation时取消关闭
        clearTimeout(hideTimer);

        // 跨行 inline 元素：用 getClientRects() 找到鼠标所在的行片段
        const rects = $target[0].getClientRects();
        if (!rects.length) {
            popup.toggle(false);
            return;
        }

        let rect = rects[0];
        if (rects.length > 1) {
            for (const r of rects) {
                if (event.clientY >= r.top && event.clientY < r.bottom) {
                    rect = r;
                    break;
                }
            }
        }

        // 把定位基准移动到该行片段的水平中心
        $target.data("marker").css({
            left: rect.left + rect.width / 2 + window.scrollX,
            top: rect.top + window.scrollY,
            height: rect.height,
        });

        popup.toggle(true);
        popup.updateDimensions();
    });

    /* 修正嵌套使用删除线、黑幕、彩色幕和胡话模板 */
    const templateTags = [
        "s",
        "del",
    ];
    const templateClasses = [
        ".heimu",
        ".colormu",
        ".just-kidding-text",
    ];
    const templateStr = [...templateTags, ...templateClasses].join(", ");
    /**
     * @param {JQuery<HTMLDivElement>} $content
     */
    const templateFix = ($content) => {
        const target = $();
        $content.find(templateStr).each((_, ele) => {
            if (ele.isTemplateFixed === "true") {
                return;
            }
            ele.isTemplateFixed = true;
            const subElements = Array.from(ele.querySelectorAll(templateStr));
            if (subElements.length > 0) {
                target.push(ele);
                subElements.forEach((subElement) => {
                    subElement.isTemplateFixed = true;
                    templateClasses.forEach((cls) => {
                        if (!isMGPMGUser) {
                            subElement.classList.remove(cls.substring(1));
                        }
                    });
                });
                console.info("TemplateFix", ele, subElements);
            }
        });
        if (wgNamespaceNumber >= 0 && wgNamespaceNumber % 2 === 0 && target.length > 0) {
            if (+mw.user.options.get("gadget-enable-nest-highlight", 0) === 1 || isMGPMGUser && !wgUserGroups.includes("staff")) {
                target.css("border", "3px dashed red");
            }
            if (isMGPMGUser && !wgUserGroups.includes("staff") && +mw.user.options.get("gadget-disable-nest-alert", 0) !== 1) {
                oouiDialog.alert(`本页面含有嵌套使用（混用）以下标签或模板的内容（已用红色虚线边框标识），请检查源码并修改之：<ul><li>删除线：<code>${oouiDialog.sanitize("<s>")}</code>、<code>${oouiDialog.sanitize("<del>")}</code>；</li><li>黑幕：<code>{{黑幕}}</code>、<code>{{Block}}</code>、<code>{{Heimu}}</code>；</li><li>彩色幕：<code>{{彩色幕}}</code>；</li><li>胡话：<code>{{胡话}}</code>、<code>{{jk}}</code>，大小写不限。</li></ul>`, {
                    title: "萌娘百科提醒您",
                    size: "medium",
                });
            }
        }
    };
    /* 修正验证码 */
    const tcc = async () => {
        const tcBtn = document.getElementById("TencentCaptchaBtn");
        if (tcBtn && !tcBtn.disabled) {
            const originText = tcBtn.innerText;
            tcBtn.innerText = "正在加载验证码，请稍候……";
            const wpCaptchaWord = document.getElementById("wpCaptchaWord");
            const wpCaptchaId = document.getElementById("wpCaptchaId");
            while (typeof window.TencentCaptcha !== "function") {
                await sleep(100);
            }
            if (!tcBtn.disabled) {
                new window.TencentCaptcha(tcBtn);
                tcBtn.innerText = originText;
            }
            document.getElementById("wpSave").addEventListener("click", (e) => {
                if (!tcBtn.disabled && (!wpCaptchaWord.value || !wpCaptchaId.value)) {
                    oouiDialog.alert("请点击验证按钮，完成验证后再提交");
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    e.stopPropagation();
                }
            }, {
                capture: true,
            });
        }
    };
    // 列表侧边距
    const setListMarginLeft = (ele) => {
        const $ele = $(ele);
        if (/none.+none/i.test($ele.css("list-style")) || $ele.is(".gallery")) {
            if ($ele.parent().is("li") && $ele.parent().parent().is("ul, ol")) {
                $ele.css("margin-left", "1.2em");
            } else {
                $ele.css("margin-left", "0.2em");
            }
        } else if ($ele.is("ol")) {
            const li = $ele.children("li");
            const start = $ele.attr("start");
            let max = /^\d+$/.test(start) ? +start : 0;
            li.each((_, e) => {
                const value = $(e).attr("value");
                if (/^\d+$/.test(value)) {
                    max = Math.max(max, +value);
                } else {
                    max++;
                }
            });
            $ele.attr("data-last-margin-left-max-length", max).css("margin-left", `${`${max}`.length * 0.5 + 1.2}em`);
        } else {
            $ele.css("margin-left", "1.2em");
        }
        $ele.addClass("margin-left-set");
    };
    const legacyImageSelector = 'img[src*="//img.moegirl.org/"], img[src*="//commons.moegirl.org/"]';
    const listMarginSelector = ".mw-parser-output ul:not(.margin-left-set), .mw-parser-output ol:not(.margin-left-set), #mw-content-text > pre.prettyprint ul:not(.margin-left-set), #mw-content-text > pre.prettyprint ol:not(.margin-left-set)";
    const scanSelector = `${legacyImageSelector}, ${listMarginSelector}`;
    const fixLegacyImage = (image) => {
        try {
            const url = new URL(image.src);
            if (["img.moegirl.org", "commons.moegirl.org"].includes(url.hostname)) {
                url.hostname += ".cn";
                image.src = url;
                image.classList.add("org-changed");
            }
        } catch { }
    };
    const initContentFixes = () => {
        const initialized = Symbol.for("ext.gadget.site-js.contentFixes");
        if (document[initialized]) {
            return;
        }
        const processedOrderedLists = new WeakSet();
        const fixElement = (element) => {
            if (element.matches(legacyImageSelector)) {
                fixLegacyImage(element);
            } else if (element.matches(listMarginSelector)) {
                setListMarginLeft(element);
                if (element.matches("ol")) {
                    processedOrderedLists.add(element);
                }
            }
        };
        const scan = (root) => {
            if (root.matches(scanSelector)) {
                fixElement(root);
            }
            root.querySelectorAll(scanSelector).forEach(fixElement);
        };
        const observer = new MutationObserver((records) => {
            const roots = new Set();
            const changedLists = new Set();
            const queueOrderedList = (list) => {
                if (processedOrderedLists.has(list) && list.isConnected && list.matches(".mw-parser-output ol, #mw-content-text > pre.prettyprint ol")) {
                    changedLists.add(list);
                }
            };
            records.forEach((record) => {
                const target = record.target;
                if (record.type === "childList") {
                    if (processedOrderedLists.has(target) && [...record.addedNodes, ...record.removedNodes].some((node) => node.nodeType === Node.ELEMENT_NODE && node.matches("li"))) {
                        queueOrderedList(target);
                    }
                    record.addedNodes.forEach((node) => {
                        if (node.nodeType === Node.ELEMENT_NODE && node.isConnected) {
                            roots.add(node);
                        }
                    });
                } else if (record.attributeName === "start") {
                    queueOrderedList(target);
                } else if (record.attributeName === "value" && target.matches("li")) {
                    queueOrderedList(target.parentElement);
                } else if (target.isConnected && record.attributeName === "src") {
                    if (target.matches(legacyImageSelector)) {
                        fixLegacyImage(target);
                    }
                } else if (target.isConnected && record.attributeName === "class") {
                    // 只处理刚成为列表容器的元素，忽略本脚本添加的标记。
                    const oldClasses = (record.oldValue || "").split(/\s+/);
                    const newParserOutput = target.matches(".mw-parser-output") && !oldClasses.includes("mw-parser-output");
                    const newPrettyprint = target.matches("#mw-content-text > pre.prettyprint") && !oldClasses.includes("prettyprint");
                    if (newParserOutput || newPrettyprint) {
                        roots.add(target);
                    } else if (target.matches(listMarginSelector)) {
                        fixElement(target);
                    }
                } else if (record.attributeName === "id" && target.isConnected && target.id === "mw-content-text") {
                    roots.add(target);
                }
            });
            roots.forEach((root) => {
                for (let parent = root.parentElement; parent; parent = parent.parentElement) {
                    if (roots.has(parent)) {
                        return;
                    }
                }
                scan(root);
            });
            changedLists.forEach(setListMarginLeft);
        });
        scan(document.body);
        // 监听稳定的祖先，切换页面内容容器后也能处理新内容。
        observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["src", "class", "id", "start", "value"],
            attributeOldValue: true,
        });
        document[initialized] = true;
    };
    // 页面历史表单、日志部分按钮改为 post
    const historyForm = () => {
        const form = $("#mw-history-compare, #mw-log-deleterevision-submit");
        // form.find('[name="editchangetags"], [name="revisiondelete"]').attr("formmethod", "post"); // 不知为何，该方式不生效
        form.find('[name="editchangetags"], [name="revisiondelete"]').on("click", () => {
            form.attr("method", "post");
            setTimeout(() => {
                form.removeAttr("method");
            }, 16);
        });
    };
    // 小工具使用统计移除默认启用的小工具
    const gadgetUsageRemoveDefaultGadgets = () => {
        const defaultStrings = ["默认", "預設", "默認"];
        const defaultGadgets = [];
        const usageTable = document.querySelector(".mw-spcontent > table");
        for (const ele of usageTable.querySelectorAll("tr")) {
            const [{ innerText: gadgetName }, { innerText: usercount }, { innerText: activeusers }] = ele.children;
            if (defaultStrings.includes(usercount.trim()) && defaultStrings.includes(activeusers.trim())) {
                ele.style.display = "none";
                defaultGadgets.push(gadgetName);
            }
        }
        if (defaultGadgets.length > 0) {
            const div = document.createElement("div");
            const table = document.createElement("table");
            table.classList.add("wikitable");
            const caption = document.createElement("caption");
            caption.innerText = wgULS("默认小工具", "預設小工具");
            table.append(caption);
            const thead = document.createElement("thead");
            const headTr = document.createElement("tr");
            const th = document.createElement("th");
            th.innerText = "小工具";
            table.append(thead);
            thead.append(headTr);
            headTr.append(th);
            const tbody = document.createElement("tbody");
            table.append(tbody);
            for (const gadget of defaultGadgets) {
                const tr = document.createElement("tr");
                const td = document.createElement("td");
                td.innerText = gadget;
                tbody.append(tr);
                tr.append(td);
            }
            usageTable.before(div);
            div.append(usageTable);
            const usageCaption = document.createElement("caption");
            usageCaption.innerText = document.querySelector("#firstHeading").innerText;
            usageTable.append(usageCaption);
            div.append(table);
            div.style.display = "flex";
            div.style.flexWrap = "wrap";
            div.style.alignContent = "flex-start";
            div.style.justifyContent = "space-evenly";
            div.style.alignItems = "flex-start";
        }
    };
    await $.ready;

    tabs();
    // 修复错误嵌套模板
    document.querySelectorAll(".mw-parser-output").forEach((content) => templateFix($(content)));
    mw.hook("wikipage.content").add(templateFix);
    // 仅在编辑界面修复验证码
    if (["edit", "submit"].includes(wgAction)) {
        tcc();
    }
    // 页面历史表单部分按钮改为 post
    if (wgAction === "history") {
        historyForm();
    }
    const needHashChange = /[)]$/.test(location.pathname + location.search);
    if (needHashChange) {
        const originHash = location.hash;
        location.hash = "%";
        location.hash = originHash;
    }
    $window.on("hashchange.hashchange", () => {
        let hash;
        try {
            hash = decodeURIComponent(location.hash.replace(/^#/, ""));
        } catch {
            return;
        }
        if (hash.length > 0) {
            const target = document.getElementById(hash);
            if (target) {
                const $target = $(target);
                const needScroll = true;
                const mwCollapsible = $target.closest(".mw-collapsible.mw-collapsed");
                if (mwCollapsible.length > 0) {
                    mwCollapsible.find(".mw-collapsible-toggle").first().triggerHandler("click");
                    // needScroll = false;
                }
                const tabContentTextUnselected = $target.closest(".TabContentText:not(.selected)");
                if (tabContentTextUnselected.length > 0) {
                    const tabIndex = tabContentTextUnselected.attr(tabIndexAttribute);
                    tabContentTextUnselected.closest(".Tabs").children(".TabLabel").children().filter((_, ele) => getTabIndex(ele) === tabIndex).first().trigger("click");
                    // needScroll = false;
                }
                if (needScroll) {
                    setTimeout(() => {
                        $("html, body").scrollTop($target.offset().top - window.innerHeight / 8);
                    }, 50);
                }
            }
        }
    });
    $window.triggerHandler("hashchange.hashchange");
    // 图片地址与列表侧边距
    initContentFixes();
    const mailAtAction = () => {
        $(".mailSymbol").replaceWith('<span title="Template:Mail@">@</span>');
    };
    ["copy", "keydown", "scroll", "mousemove"].forEach((type) => {
        document.addEventListener(type, () => {
            instanceRAF.request(mailAtAction);
        }, {
            capture: true,
            passive: true,
        });
    });
    // 小工具使用统计移除默认启用的小工具
    if (mw.config.get("wgCanonicalSpecialPageName") === "GadgetUsage") {
        gadgetUsageRemoveDefaultGadgets();
    }
    // 可视化编辑器需要的脚本
    mw.hook("ve.activationComplete").add(() => {
        mw.loader.load("ext.gadget.edit");
    });
    $window.triggerHandler("resize");
    $window.on("load", () => {
        $window.triggerHandler("resize");
    });
})();
