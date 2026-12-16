// <pre>
"use strict";
(window.RLQ ||= []).push([["jquery", "jquery.client", "oojs-ui"], () => {
    const isPC = ["win", "wow64", "mac", "linux", "x11"].some((platform) => $.client.profile().platform.toLowerCase().includes(platform));
    $(".AnnTools-MWFilter").each((_, that) => {
        const self = $(that);
        if (!isPC && (that.dataset.showOnMobile || "").trim() !== "true") {
            self.text("模板不支持在手机端上显示！").addClass("AnnTools-MWFilter-result-text-align-center AnnTools-MWFilter-result-font-style-italic").show();
            return;
        }
        try {
            const filterTable = self.find(".AnnTools-MWFilter-filter");
            const resultTable = self.find(".AnnTools-MWFilter-result");
            const splitText = that.dataset.splitText?.trim?.()?.[0] || "、";
            // Missing data-* configs should behave like empty option lists instead of crashing the widget.
            const splitDatasetValue = (value) => {
                const normalizedValue = value?.trim();
                return normalizedValue ? normalizedValue.split(splitText) : [];
            };
            const needSortFilters = splitDatasetValue(that.dataset.needSortFilters);
            const markAsBottomFilters = splitDatasetValue(that.dataset.markAsBottomFilters);
            const defaultMethod = that.dataset.defaultMethod === "OR" ? "OR" : "AND";
            const filterKeys = [];
            /**
             * @type { {[key: string]:string[]} }
             */
            const filters = Object.create(null);
            const data = {};
            const skipNumbers = [];
            resultTable.find("tr").each((idx, _that) => {
                const that = $(_that);
                if (idx === 0) {
                    that.find("th").each((index, th) => {
                        if ($(th).hasClass("AnnTools-MWFilter-skip")) {
                            skipNumbers.push(index);
                        } else {
                            const key = $(th).text().trim();
                            filterKeys[index] = key;
                            filters[key] = [];
                        }
                    });
                } else {
                    const name = crypto.randomUUID();
                    const item = Object.create(null);
                    that.find("td").each((index, td) => {
                        if (skipNumbers.includes(index) || filterKeys[index] === undefined) {
                            return;
                        }
                        const temp = $(td).clone();
                        temp.find(".AnnTools-MWFilter-hidden").remove();
                        const text = (td.dataset.value || temp.text()).trim();
                        const key = filterKeys[index];
                        const props = text.split(splitText);
                        item[key] = props;
                        for (const prop of props) {
                            if (!filters[key].includes(prop)) {
                                filters[key].push(prop);
                            }
                        }
                    });
                    that.attr("data-name", name).hide();
                    data[name] = item;
                }
            });
            for (const filter of needSortFilters) {
                if (filterKeys.includes(filter)) {
                    filters[filter].sort();
                }
            }
            const calcSortIndex = (key, item) => filters[key].indexOf(item) + (markAsBottomFilters.includes(item) ? filters[key].length : 0);
            for (const [key, filter] of Object.entries(filters)) {
                filters[key] = filter.filter(({ length }) => length > 0).sort((a, b) => calcSortIndex(key, a) - calcSortIndex(key, b));
            }
            const columnCount = Math.max(filterKeys.filter((key) => typeof key === "string").length, 1);
            resultTable.append(`<tr class="AnnTools-MWFilter-noneOption"><td colspan=${columnCount}>（无选项）<${"/td"}><${"/tr"}><tr class="AnnTools-MWFilter-noneResult" style="display: none;"><td colspan=${columnCount}>（无结果）<${"/td"}><${"/tr"}>`);
            const methodLayer = $("<div>");
            methodLayer.addClass("AnnTools-MWFilter-font-weight-normal");
            filterTable.find("caption").append(methodLayer);
            let method = defaultMethod;
            const switchToAND = $("<input>");
            switchToAND.attr({
                id: crypto.randomUUID(),
                type: "radio",
            }).hide().prop("checked", defaultMethod === "AND");
            const switchToANDLabel = $("<label>");
            switchToANDLabel.attr("for", switchToAND.attr("id")).addClass("AnnTools-MWFilter-label").text("只显示同时满足单行内所有选项的结果");
            methodLayer.append(switchToAND).append(switchToANDLabel).append(" | ");
            const switchToOR = $("<input>");
            switchToOR.attr({
                id: crypto.randomUUID(),
                type: "radio",
            }).hide().prop("checked", defaultMethod === "OR");
            const switchToORLabel = $("<label>");
            switchToORLabel.attr("for", switchToOR.attr("id")).addClass("AnnTools-MWFilter-label").text("显示所有满足单行内任一选项的结果");
            switchToAND.add(switchToOR).on("change", ({
                target,
            }) => {
                if (switchToAND[0] === target) {
                    method = "AND";
                    switchToOR.prop("checked", false);
                } else {
                    method = "OR";
                    switchToAND.prop("checked", false);
                }
                filterTable.find('input[type="checkbox"]').first().trigger("change");
            });
            methodLayer.append(switchToOR).append(switchToORLabel);
            const limitRow = $("<tr>");
            const limitRowTh = $("<th>");
            limitRowTh.text("每页项数");
            limitRow.append(limitRowTh);
            const limitRowTd = $("<td>");
            limitRow.append(limitRowTd);
            const limitContainer = $("<div>");
            limitContainer.addClass("AnnTools-MWFilter-filter-limiter-container");
            limitRowTd.append(limitContainer);
            const limitInput = $("<input>");
            limitInput.attr({
                type: "number",
                value: "50",
                step: "1",
                min: "1",
            }).addClass("AnnTools-MWFilter-filter-limiter");
            const defaultNumber = +(localStorage.getItem("AnnTools-MWFilter-limit") || 0.1);
            if (Number.isInteger(defaultNumber) && defaultNumber > 0) {
                limitInput.val(defaultNumber);
            }
            limitContainer.append(limitInput);
            // Keep the persisted page size valid before using it in pagination math.
            const getPageLength = () => {
                const pageLength = Number.parseInt(`${limitInput.val()}`, 10);
                const normalizedPageLength = Number.isInteger(pageLength) && pageLength > 0 ? pageLength : 50;
                limitInput.val(normalizedPageLength);
                return normalizedPageLength;
            };
            limitContainer.append(`<div class="AnnTools-MWFilter-filter-limiter-split"><${"/div"}>`);
            const pagerButton = {
                first: $(`<div class="oo-ui-widget oo-ui-widget-disabled oo-ui-buttonElement oo-ui-buttonElement-framed oo-ui-iconElement oo-ui-labelElement oo-ui-buttonWidget"><a href="javascript:void(0);" class="oo-ui-buttonElement-button"><span class="oo-ui-iconElement-icon oo-ui-icon-first oo-ui-image-invert"><${"/span"}><span class="oo-ui-labelElement-label">首页<${"/span"}><${"/a"}><${"/div"}>`),
                prev: $(`<div class="oo-ui-widget oo-ui-widget-disabled oo-ui-buttonElement oo-ui-buttonElement-framed oo-ui-iconElement oo-ui-labelElement oo-ui-buttonWidget"><a href="javascript:void(0);" class="oo-ui-buttonElement-button"><span class="oo-ui-iconElement-icon oo-ui-icon-previous oo-ui-image-invert"><${"/span"}><span class="oo-ui-labelElement-label">上一页<${"/span"}><${"/a"}><${"/div"}>`),
                next: $(`<div class="oo-ui-widget oo-ui-widget-disabled oo-ui-buttonElement oo-ui-buttonElement-framed oo-ui-iconElement oo-ui-labelElement oo-ui-buttonWidget"><a href="javascript:void(0);" class="oo-ui-buttonElement-button"><span class="oo-ui-iconElement-icon oo-ui-icon-next oo-ui-image-invert"><${"/span"}><span class="oo-ui-labelElement-label">下一页<${"/span"}><${"/a"}><${"/div"}>`),
                last: $(`<div class="oo-ui-widget oo-ui-widget-disabled oo-ui-buttonElement oo-ui-buttonElement-framed oo-ui-iconElement oo-ui-labelElement oo-ui-buttonWidget"><a href="javascript:void(0);" class="oo-ui-buttonElement-button"><span class="oo-ui-iconElement-icon oo-ui-icon-last oo-ui-image-invert"><${"/span"}><span class="oo-ui-labelElement-label">末页<${"/span"}><${"/a"}><${"/div"}>`),
            };
            const pageButtonEnable = (button) => button.removeClass("oo-ui-widget-disabled").addClass("oo-ui-widget-enabled").find(".oo-ui-iconElement-icon").removeClass("oo-ui-image-invert");
            const pageButtonDisable = (button) => button.removeClass("oo-ui-widget-enabled").addClass("oo-ui-widget-disabled").find(".oo-ui-iconElement-icon").addClass("oo-ui-image-invert");
            const pageNumContainer = $("<div>");
            pageNumContainer.addClass("AnnTools-MWFilter-filter-pageNumContainer");
            const resultLength = $("<span>").text("0");
            const pageNum = $("<span>").text("0");
            const pageTotal = $("<span>").text("0");
            pageNumContainer.append("结果总数：").append(resultLength).append(" 当前页面：").append(pageNum).append(" / ").append(pageTotal);
            filterTable.append(limitRow);
            let pageIndex = 1;
            const noResult = () => {
                resultTable.find("[data-name], .AnnTools-MWFilter-noneOption").hide();
                resultTable.find(".AnnTools-MWFilter-noneResult").show();
                for (const button of Object.values(pagerButton)) {
                    pageButtonDisable(button);
                }
                resultLength.text("0");
                pageNum.text("0");
                pageTotal.text("0");
            };
            // Recompute both matching rows and pager state from the current filter selection.
            const change = (isOptionChanged, ifNotThenWhichButton) => {
                const selectedOptions = Object.create(null);
                filterTable.children("tr.AnnTools-MWFilter-filter-option").each((_, _row) => {
                    const row = $(_row);
                    const selected = [];
                    row.find("input:checked").each((_, input) => {
                        selected.push($(input).data("option"));
                    });
                    if (selected.length > 0) {
                        selectedOptions[row.data("filter")] = selected;
                    }
                });
                if (!Object.keys(selectedOptions).length) {
                    noResult();
                    return;
                }
                const results = [];
                for (const [index, item] of Object.entries(data)) {
                    let select = true;
                    for (const [filter, selected] of Object.entries(selectedOptions)) {
                        const prop = item[filter];
                        if (!Array.isArray(prop)) {
                            select = false;
                            break;
                        }
                        let flag;
                        if (method === "AND") {
                            flag = true;
                            for (let i = 0; i < selected.length; i++) {
                                if (!prop.includes(selected[i])) {
                                    flag = false;
                                    break;
                                }
                            }
                        } else {
                            flag = false;
                            for (let i = 0; i < selected.length; i++) {
                                if (prop.includes(selected[i])) {
                                    flag = true;
                                    break;
                                }
                            }
                        }
                        if (!flag) {
                            select = false;
                            break;
                        }
                    }
                    if (select) {
                        results.push(index);
                    }
                }
                if (!results.length) {
                    noResult();
                    return;
                }
                resultTable.find(".AnnTools-MWFilter-noneResult, .AnnTools-MWFilter-noneOption").hide();
                resultLength.text(results.length);
                const pageLength = getPageLength();
                const pageCount = Math.ceil(results.length / pageLength);
                localStorage.setItem("AnnTools-MWFilter-limit", pageLength);
                if (isOptionChanged) {
                    pageIndex = 1;
                    pageNum.text(1);
                    pageTotal.text(pageCount);
                    pageButtonDisable(pagerButton.first);
                    pageButtonDisable(pagerButton.prev);
                    (pageCount > 1 ? pageButtonEnable : pageButtonDisable)(pagerButton.next);
                    (pageCount > 1 ? pageButtonEnable : pageButtonDisable)(pagerButton.last);
                    resultTable.find("[data-name]").each((_, ele) => {
                        if (results.slice(0, pageLength).includes(ele.dataset.name.trim())) {
                            $(ele).show();
                        } else {
                            $(ele).hide();
                        }
                    });
                } else {
                    switch (ifNotThenWhichButton) {
                        case "first":
                            pageIndex = 1;
                            break;
                        case "prev":
                            pageIndex--;
                            break;
                        case "next":
                            pageIndex++;
                            break;
                        case "last":
                            pageIndex = pageCount;
                            break;
                    }
                    if (pageIndex < 1) {
                        pageIndex = 1;
                    }
                    if (pageIndex > pageCount) {
                        pageIndex = pageCount;
                    }
                    pageNum.text(pageIndex);
                    pageTotal.text(pageCount);
                    (pageIndex > 1 ? pageButtonEnable : pageButtonDisable)(pagerButton.first);
                    (pageIndex > 1 ? pageButtonEnable : pageButtonDisable)(pagerButton.prev);
                    (pageIndex < pageCount ? pageButtonEnable : pageButtonDisable)(pagerButton.next);
                    (pageIndex < pageCount ? pageButtonEnable : pageButtonDisable)(pagerButton.last);
                    resultTable.find("[data-name]").each((_, ele) => {
                        if (results.slice((pageIndex - 1) * pageLength, pageIndex * pageLength).includes(ele.dataset.name.trim())) {
                            $(ele).show();
                        } else {
                            $(ele).hide();
                        }
                    });
                }
            };
            limitInput.on("change blur", () => {
                getPageLength();
                change(false);
            });
            for (const [key, button] of Object.entries(pagerButton)) {
                limitContainer.append(button);
                button.on("click", () => {
                    if (button.is(".oo-ui-widget-enabled")) {
                        change(false, key);
                    }
                    return false;
                });
            }
            pagerButton.next.before(pageNumContainer);
            for (const [index, filter] of Object.entries(filters)) {
                const row = $("<tr>");
                row.addClass("AnnTools-MWFilter-filter-option").data({ filter: index });
                const th = $("<th>");
                th.addClass("AnnTools-MWFilter-filter-name").text(index);
                row.append(th);
                const td = $("<td>");
                row.append(td);
                for (const option of filter) {
                    const input = $("<input>");
                    input.attr({
                        id: crypto.randomUUID(),
                        type: "checkbox",
                    }).data({ option });
                    td.append(input);
                    const label = $("<label>");
                    label.attr("for", input.attr("id")).addClass("AnnTools-MWFilter-label").text(option);
                    td.append(label);
                }
                if (filter.length > 3) {
                    const selectAll = $("<a>");
                    selectAll.addClass("AnnTools-MWFilter-label").text("全选").on("click", () => {
                        td.find("input").prop("checked", true).first().trigger("change");
                    });
                    td.prepend(selectAll);
                    const selectNone = $("<a>");
                    selectNone.addClass("AnnTools-MWFilter-label").text("全不选").on("click", () => {
                        td.find("input").prop("checked", false).first().trigger("change");
                    });
                    td.prepend(selectNone);
                }
                td.find("input").on("change", () => {
                    change(true);
                });
                limitRow.before(row);
            }
        } catch (e) {
            self.text("（发生错误）").css("font-style", "italic");
            console.error("AnnTools-MWFilter\n", e);
        }
        self.show();
    });
}]);
// </pre>
