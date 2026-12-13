"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base"], () => {
    const $setting = $("#toc2TableSetting");
    if (!$setting[0]) {
        return;
    }
    const setting = {
        tableStyle: null,
        listLength: 4,
        title: "目录",
        titleStyle: null,
        tdStyle: null,
        borderColor: undefined,
        noNumber: null,
        noIndex: null,
    };

    const dataset = $setting[0].dataset;
    const level = /^[1-6]$/.test(dataset.level) ? dataset.level : "1";

    for (const key in dataset) {
        if (dataset[key]) {
            setting[key] = dataset[key];
        }
    }
    if ($setting.html()) {
        setting.title = $setting.html();
    }

    const styleFun = (sS) => {
        if (!sS) {
            return {
                none: "nothing", // anti jQuery.css check and make the chain call available
            };
        }
        const o = {};
        sS.split(";").forEach((p) => {
            const t = p.split(":");
            if (t.length === 2) {
                o[t[0].trim()] = t[1];
            }
        });
        return o;
    };

    const isV22 = mw.config.get("skin") === "vector-2022";

    const $tocLine = isV22
        ? $(`.vector-toc-level-${level}`)
        : $(".moe-toc-item").filter(function () {
            return (parseFloat(this.style.paddingLeft) || 1) === +level;
        });

    if (!$tocLine.length) {
        return;
    }

    const $tocTable = $("<table/>", { id: "toc2Table" });

    if (setting.noIndex) {
        setting.noIndex.split(",").reverse().forEach((v) => {
            $tocLine.splice(v, 1);
        });
    }

    $tocTable.append(`<caption>${setting.title}</caption>`);

    const linkSel = isV22 ? "a.vector-toc-link" : "a.anchor-link";
    const numSel = isV22 ? ".vector-toc-numb" : ".prefix";
    const numCls = isV22 ? "vector-toc-numb" : "prefix";

    $tocLine.each((idx) => {
        if (idx % setting.listLength === 0) {
            $tocTable.append("<tr></tr>");
        }
        const $link = $tocLine.eq(idx).children(linkSel).first().clone();
        $link.find(numSel).removeClass(numCls).addClass("tocnumber");
        if (!$link.length) {
            return;
        }
        $tocTable.find("tr:last-child").append("<td></td>").find("td:last-child").append($link);
        if (!$link.find(".tocnumber").length) {
            $link.prepend(`<span class="tocnumber">${idx + 1}</span>`);
        }
    });

    $setting.after($tocTable);

    $tocTable.css("width", "100%");
    $tocTable.css(styleFun(setting.tableStyle));
    $tocTable.find("caption").css(styleFun(setting.titleStyle));
    $tocTable.find("td").css(styleFun(setting.tdStyle));
    $tocTable.css("border-collapse", "collapse");
    $tocTable.find("tr:last-child").each((_, ele) => {
        const $ele = $(ele);
        let i = setting.listLength - $ele.find("td").length;
        while (i-- > 0) {
            $ele.append("<td>&#32;</td>");
        }
    });
    $tocTable.find("td").css({
        border: `1px solid ${setting.borderColor || "#a7d7f9"}`,
        width: `${100 / setting.listLength}%`,
    });

    const $tocNumbers = $tocTable.find(".tocnumber");
    if (setting.noNumber === "true") {
        $tocNumbers.remove();
    } else {
        const lengths = $tocNumbers.toArray().map((number) => number.textContent.length);
        const maxLength = lengths.reduce((max, length) => Math.max(max, length), 0);
        $tocNumbers.each((index, number) => {
            const padding = maxLength - lengths[index];
            if (padding > 0) {
                $(number).prepend(`<span aria-hidden="true" style="speak:none;visibility:hidden;color:transparent">${"0".repeat(padding)}</span>`);
            }
        });
    }
}]);
