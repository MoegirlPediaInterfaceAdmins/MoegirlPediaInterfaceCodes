"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    const updateMonitor = (monitor, value) => {
        const text = String(value);
        const padding = document.createElement("span");
        padding.setAttribute("aria-hidden", "true");
        padding.style.visibility = "hidden";
        padding.textContent = "0".repeat(Math.max(0, 3 - text.length));
        monitor.replaceChildren("亮度：", padding, `${text}%`);
    };
    const controls = [];
    $(".HighBrightnessMod").each((_, ele) => {
        const $ele = $(ele);
        const { dataset: { color, minimumBrightness, selector } } = ele;
        if (!selector && !color || selector && color) {
            return $ele.css("font-style", "italic").text("color 参数和 selector参数只能任选其一，请检查");
        }
        if (selector) {
            try {
                document.querySelector(selector);
            } catch {
                return $ele.css("font-style", "italic").text("selector 参数不合法，请检查");
            }
        }
        if (color && !CSS.supports("color", color)) {
            return $ele.css("font-style", "italic").text("color 参数不合法，请检查");
        }
        if (minimumBrightness && !/^[1-9]?\d%$|^0?\.[1-9]?\d$|^0$/.test(minimumBrightness)) {
            return $ele.css("font-style", "italic").text("minBrightness 参数不合法，请检查");
        }
        const minBrightness = !minimumBrightness ? 60 : minimumBrightness.endsWith("%") ? parseInt(minimumBrightness, 10) : Math.round(Number(minimumBrightness) * 100);
        const monitor = document.createElement("span");
        updateMonitor(monitor, 100);
        $ele.append(monitor);
        const range = document.createElement("input");
        const $range = $(range);
        range.type = "range";
        range.max = "100";
        range.min = `${minBrightness}`;
        range.step = "1";
        range.value = "100";
        range.style.width = "100%";
        range.style.maxWidth = "10em";
        $ele.prepend(range);
        controls.push({ selector, color, range, monitor });
        $range.on("change input", () => {
            const target = selector || `[style*="color: ${CSS.escape(color)}"], [style*="color:${CSS.escape(color)}"]`;
            $(".mw-parser-output").find(document.querySelectorAll(target)).css("filter", `brightness(${range.value}%)`);
            for (const control of controls) {
                if (control.selector === selector && control.color === color) {
                    control.range.value = range.value;
                    updateMonitor(control.monitor, range.value);
                }
            }
        });
    });
}]);
