"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", async () => {
    await $.ready;
    const updateMonitor = (monitor, value, fallback) => {
        const text = String(value);
        const padding = document.createElement("span");
        padding.setAttribute("aria-hidden", "true");
        padding.className = "akalinValuePadding";
        if (fallback) {
            padding.style.visibility = "hidden";
        }
        padding.textContent = "0".repeat(Math.max(0, 3 - text.length));
        monitor.replaceChildren(padding, `${text}%）：`);
    };
    $(".akalinController").show().each((index, akalinController) => {
        const {
            defaultOpacity,
            selector,
        } = akalinController.dataset;
        let allElements;
        try {
            allElements = selector === "*" ? $("#mw-content-text > .mw-parser-output > *") : $("#mw-content-text > .mw-parser-output").find(selector);
        } catch {
            // 单个模板的选择器无效不应中断后续控制器。
            return;
        }
        const opacity = Number.isFinite(+defaultOpacity) ? Math.round(Math.max(0, Math.min(1, defaultOpacity)) * 100) : 50;
        const id = `akalinControllerList-${index}`;
        const monitor = document.createElement("span");
        updateMonitor(monitor, opacity);
        akalinController.appendChild(monitor);
        // 只有可见的监视器才能用于判断模板样式是否已加载；隐藏祖先会影响子元素。
        const padding = monitor.firstElementChild;
        const fallback = getComputedStyle(monitor).visibility !== "visible" || getComputedStyle(padding).visibility !== "hidden";
        if (fallback) {
            padding.style.visibility = "hidden";
        }
        const range = document.createElement("input");
        const $range = $(range);
        range.type = "range";
        range.setAttribute("list", id);
        range.max = "100";
        range.min = "0";
        range.step = "1";
        range.value = opacity;
        akalinController.append(range);
        if (fallback) {
            range.style.width = "100%";
            range.style.maxWidth = "30em";
        }
        const list = document.createElement("datalist");
        list.id = id;
        const labeledValues = [0, 50, 100];
        for (let v = 0; v <= 100; v += 10) {
            const selected = v === opacity;
            const option = new Option(`${v}%`, v, selected, selected);
            if (selected || labeledValues.includes(v)) {
                option.label = `${v}%`;
            }
            list.appendChild(option);
        }
        akalinController.append(list);

        const elements = allElements.not("#toc,.infoBox,.infotemplatebox").add(allElements.filter("h2").nextAll());
        const others = allElements.filter("#toc,.infoBox,.infotemplatebox");
        elements.each((_, ele) => {
            const $ele = $(ele);
            const oldTransition = $ele.css("transition");
            $ele.css({
                transition: "opacity 233ms ease-in-out",
                opacity: range.value / 100,
            });
            setTimeout(() => {
                $ele.css("transition", oldTransition);
            }, 300);
        });
        others.css("position", "relative").css("z-index", "1");
        $range.on("change input", () => {
            elements.css("opacity", range.value / 100);
            updateMonitor(monitor, range.value, fallback);
        });
    });
}]);
