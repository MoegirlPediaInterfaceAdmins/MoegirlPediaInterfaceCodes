"use strict";

const applyTableColors = () => {
    const colors = ["border", "header", "body", "dborder", "dheader", "dbody"];
    const hexColor = /^(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i;
    const settings = new Map();
    for (const marker of document.querySelectorAll(".widget-table-color[data-table-color-name]")) {
        const name = marker.dataset.tableColorName.replace(/[^0-9a-z-]/gi, "");
        if (!name) {
            continue;
        }
        const group = settings.get(name) || {};
        for (const key of colors) {
            const value = (marker.getAttribute(`data-${key}`) || "").trim().replace(/^#/, "");
            if (hexColor.test(value)) {
                group[key] = `#${value}`;
            }
        }
        settings.set(name, group);
    }
    for (const [name, group] of settings) {
        for (const table of document.getElementsByClassName(`wikitable-${name}`)) {
            table.classList.add("widget-table-color-target");
            for (const [key, color] of Object.entries(group)) {
                table.classList.add(`widget-table-color-${key}`);
                table.style.setProperty(`--widget-table-color-${key}`, color);
            }
        }
    }
};

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", applyTableColors, { once: true });
} else {
    applyTableColors();
}
