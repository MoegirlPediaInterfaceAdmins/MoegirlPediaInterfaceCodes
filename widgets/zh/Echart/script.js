"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    const app = $(".echart-app");
    if (!app[0]) {
        return;
    }
    const scripts = {
        debug: "https://npm.elemecdn.com/echarts@5/dist/echarts.js",
        min: "https://npm.elemecdn.com/echarts@5/dist/echarts.min.js",
    };
    const needDebug = $('.echart-app[data-debug="true"]').length > 0;
    const script = document.createElement("script");
    script.src = scripts[needDebug ? "debug" : "min"];
    script.addEventListener("load", () => {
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
                // 时间轴和响应式图表还可以在分段配置中单独定义提示框。
                const options = Array.isArray(data.options) ? data.options : [];
                const media = Array.isArray(data.media) ? data.media.map((item) => item?.option) : [];
                for (const config of [data, data.baseOption, ...options, ...media]) {
                    const tooltip = config?.tooltip;
                    for (const item of Array.isArray(tooltip) ? tooltip : [tooltip]) {
                        if ($.isPlainObject(item)) {
                            item.renderMode = "richText";
                        }
                    }
                }
                const chartNode = self.find(".echart-main");
                const requestedWidth = Number.parseInt(ele.dataset.width, 10);
                const requestedHeight = Number.parseInt(ele.dataset.height, 10);
                const width = requestedWidth > 160 ? Math.min(requestedWidth, 4096) : 1200;
                const height = requestedHeight > 90 ? Math.min(requestedHeight, 4096) : 675;
                chartNode.width(width).height(height);
                echarts.init(chartNode[0]).setOption(data);
            } catch (e) {
                self.text(`${e}\n${e.stack.split("\n").slice(1).join("\n")}`);
            }
        });
    });
    document.body.append(script);
}]);
