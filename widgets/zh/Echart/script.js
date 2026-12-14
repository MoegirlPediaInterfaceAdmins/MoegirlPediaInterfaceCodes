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
                const data = JSON.parse(self.find(".echart-data").text());
                if ($.isPlainObject(data.tooltip)) {
                    data.tooltip.renderMode = "richText";
                }
                const chartNode = self.find(".echart-main");
                const requestedWidth = Number.parseInt(ele.dataset.width, 10);
                const requestedHeight = Number.parseInt(ele.dataset.height, 10);
                const width = requestedWidth > 160 ? requestedWidth : 1200;
                const height = requestedHeight > 90 ? requestedHeight : 675;
                chartNode.width(width).height(height);
                echarts.init(chartNode[0]).setOption(data);
            } catch (e) {
                self.text(`${e}\n${e.stack.split("\n").slice(1).join("\n")}`);
            }
        });
    });
    document.body.append(script);
}]);
