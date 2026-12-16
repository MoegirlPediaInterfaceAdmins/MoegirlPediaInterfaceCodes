"use strict";

(window.RLQ ||= []).push([
    ["jquery", "mediawiki.api", "mediawiki.util", "mediawiki.user", "ext.gadget.site-lib"],
    async () => {
        if (mw.config.get("wgCanonicalSpecialPageName") !== "Upload") {
            return;
        }

        await $.ready;

        const $form = $("#mw-upload-form");
        const $descTextarea = $("#wpUploadDescription");
        if ($form.length === 0 || $descTextarea.length === 0) {
            return;
        }
        if ($("#suTopicRow").length > 0 || $("#suHelperBlock").length > 0) {
            return;
        }

        const api = new mw.Api();
        const userRights = await (async () => {
            try {
                if (mw.user && typeof mw.user.getRights === "function") {
                    return await mw.user.getRights();
                }
            } catch {}
            return [];
        })();
        const canReupload = userRights.includes("reupload") || userRights.includes("reupload-own");

        const escapeHTML = (str) => mw.html.escape(String(str ?? ""));

        const styles = "/* WIDGET:JS-CSS */";
        mw.util.addCSS(styles);

        // 记录用户是否真正修改过表单（避免自动设置默认协议导致误弹离开确认框）
        let userHasEdited = false;
        $form.on("input change", "input, textarea, select", (e) => {
            if (e.originalEvent) {
                userHasEdited = true;
            }
        });

        // 拦截初始化阶段被 MediaWiki 自动挂载的 beforeunload，仅在用户真实编辑后才允许拦截
        window.addEventListener(
            "beforeunload",
            (e) => {
                if (!userHasEdited) {
                    e.stopImmediatePropagation();
                }
            },
            true,
        );

        // 3. 许可协议默认切到 Copyright（若当前未选择），同时更新 defaultSelected 保持表单初始洁净态
        const setDefaultCopyrightLicense = () => {
            const $lic = $("#wpLicense");
            if ($lic.length === 0) {
                return false;
            }
            const currentVal = String($lic.val() || "");
            if (currentVal !== "") {
                return true;
            }
            let targetOption = null;
            $lic.find("option").each(function () {
                const v = $(this).val();
                if (String(v).toLowerCase() === "copyright") {
                    targetOption = this;
                    return false;
                }
            });
            if (targetOption !== null) {
                targetOption.defaultSelected = true;
                targetOption.selected = true;
                $lic.trigger("change");
                return true;
            }
            return false;
        };

        if (!setDefaultCopyrightLicense()) {
            let tries = 0;
            const timer = setInterval(() => {
                tries += 1;
                if (setDefaultCopyrightLicense() || tries >= 15) {
                    clearInterval(timer);
                }
            }, 200);
        }

        const isReuploadFromUrl
            = mw.util.getParamValue("wpForReUpload") === "1"
                || String($("#wpForReUpload").val() || "") === "1"
                || Boolean($("#wpDestFile").prop("readonly"));
        const showOverwriteToggle = canReupload || isReuploadFromUrl;

        // 状态数据
        const state = {
            isOverwrite: isReuploadFromUrl,
            manualDescExpanded: false,
            topics: [],
            authors: [],
            source: "",
            topicHints: [],
            topicFocusIdx: -1,
            authorHints: [],
            authorFocusIdx: -1,
        };

        const $descRow = $descTextarea.closest("tr");
        const isTableLayout = $descRow.length > 0;

        const modeInnerHTML
            = `${showOverwriteToggle
                ? "<label class=\"su-overwrite-label\" id=\"suOverwriteLabel\">"
                + "<input type=\"checkbox\" id=\"suOverwriteCheck\">"
                + `<span>${escapeHTML(wgULS("覆盖上传", "覆蓋上傳"))}</span>`
                + "</label>"
                : ""
            }<div class="su-hint-text" style="${showOverwriteToggle ? "" : "margin-top:0;"}"><span id="suModeHint">${escapeHTML(wgULS("注意：除著作权分类外，一个文件至少需要包含一项准确的人物/作品/作者/类型分类。", "注意：除著作權分類外，一個文件至少需要包含一項準確的人物/作品/作者/類型分類。"))}</span><a href="javascript:void(0)" class="su-toggle-desc" id="suToggleDescBtn">[${escapeHTML(wgULS("展开摘要", "展開摘要"))}]</a></div>`
            + "<div class=\"su-error-inline\" id=\"suErrorBanner\"></div>";

        const topicInnerHTML
            = "<div class=\"su-input-wrap\" id=\"suTopicWrap\">"
                + `<input type="text" class="su-input" id="suTopicInput" autocomplete="off" placeholder="${escapeHTML(wgULS("输入人物、作品或类型后按回车或点添加…", "輸入人物、作品或類型後按回車或點添加…"))}">`
                + `<button type="button" class="su-add-btn" id="suTopicAddBtn">${escapeHTML(wgULS("添加", "添加"))}</button>`
                + "<div class=\"su-suggest-list\" id=\"suTopicHints\" style=\"display:none;\"></div>"
                + "</div>"
                + "<div class=\"su-chips\" id=\"suTopicChips\" style=\"display:none;\"></div>"
                + `<div class="su-hint-text">${escapeHTML(wgULS("可填多个，生成 [[分类:XXX]]", "可填多個，生成 [[分类:XXX]]"))}</div>`;

        const authorInnerHTML
            = "<div class=\"su-input-wrap\" id=\"suAuthorWrap\">"
                + `<input type="text" class="su-input" id="suAuthorInput" autocomplete="off" placeholder="${escapeHTML(wgULS("输入作者名称后按回车或点添加…", "輸入作者名稱後按回車或點添加…"))}">`
                + `<button type="button" class="su-add-btn" id="suAuthorAddBtn">${escapeHTML(wgULS("添加", "添加"))}</button>`
                + "<div class=\"su-suggest-list\" id=\"suAuthorHints\" style=\"display:none;\"></div>"
                + "</div>"
                + "<div class=\"su-chips\" id=\"suAuthorChips\" style=\"display:none;\"></div>"
                + `<div class="su-hint-text">${escapeHTML(wgULS("可填多个，生成 [[分类:作者:XXX]]", "可填多個，生成 [[分类:作者:XXX]]"))}</div>`;

        const sourceInnerHTML
            = "<div class=\"su-input-wrap\">"
                + `<input type="text" class="su-input" id="suSourceInput" autocomplete="off" placeholder="${escapeHTML(wgULS("例如：https://www.pixiv.net/artworks/...", "例如：https://www.pixiv.net/artworks/..."))}">`
                + "</div>"
                + `<div class="su-hint-text">${escapeHTML(wgULS("选填，作品原链接或出处说明", "選填，作品原連結或出處說明"))}</div>`;

        let $scope;
        if (isTableLayout) {
            const $modeRow = $(
                "<tr class=\"mw-htmlform-field-HTMLCheckField\" id=\"suModeRow\">"
                + `<td class="mw-label"><label for="suOverwriteCheck">${escapeHTML(wgULS("上传模式：", "上傳模式："))}</label></td>`
                + `<td class="mw-input">${modeInnerHTML}</td>`
                + "</tr>",
            );
            const $topicRow = $(
                "<tr class=\"mw-htmlform-field-HTMLTextField su-row\" id=\"suTopicRow\">"
                + `<td class="mw-label"><label for="suTopicInput">${escapeHTML(wgULS("人物 / 作品 / 类型：", "人物 / 作品 / 類型："))}</label></td>`
                + `<td class="mw-input">${topicInnerHTML}</td>`
                + "</tr>",
            );
            const $authorRow = $(
                "<tr class=\"mw-htmlform-field-HTMLTextField su-row\" id=\"suAuthorRow\">"
                + `<td class="mw-label"><label for="suAuthorInput">${escapeHTML(wgULS("作者：", "作者："))}</label></td>`
                + `<td class="mw-input">${authorInnerHTML}</td>`
                + "</tr>",
            );
            const $sourceRow = $(
                "<tr class=\"mw-htmlform-field-HTMLTextField su-row\" id=\"suSourceRow\">"
                + `<td class="mw-label"><label for="suSourceInput">${escapeHTML(wgULS("源地址：", "源地址："))}</label></td>`
                + `<td class="mw-input">${sourceInnerHTML}</td>`
                + "</tr>",
            );
            $descRow.before($modeRow, $topicRow, $authorRow, $sourceRow);
            $scope = $modeRow.add($topicRow).add($authorRow).add($sourceRow);
        } else {
            const $block = $(
                "<div id=\"suHelperBlock\" style=\"margin-bottom:12px;\">"
                + `<div style="margin-bottom:8px;">${modeInnerHTML}</div>`
                + `<div class="su-row" id="suTopicRow" style="margin-bottom:8px;"><div style="font-weight:700;margin-bottom:4px;">${escapeHTML(wgULS("人物 / 作品 / 类型：", "人物 / 作品 / 類型："))}</div>${topicInnerHTML}</div>`
                + `<div class="su-row" id="suAuthorRow" style="margin-bottom:8px;"><div style="font-weight:700;margin-bottom:4px;">${escapeHTML(wgULS("作者：", "作者："))}</div>${authorInnerHTML}</div>`
                + `<div class="su-row" id="suSourceRow" style="margin-bottom:8px;"><div style="font-weight:700;margin-bottom:4px;">${escapeHTML(wgULS("源地址：", "源地址："))}</div>${sourceInnerHTML}</div>`
                + "</div>",
            );
            $descTextarea.before($block);
            $scope = $block;
        }

        const $overwriteCheck = $scope.find("#suOverwriteCheck");
        const $modeHint = $scope.find("#suModeHint");
        const $toggleDescBtn = $scope.find("#suToggleDescBtn");
        const $errorBanner = $scope.find("#suErrorBanner");
        const $dataRows = $scope.filter(".su-row").add($scope.find(".su-row"));
        const $topicInput = $scope.find("#suTopicInput");
        const $topicAddBtn = $scope.find("#suTopicAddBtn");
        const $topicHints = $scope.find("#suTopicHints");
        const $topicChips = $scope.find("#suTopicChips");
        const $authorInput = $scope.find("#suAuthorInput");
        const $authorAddBtn = $scope.find("#suAuthorAddBtn");
        const $authorHints = $scope.find("#suAuthorHints");
        const $authorChips = $scope.find("#suAuthorChips");
        const $sourceInput = $scope.find("#suSourceInput");

        const sanitizeCategoryName = (raw, stripAuthorPrefix = false) => {
            let clean = String(raw || "")
                .replace(/^\[\[:?(?:Category|Cat|分类|分類):|\|.*\]\]$|\]\]$/gi, "")
                .trim();
            if (stripAuthorPrefix) {
                clean = clean.replace(/^作者:/i, "").trim();
            }
            return clean.replace(/[\s\u00A0\u3000]+/g, "_");
        };

        const hideError = () => {
            $errorBanner.hide().text("");
        };

        const showError = (msg) => {
            $errorBanner.text(msg).show();
        };

        // 同步生成或更新 #wpUploadDescription 内容
        let lastGeneratedBlock = "";
        const syncToDescription = () => {
            hideError();
            if (state.isOverwrite) {
                return;
            }
            const topicPart = state.topics.map((t) => `[[分类:${t}]]`).join("");
            const authorPart = state.authors.map((a) => `[[分类:作者:${a}]]`).join("");
            const sourcePart = state.source.trim() ? `源地址：${state.source.trim()}` : "";

            const lines = [];
            if (topicPart || authorPart) {
                lines.push(topicPart + authorPart);
            }
            if (sourcePart) {
                lines.push(sourcePart);
            }
            const newBlock = lines.join("\n");

            const currentVal = String($descTextarea.val() || "");
            if (!currentVal.trim() || currentVal === lastGeneratedBlock) {
                $descTextarea.val(newBlock);
            } else if (lastGeneratedBlock && currentVal.includes(lastGeneratedBlock)) {
                $descTextarea.val(currentVal.replace(lastGeneratedBlock, () => newBlock));
            } else {
                const userCustom = currentVal.trim();
                $descTextarea.val(newBlock ? `${newBlock}\n${userCustom}` : userCustom);
            }
            lastGeneratedBlock = newBlock;
        };

        const renderChips = () => {
            $topicChips.empty();
            if (state.topics.length === 0) {
                $topicChips.hide();
            } else {
                $topicChips.show();
                state.topics.forEach((t, idx) => {
                    $topicChips.append(
                        $("<span class=\"su-chip\"></span>")
                            .attr("title", wgULS("点击移除", "點擊移除"))
                            .text(`${t} ✕`)
                            .on("click", () => {
                                if (state.isOverwrite) {
                                    return;
                                }
                                userHasEdited = true;
                                state.topics.splice(idx, 1);
                                renderChips();
                                syncToDescription();
                            }),
                    );
                });
            }

            $authorChips.empty();
            if (state.authors.length === 0) {
                $authorChips.hide();
            } else {
                $authorChips.show();
                state.authors.forEach((a, idx) => {
                    $authorChips.append(
                        $("<span class=\"su-chip\"></span>")
                            .attr("title", wgULS("点击移除", "點擊移除"))
                            .text(`作者:${a} ✕`)
                            .on("click", () => {
                                if (state.isOverwrite) {
                                    return;
                                }
                                userHasEdited = true;
                                state.authors.splice(idx, 1);
                                renderChips();
                                syncToDescription();
                            }),
                    );
                });
            }
        };

        const updateDescVisibility = () => {
            const shouldShow = isReuploadFromUrl || state.manualDescExpanded;
            if (isTableLayout) {
                $descRow.toggle(shouldShow);
            } else {
                $descTextarea.toggle(shouldShow);
            }
            if (isReuploadFromUrl) {
                $toggleDescBtn.hide();
            } else {
                $toggleDescBtn.show().text(
                    state.manualDescExpanded
                        ? `[${wgULS("收起摘要", "收起摘要")}]`
                        : `[${wgULS("展开摘要", "展開摘要")}]`,
                );
            }
        };

        const $ignoreWarn = $("#wpIgnoreWarning");
        let previousIgnoreWarning;
        const updateOverwriteUI = () => {
            $overwriteCheck.prop("checked", state.isOverwrite);
            $dataRows.toggleClass("is-disabled", state.isOverwrite);
            $dataRows.find("input, button").prop("disabled", state.isOverwrite);
            $modeHint.text(
                state.isOverwrite
                    ? wgULS("当前为覆盖上传模式：已自动勾选「忽略所有警告」，无需填写分类信息。", "當前為覆蓋上傳模式：已自動勾選「忽略所有警告」，無需填寫分類信息。")
                    : wgULS("注意：除著作权分类外，一个文件至少需要包含一项准确的人物/作品/作者/类型分类。", "注意：除著作權分類外，一個文件至少需要包含一項準確的人物/作品/作者/類型分類。"),
            );
            if (state.isOverwrite && $ignoreWarn.length > 0) {
                previousIgnoreWarning ??= $ignoreWarn.prop("checked");
                $ignoreWarn.prop("checked", true);
            } else if (previousIgnoreWarning !== undefined) {
                $ignoreWarn.prop("checked", previousIgnoreWarning);
                previousIgnoreWarning = undefined;
            }
            updateDescVisibility();
            hideError();
        };

        $toggleDescBtn.on("click", () => {
            state.manualDescExpanded = !state.manualDescExpanded;
            updateDescVisibility();
        });

        $overwriteCheck.on("change", () => {
            state.isOverwrite = $overwriteCheck.prop("checked");
            updateOverwriteUI();
        });

        // 分类搜索联想 API
        const fetchCategorySuggestions = async (keyword) => {
            const res = await api.get({
                action: "query",
                list: "search",
                srsearch: keyword,
                srnamespace: 14,
                srlimit: 20,
                formatversion: "2",
            });
            return (res?.query?.search || [])
                .map((item) => String(item.title || "").replace(/^(?:Category|分类|分類):/i, ""))
                .filter(Boolean);
        };

        const renderHintMenu = ($menu, items, activeIdx, onSelect) => {
            $menu.empty();
            if (!items || items.length === 0) {
                $menu.hide();
                return;
            }
            items.forEach((item, idx) => {
                $menu.append(
                    $("<div class=\"su-suggest-item\"></div>")
                        .toggleClass("is-active", idx === activeIdx)
                        .text(item)
                        .on("mousedown", (e) => {
                            e.preventDefault();
                            onSelect(item);
                        }),
                );
            });
            $menu.show();
        };

        const addTopic = (rawVal) => {
            const val = sanitizeCategoryName(rawVal, false);
            if (!val) {
                return;
            }
            userHasEdited = true;
            if (!state.topics.includes(val)) {
                state.topics.push(val);
            }
            $topicInput.val("");
            state.topicHints = [];
            state.topicFocusIdx = -1;
            $topicHints.hide();
            renderChips();
            syncToDescription();
        };

        const addAuthor = (rawVal) => {
            const val = sanitizeCategoryName(rawVal, true);
            if (!val) {
                return;
            }
            userHasEdited = true;
            if (!state.authors.includes(val)) {
                state.authors.push(val);
            }
            $authorInput.val("");
            state.authorHints = [];
            state.authorFocusIdx = -1;
            $authorHints.hide();
            renderChips();
            syncToDescription();
        };

        let topicTimer = null;
        $topicInput.on("input", () => {
            clearTimeout(topicTimer);
            const kw = String($topicInput.val() || "").trim();
            if (!kw) {
                state.topicHints = [];
                state.topicFocusIdx = -1;
                $topicHints.hide();
                return;
            }
            topicTimer = setTimeout(async () => {
                try {
                    state.topicHints = await fetchCategorySuggestions(kw);
                    state.topicFocusIdx = -1;
                    renderHintMenu($topicHints, state.topicHints, state.topicFocusIdx, addTopic);
                } catch {}
            }, 300);
        });

        $topicInput.on("keydown", (e) => {
            if (e.key === "ArrowDown" && state.topicHints.length > 0) {
                e.preventDefault();
                state.topicFocusIdx = (state.topicFocusIdx + 1) % state.topicHints.length;
                renderHintMenu($topicHints, state.topicHints, state.topicFocusIdx, addTopic);
            } else if (e.key === "ArrowUp" && state.topicHints.length > 0) {
                e.preventDefault();
                state.topicFocusIdx = (state.topicFocusIdx - 1 + state.topicHints.length) % state.topicHints.length;
                renderHintMenu($topicHints, state.topicHints, state.topicFocusIdx, addTopic);
            } else if (e.key === "Enter") {
                e.preventDefault();
                if (state.topicFocusIdx >= 0 && state.topicHints[state.topicFocusIdx]) {
                    addTopic(state.topicHints[state.topicFocusIdx]);
                } else {
                    addTopic($topicInput.val());
                }
            } else if (e.key === "Escape") {
                $topicHints.hide();
            }
        });

        $topicAddBtn.on("click", () => {
            if (state.topicFocusIdx >= 0 && state.topicHints[state.topicFocusIdx]) {
                addTopic(state.topicHints[state.topicFocusIdx]);
            } else {
                addTopic($topicInput.val());
            }
        });

        let authorTimer = null;
        $authorInput.on("input", () => {
            clearTimeout(authorTimer);
            const kw = String($authorInput.val() || "").trim();
            if (!kw) {
                state.authorHints = [];
                state.authorFocusIdx = -1;
                $authorHints.hide();
                return;
            }
            authorTimer = setTimeout(async () => {
                try {
                    const list = await fetchCategorySuggestions(kw.startsWith("作者:") ? kw : `作者:${kw}`);
                    state.authorHints = [
                        ...new Set(list.map((c) => String(c).replace(/^作者:/i, "").trim()).filter(Boolean)),
                    ];
                    state.authorFocusIdx = -1;
                    renderHintMenu($authorHints, state.authorHints, state.authorFocusIdx, addAuthor);
                } catch {}
            }, 300);
        });

        $authorInput.on("keydown", (e) => {
            if (e.key === "ArrowDown" && state.authorHints.length > 0) {
                e.preventDefault();
                state.authorFocusIdx = (state.authorFocusIdx + 1) % state.authorHints.length;
                renderHintMenu($authorHints, state.authorHints, state.authorFocusIdx, addAuthor);
            } else if (e.key === "ArrowUp" && state.authorHints.length > 0) {
                e.preventDefault();
                state.authorFocusIdx = (state.authorFocusIdx - 1 + state.authorHints.length) % state.authorHints.length;
                renderHintMenu($authorHints, state.authorHints, state.authorFocusIdx, addAuthor);
            } else if (e.key === "Enter") {
                e.preventDefault();
                if (state.authorFocusIdx >= 0 && state.authorHints[state.authorFocusIdx]) {
                    addAuthor(state.authorHints[state.authorFocusIdx]);
                } else {
                    addAuthor($authorInput.val());
                }
            } else if (e.key === "Escape") {
                $authorHints.hide();
            }
        });

        $authorAddBtn.on("click", () => {
            if (state.authorFocusIdx >= 0 && state.authorHints[state.authorFocusIdx]) {
                addAuthor(state.authorHints[state.authorFocusIdx]);
            } else {
                addAuthor($authorInput.val());
            }
        });

        $sourceInput.on("input change", () => {
            state.source = String($sourceInput.val() || "");
            syncToDescription();
        });

        $(document).on("click", (e) => {
            if (!$(e.target).closest("#suTopicWrap").length) {
                $topicHints.hide();
            }
            if (!$(e.target).closest("#suAuthorWrap").length) {
                $authorHints.hide();
            }
        });

        // URL 参数只控制初始模式，不用它代替表单的覆盖状态或重名提示。
        const isExistingTargetFile = () => {
            if (String($("#wpForReUpload").val()) === "1" || $("#wpDestFile").prop("readonly")) {
                return true;
            }
            const $warn = $("#wpDestFile-warning");
            if ($warn.length === 0) {
                return false;
            }
            return String($warn.text() || "").trim().length > 0;
        };

        // 拦截表单提交：校验必填项；覆盖模式下校验原生重名提示是否存在
        $form.on("submit", (e) => {
            // 正常提交表单时放行，不再阻拦页面跳转
            userHasEdited = false;

            if (state.isOverwrite) {
                if (!isExistingTargetFile()) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    state.isOverwrite = false;
                    updateOverwriteUI();
                    const errMsg = wgULS(
                        "未检测到同名已存在文件（目标文件属于新文件），不能使用「覆盖上传」免填分类！已为您切回普通上传模式，请至少填写一项「人物 / 作品 / 类型」或「作者」分类。",
                        "未檢測到同名已存在文件（目標文件屬於新文件），不能使用「覆蓋上傳」免填分類！已為您切回普通上傳模式，請至少填寫一項「人物 / 作品 / 類型」或「作者」分類。",
                    );
                    showError(`⚠️ ${errMsg}`);
                    mw.notify(errMsg, { type: "error", title: wgULS("上传校验提醒", "上傳校驗提醒") });
                    $modeHint[0]?.scrollIntoView({ behavior: "smooth", block: "center" });
                    return false;
                }
                return true;
            }

            if (String($topicInput.val() || "").trim()) {
                addTopic($topicInput.val());
            }
            if (String($authorInput.val() || "").trim()) {
                addAuthor($authorInput.val());
            }
            state.source = String($sourceInput.val() || "");
            syncToDescription();

            const descText = String($descTextarea.val() || "");
            const hasManualCategory = /\[\[\s*(?:Category|Cat|分类|分類)\s*:/i.test(descText);

            if (state.topics.length === 0 && state.authors.length === 0 && !hasManualCategory) {
                e.preventDefault();
                e.stopImmediatePropagation();
                const errMsg = wgULS(
                    "请至少填写一项「人物 / 作品 / 类型」或「作者」分类！（若为覆盖已有文件，请勾选上方「覆盖上传」）",
                    "請至少填寫一項「人物 / 作品 / 類型」或「作者」分類！（若為覆蓋已有文件，請勾選上方「覆蓋上傳」）",
                );
                showError(`⚠️ ${errMsg}`);
                mw.notify(errMsg, { type: "error", title: wgULS("上传校验提醒", "上傳校驗提醒") });
                $overwriteCheck[0]?.scrollIntoView({ behavior: "smooth", block: "center" });
                return false;
            }
            return true;
        });

        renderChips();
        updateOverwriteUI();
    },
]);
