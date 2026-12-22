"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "ext.gadget.libCachedCode"], async () => {
    const optionList = (value) => Array.isArray(value) ? value : [value];

    const normalizeChartLink = (option, field) => {
        if (!option || !Object.hasOwn(option, field)) {
            return;
        }
        const value = option[field];
        if (typeof value === "string" && value.trim()) {
            try {
                const url = new URL(value, document.baseURI);
                if (url.protocol === "https:" || url.protocol === "http:") {
                    option[field] = url.href;
                    return;
                }
            } catch {
                // A broken optional link must not prevent the chart from drawing.
            }
        }
        // Use an explicit empty value so a timeline change cannot retain an earlier link.
        option[field] = "";
    };

    const escapeChartLabel = (value) => typeof value === "string"
        ? value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
        : "";

    const sanitizeChartOption = (config) => {
        for (const tooltip of optionList(config?.tooltip)) {
            if ($.isPlainObject(tooltip)) {
                tooltip.renderMode = "richText";
            }
        }
        for (const title of optionList(config?.title)) {
            normalizeChartLink(title, "link");
            normalizeChartLink(title, "sublink");
        }
        // Timeline and responsive overrides can supply data without repeating the series type.
        for (const series of optionList(config?.series)) {
            const levels = [series?.data];
            while (levels.length) {
                const items = levels.pop();
                if (!Array.isArray(items)) {
                    continue;
                }
                for (const item of items) {
                    if ($.isPlainObject(item)) {
                        normalizeChartLink(item, "link");
                        if (Array.isArray(item.children)) {
                            levels.push(item.children);
                        }
                    }
                }
            }
        }
        for (const toolbox of optionList(config?.toolbox)) {
            const dataView = toolbox?.feature?.dataView;
            if (!$.isPlainObject(dataView)) {
                continue;
            }
            // ECharts inserts these labels into its data-view panel as HTML.
            if (Object.hasOwn(dataView, "title")) {
                dataView.title = escapeChartLabel(dataView.title);
            }
            if (Array.isArray(dataView.lang)) {
                dataView.lang = dataView.lang.map(escapeChartLabel);
            } else if (Object.hasOwn(dataView, "lang")) {
                Reflect.deleteProperty(dataView, "lang");
            }
        }
    };

    const app = $(".echart-app");
    if (!app[0]) {
        return;
    }
    const needDebug = $('.echart-app[data-debug="true"]').length > 0;
    const file = needDebug ? "echarts.js" : "echarts.min.js";
    const sources = [
        `https://unpkg.byted-static.com/echarts/6.1.0/dist/${file}`,
        `https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/${file}`,
    ];
    const integrity = needDebug
        ? "sha256-yBI02W5GZFKiTk1VCzprJ0BYTAc1cYuaWfdeQ/8u4E0="
        : "sha256-tmslrrTfhOMxmdwhaUAU0zbSIsvZ3rDlp8FL1qoND9A=";
    try {
        await libCachedCode.loadFirst(sources, (url) => libCachedCode.injectVerifiedScript(url, integrity, 15000, {
            revalidateAfterMs: 30 * 24 * 60 * 60 * 1000,
        }));
    } catch (error) {
        console.error("[Widget-Echart] Failed to load ECharts", error);
        return;
    }
    const themeClasses = document.documentElement.classList;
    const prefersDark = themeClasses.contains("dark")
        || themeClasses.contains("skin-theme-clientpref-night")
        || themeClasses.contains("skin-theme-clientpref-os") && window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    app.each((_, ele) => {
        const self = $(ele);
        try {
            const source = self.find(".echart-data").text();
            if (source.length > 1048576) {
                throw new RangeError("ECharts configuration exceeds 1 Mi characters");
            }
            const data = JSON.parse(source);
            if (!$.isPlainObject(data)) {
                throw new TypeError("ECharts configuration must be an object");
            }
            // 时间轴和响应式图表也可以在分段配置中定义这些选项。
            const options = Array.isArray(data.options) ? data.options : [];
            const media = Array.isArray(data.media) ? data.media.map((item) => item?.option) : [];
            const configurations = [data, data.baseOption, ...options, ...media];
            for (const config of configurations) {
                sanitizeChartOption(config);
            }
            const chartNode = self.find(".echart-main");
            const requestedWidth = Number.parseInt(ele.dataset.width, 10);
            const requestedHeight = Number.parseInt(ele.dataset.height, 10);
            const width = requestedWidth > 160 ? Math.min(requestedWidth, 4096) : 1200;
            const height = requestedHeight > 90 ? Math.min(requestedHeight, 4096) : 675;
            chartNode.width(width).height(height);
            // A fixed background or explicit darkMode belongs to the template author.
            const darkMode = data.baseOption?.darkMode ?? data.darkMode;
            const hasFixedBackground = configurations.some((config) => ![null, undefined, "transparent"].includes(config?.backgroundColor));
            const useDarkTheme = darkMode === true || darkMode !== false && prefersDark && !hasFixedBackground;
            // ECharts recreates its option model on setTheme, resetting interactive state.
            echarts.init(chartNode[0], useDarkTheme ? "dark" : undefined).setOption(data);
        } catch (e) {
            self.text(`${e}\n${e.stack.split("\n").slice(1).join("\n")}`);
        }
    });
}]);
