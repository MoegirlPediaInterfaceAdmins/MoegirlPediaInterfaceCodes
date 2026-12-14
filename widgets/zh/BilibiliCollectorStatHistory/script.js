"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base"], async () => {
    await Promise.all([
        new Promise((res, rej) => {
            const script = document.createElement("script");
            script.src = "https://code.bdstatic.com/npm/echarts@5.1.2/dist/echarts.min.js";
            script.integrity = "sha256-TI0rIaxop+pDlHNVI6kDCFvmpxNYUnVH/SMjknZ/W0Y=";
            script.crossOrigin = "anonymous";
            script.async = true;
            script.addEventListener("load", () => res());
            script.addEventListener("error", (ev) => rej(ev));
            document.head.appendChild(script);
        }),
        $.ready,
    ]);
    const container = $("#wgBilibiliCountStatHistoryCollector").empty();
    const echartsInstances = {};
    window.addEventListener("resize", () => {
        setTimeout(() => {
            for (const group in echartsInstances) {
                for (const echartsInstance of echartsInstances[group]) {
                    echartsInstance.resize();
                }
            }
        });
    });
    const map = new Map();
    const observer = new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
            if (isIntersecting) {
                observer.unobserve(target);
                map.get(target).resize();
            }
        }
    });
    const getTotal = (datas) => {
        const total = {};
        if (datas.length === 0) {
            return total;
        }
        const keys = [...new Set(datas.flatMap((data) => Object.keys(data))).values()].sort();
        for (const key of keys) {
            total[key] = datas.reduce((p, c) => p + (c[key] || 0), 0);
        }
        return total;
    };
    const fixZero = (n, l = 2) => {
        let r = `${n}`;
        while (r.length < l) {
            r = `0${r}`;
        }
        return r;
    };
    const onlyDate = (date = new Date()) => `${date.getFullYear()}-${fixZero(date.getMonth() + 1)}-${fixZero(date.getDate())}`;
    const generateEchart = (args) => {
        const { group, title, data, canvasContainer, showAverageMarkLine = false, unit, isDiff = false, needLegend = false, needTotal = false } = args;
        observer.observe(canvasContainer);
        const canvas = document.createElement("div");
        canvas.classList.add("canvas");
        canvasContainer.appendChild(canvas);
        const echartsInstance = echarts.init(canvas);
        if (!Array.isArray(echartsInstances[group])) {
            echartsInstances[group] = [];
        }
        if (needTotal) {
            const total = getTotal(Object.values(data));
            data["总计"] = total;
        }
        echartsInstances[group].push(echartsInstance);
        echartsInstance.setOption({
            animation: false,
            title: {
                text: title,
            },
            tooltip: {
                trigger: "axis",
            },
            legend: !needLegend
                ? undefined
                : {
                    left: title.length * 20,
                    top: "top",
                    width: $(canvasContainer).width() - title.length * 20 - 150,
                },
            grid: {
                left: "14px",
                right: "24px",
                bottom: "45px",
                containLabel: true,
            },
            toolbox: {
                right: "16px",
                feature: {
                    dataZoom: {
                        yAxisIndex: "none",
                    },
                    restore: {},
                    saveAsImage: {},
                    myToolFullscreen: {
                        show: true,
                        title: "全屏显示",
                        icon: "image://data:image/svg+xml;base64,PHN2ZyB2aWV3Qm94PSIxMDIgMTAyIDgyMCA4MjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyIgZmlsbD0iIzY2NjY2NiI+PHBhdGggZD0iTTY0NC45NjY0IDg2MC40NjcyaDIxNS41NTJ2LTIxNS41NTJhMzAuNTY2NCAzMC41NjY0IDAgMCAxIDYxLjA4MTYgMHYyNDYuMTE4NGMwIDE2Ljg5Ni0xMy42NzA0IDMwLjU2NjQtMzAuNTY2NCAzMC41NjY0aC0yNDYuMDY3MmEzMC41NjY0IDMwLjU2NjQgMCAwIDEgMC02MS4xMzI4eiBtLTQ4MS40MzM2LTIxNS41NTJ2MjE1LjU1MmgyMTUuNTUyYTMwLjU2NjQgMzAuNTY2NCAwIDAgMSAwIDYxLjEzMjhIMTMyLjkxNTJBMzAuNTY2NCAzMC41NjY0IDAgMCAxIDEwMi40IDg5MS4wMzM2di0yNDYuMDY3MmEzMC41NjY0IDMwLjU2NjQgMCAwIDEgNjEuMTMyOCAweiBtNjk2LjkzNDQtMjY1Ljg4MTZ2LTIxNS41NTJoLTIxNS41NTJhMzAuNTY2NCAzMC41NjY0IDAgMCAxIDAtNjEuMDgxNmgyNDYuMTE4NGMxNi44OTYgMCAzMC41NjY0IDEzLjY3MDQgMzAuNTY2NCAzMC41NjY0djI0Ni4wNjcyYTMwLjU2NjQgMzAuNTY2NCAwIDAgMS02MS4xMzI4IDB6IG0tNDgxLjQzMzYtMjE1LjU1MmgtMjE1LjU1MnYyMTUuNTUyYTMwLjU2NjQgMzAuNTY2NCAwIDEgMS02MS4wODE2IDBWMTMyLjk2NjRjMC0xNi44OTYgMTMuNjcwNC0zMC41NjY0IDMwLjU2NjQtMzAuNTY2NGgyNDYuMDY3MmEzMC41NjY0IDMwLjU2NjQgMCAxIDEgMCA2MS4xMzI4eiI+PC9wYXRoPjwvc3ZnPg==",
                        onclick: () => {
                            if (canvasContainer.classList.contains("fullscreen")) {
                                canvasContainer.classList.remove("fullscreen");
                                if (echartsInstance._oldGroup && !echartsInstance.group) {
                                    echartsInstance.group = echartsInstance._oldGroup;
                                }
                            } else {
                                canvasContainer.classList.add("fullscreen");
                                if (!echartsInstance._oldGroup && echartsInstance.group) {
                                    echartsInstance._oldGroup = echartsInstance.group;
                                }
                                echartsInstance.group = "";
                            }
                            setTimeout(() => {
                                echartsInstance.resize();
                            }, 16);
                        },
                    },
                },
            },
            dataZoom: [
                {
                    type: "inside",
                    zoomOnMouseWheel: false,
                },
                {
                    type: "slider",
                },
            ],
            xAxis: {
                type: "time",
                axisPointer: isDiff
                    ? {
                        label: {
                            formatter: ({ value }) => onlyDate(new Date(value - 1000)), // 显示上一日
                        },
                    }
                    : {},
            },
            yAxis: {},
            series: Object.entries(data).map(([name, metrics]) => ({
                name,
                type: "line",
                markLine: {
                    precision: 4,
                    data: [
                        showAverageMarkLine === false ? undefined : { name: `${name} - 平均值`, type: "average", label: { position: "insideStartTop", formatter: `${name} - 平均值：{c} ${unit}` } },
                    ].filter((l) => l),
                },
                data: Object.entries(metrics).map(([iso, metric]) => [new Date(iso), +metric]),
            })),
        });
        map.set(canvasContainer, echartsInstance);
        return echartsInstance;
    };
    const data = (await $.get("https://moegirlpedia.annangela.cn/bilibiliCollector/statsHistory")).query.statsHistory;
    const UPCache = {};
    const bilibiliUPTotalFlow = Object.fromEntries(data.map(({ time, stats }) => [time, stats.bilibili?.UP?.total]).filter(([, value]) => typeof value === "number"));
    const bilibiliVideoTotalFlow = Object.fromEntries(data.map(({ time, stats }) => [time, stats.bilibili?.Video?.total]).filter(([, value]) => typeof value === "number"));
    const niconicoVideoTotalFlow = Object.fromEntries(data.map(({ time, stats }) => [time, stats.niconico?.Video?.total]).filter(([, value]) => typeof value === "number"));
    const youtubeVideoTotalFlow = Object.fromEntries(data.map(({ time, stats }) => [time, stats.youtube?.Video?.total]).filter(([, value]) => typeof value === "number"));
    const youtubeChannelTotalFlow = Object.fromEntries(data.map(({ time, stats }) => [time, stats.youtube?.Channel?.total]).filter(([, value]) => typeof value === "number"));
    const nodeFlow = {
        bilibiliUP: {},
        bilibiliVideo: {},
        niconicoVideo: {},
        youtubeVideo: {},
        youtubeChannel: {},
    };
    for (const { time, stats } of data) {
        if (Array.isArray(stats.bilibili?.UP?.top10)) {
            const needGetUpInfo = stats.bilibili.UP.top10.map(([UP]) => UP).filter((UP) => typeof UPCache[UP] !== "string");
            if (needGetUpInfo.length > 0) {
                const UPInfo = await $.get(`https://moegirlpedia.annangela.cn/bilibiliCollector/UP?mid=${encodeURIComponent(needGetUpInfo.join("|"))}`);
                Object.entries(UPInfo.query.users.mid).forEach(([UP, info]) => {
                    UPCache[UP] = info.data.name;
                });
            }
            for (const [UP, value] of stats.bilibili.UP.top10) {
                const key = `B站UP - ${UPCache[UP]}`;
                if (!Reflect.has(nodeFlow.bilibiliUP, key)) {
                    nodeFlow.bilibiliUP[key] = {
                        time: value,
                    };
                } else {
                    nodeFlow.bilibiliUP[key][time] = value;
                }
            }
        }
        if (Array.isArray(stats.bilibili?.UP?.top20)) {
            const needGetUpInfo = stats.bilibili.UP.top20.map(([UP]) => UP).filter((UP) => typeof UPCache[UP] !== "string");
            if (needGetUpInfo.length > 0) {
                const UPInfo = await $.get(`https://moegirlpedia.annangela.cn/bilibiliCollector/UP?mid=${encodeURIComponent(needGetUpInfo.join("|"))}`);
                Object.entries(UPInfo.query.users.mid).forEach(([UP, info]) => {
                    UPCache[UP] = info.data.name;
                });
            }
            for (const [UP, value] of stats.bilibili.UP.top20) {
                const key = `B站UP - ${UPCache[UP]}`;
                if (!Reflect.has(nodeFlow.bilibiliUP, key)) {
                    nodeFlow.bilibiliUP[key] = {
                        time: value,
                    };
                } else {
                    nodeFlow.bilibiliUP[key][time] = value;
                }
            }
        }
        if (Array.isArray(stats.bilibili?.Video?.top20)) {
            for (const [id, value] of stats.bilibili.Video.top20) {
                const key = `B站视频 - ${id}`;
                if (!Reflect.has(nodeFlow.bilibiliVideo, key)) {
                    nodeFlow.bilibiliVideo[key] = {
                        time: value,
                    };
                } else {
                    nodeFlow.bilibiliVideo[key][time] = value;
                }
            }
        }
        if (Array.isArray(stats.niconico?.Video?.top20)) {
            for (const [id, value] of stats.niconico.Video.top20) {
                const key = `N站视频 - ${id}`;
                if (!Reflect.has(nodeFlow.niconicoVideo, key)) {
                    nodeFlow.niconicoVideo[key] = {
                        time: value,
                    };
                } else {
                    nodeFlow.niconicoVideo[key][time] = value;
                }
            }
        }
        if (Array.isArray(stats.youtube?.Video?.top20)) {
            for (const [id, value] of stats.youtube.Video.top20) {
                const key = `Y站视频 - ${id}`;
                if (!Reflect.has(nodeFlow.youtubeVideo, key)) {
                    nodeFlow.youtubeVideo[key] = {
                        time: value,
                    };
                } else {
                    nodeFlow.youtubeVideo[key][time] = value;
                }
            }
        }
        if (Array.isArray(stats.youtube?.Channel?.top20)) {
            for (const [id, value] of stats.youtube.Channel.top20) {
                const key = `Y站频道 - ${id}`;
                if (!Reflect.has(nodeFlow.youtubeChannel, key)) {
                    nodeFlow.youtubeChannel[key] = {
                        time: value,
                    };
                } else {
                    nodeFlow.youtubeChannel[key][time] = value;
                }
            }
        }
    }
    const getGrowupFlow = (flow) => {
        const list = Object.entries(flow);
        const result = {};
        let lastTimestamp, lastValue;
        for (const [date, value] of list) {
            const timestamp = new Date(date).getTime();
            if (timestamp - lastTimestamp < 86401000) {
                result[date] = value - lastValue;
            }
            lastTimestamp = timestamp, lastValue = value;
        }
        return result;
    };
    const baseCanvasContainer = document.createElement("div");
    baseCanvasContainer.classList.add("canvasContainer");
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "total",
            title: "各类数据总和",
            data: {
                B站UP: bilibiliUPTotalFlow,
                B站视频: bilibiliVideoTotalFlow,
                N站视频: niconicoVideoTotalFlow,
                Y站视频: youtubeVideoTotalFlow,
                Y站频道: youtubeChannelTotalFlow,
            },
            canvasContainer,
            unit: "次",
            needLegend: true,
        });
    }
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "total",
            title: "各类数据总和日增长量",
            data: {
                B站UP: getGrowupFlow(bilibiliUPTotalFlow),
                B站视频: getGrowupFlow(bilibiliVideoTotalFlow),
                N站视频: getGrowupFlow(niconicoVideoTotalFlow),
                Y站视频: getGrowupFlow(youtubeVideoTotalFlow),
                Y站频道: getGrowupFlow(youtubeChannelTotalFlow),
            },
            canvasContainer,
            showAverageMarkLine: true,
            unit: "次/天",
            isDiff: true,
            needLegend: true,
            needTotal: true,
        });
    }
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "bilibiliUP",
            title: "B站UP前10名/前20名",
            data: nodeFlow.bilibiliUP,
            canvasContainer,
            unit: "次",
        });
    }
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "bilibiliUP",
            title: "B站UP前10名/前20名日增长量",
            data: Object.fromEntries(Object.entries(nodeFlow.bilibiliUP).map(([n, f]) => [n, getGrowupFlow(f)])),
            canvasContainer,
            unit: "次/天",
            isDiff: true,
        });
    }
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "bilibiliVideo",
            title: "B站视频前20名",
            data: nodeFlow.bilibiliVideo,
            canvasContainer,
            unit: "次",
        });
    }
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "bilibiliVideo",
            title: "B站视频前20名日增长量",
            data: Object.fromEntries(Object.entries(nodeFlow.bilibiliVideo).map(([n, f]) => [n, getGrowupFlow(f)])),
            canvasContainer,
            unit: "次/天",
            isDiff: true,
        });
    }
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "niconicoVideo",
            title: "N站视频前20名",
            data: nodeFlow.niconicoVideo,
            canvasContainer,
            unit: "次",
        });
    }
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "niconicoVideo",
            title: "N站视频前20名日增长量",
            data: Object.fromEntries(Object.entries(nodeFlow.niconicoVideo).map(([n, f]) => [n, getGrowupFlow(f)])),
            canvasContainer,
            unit: "次/天",
            isDiff: true,
        });
    }
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "youtubeVideo",
            title: "Y站视频前20名",
            data: nodeFlow.youtubeVideo,
            canvasContainer,
            unit: "次",
        });
    }
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "youtubeVideo",
            title: "Y站视频前20名日增长量",
            data: Object.fromEntries(Object.entries(nodeFlow.youtubeVideo).map(([n, f]) => [n, getGrowupFlow(f)])),
            canvasContainer,
            unit: "次/天",
            isDiff: true,
        });
    }
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "youtubeChannel",
            title: "Y站频道前20名",
            data: nodeFlow.youtubeChannel,
            canvasContainer,
            unit: "次",
        });
    }
    {
        const canvasContainer = baseCanvasContainer.cloneNode(true);
        container.append(canvasContainer);
        generateEchart({
            group: "youtubeChannel",
            title: "Y站频道前20名日增长量",
            data: Object.fromEntries(Object.entries(nodeFlow.youtubeChannel).map(([n, f]) => [n, getGrowupFlow(f)])),
            canvasContainer,
            unit: "次/天",
            isDiff: true,
        });
    }
    Object.values(echartsInstances).forEach((arr) => {
        echarts.connect(arr);
    });
}]);
