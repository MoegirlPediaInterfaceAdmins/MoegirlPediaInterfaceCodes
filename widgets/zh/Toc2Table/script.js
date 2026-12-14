"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base"], () => {
    const $setting = $("#toc2TableSetting");
    const source = $setting[0];
    if (!source) {
        return;
    }
    const { dataset } = source;
    const defaultColumns = 4;
    const maxColumns = 32;
    const requestedColumns = /^\d+$/.test(dataset.listLength || "") ? Number(dataset.listLength) : 0;
    const listLength = Number.isSafeInteger(requestedColumns) && requestedColumns > 0
        ? Math.min(requestedColumns, maxColumns)
        : defaultColumns;
    const level = /^[1-6]$/.test(dataset.level) ? dataset.level : "1";
    const allowedStyle = /^(?:background(?:-color)?|color|font(?:-(?:family|size|style|variant|weight))?|line-height|vertical-align|text-(?:align|decoration|indent|transform)|(?:min-|max-)?(?:width|height)|padding(?:-(?:top|right|bottom|left))?|margin(?:-(?:top|right|bottom|left))?|border(?:-(?:top|right|bottom|left))?(?:-(?:color|style|width))?|border-spacing|border-radius|white-space|word-(?:break|wrap|spacing)|letter-spacing)$/;
    const unsafeValue = /[<>\\&{}/]|(?:url|var|env|attr|image-set|image|element|paint|cross-fade)\s*\(/i;
    const applyStyle = ($elements, declarations) => {
        for (const declaration of (declarations || "").split(";")) {
            const separator = declaration.indexOf(":");
            if (separator < 0) {
                continue;
            }
            const property = declaration.slice(0, separator).trim().toLowerCase();
            const value = declaration.slice(separator + 1).trim();
            if (allowedStyle.test(property) && !unsafeValue.test(value) && CSS.supports(property, value)) {
                $elements.each((_, node) => node.style.setProperty(property, value));
            }
        }
    };
    const borderColor = (dataset.borderColor || "").trim();
    const safeBorderColor = !unsafeValue.test(borderColor) && CSS.supports("color", borderColor) ? borderColor : "#a7d7f9";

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

    if (dataset.noIndex) {
        dataset.noIndex.split(",").reverse().forEach((v) => {
            $tocLine.splice(v, 1);
        });
    }

    const caption = document.createElement("caption");
    // These are already rendered and sanitized by MediaWiki, so preserve the original
    // wikitext links and layout without reparsing serialized HTML.
    if (source.textContent.trim()) {
        caption.append(...source.childNodes);
    } else {
        caption.textContent = dataset.title || "目录";
    }
    $tocTable.append(caption);

    const linkSel = isV22 ? "a.vector-toc-link" : "a.anchor-link";
    const numSel = isV22 ? ".vector-toc-numb" : ".prefix";
    const numCls = isV22 ? "vector-toc-numb" : "prefix";

    $tocLine.each((idx) => {
        if (idx % listLength === 0) {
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
    applyStyle($tocTable, dataset.tableStyle);
    applyStyle($tocTable.find("caption"), dataset.titleStyle);
    applyStyle($tocTable.find("td"), dataset.tdStyle);
    $tocTable.css("border-collapse", "collapse");
    $tocTable.find("tr:last-child").each((_, ele) => {
        const $ele = $(ele);
        let i = listLength - $ele.find("td").length;
        while (i-- > 0) {
            $ele.append("<td>&#32;</td>");
        }
    });
    $tocTable.find("td").css({
        border: `1px solid ${safeBorderColor}`,
        width: `${100 / listLength}%`,
    });

    const $tocNumbers = $tocTable.find(".tocnumber");
    if (dataset.noNumber === "true") {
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
