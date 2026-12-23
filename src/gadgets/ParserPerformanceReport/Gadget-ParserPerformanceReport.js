"use strict";

$(() => {
    const title = wgULS("解析器性能数据", "解析器效能資料");
    const linkId = "t-parser-performance-report";
    const limitLabels = {
        cputime: wgULS("CPU 时间（秒）", "CPU 時間（秒）"),
        walltime: wgULS("实际用时（秒）", "實際用時（秒）"),
        ppvisitednodes: wgULS("预处理器访问的节点数", "前置處理器造訪節點計數"),
        postexpandincludesize: wgULS("展开后嵌入大小（字节）", "展開後的引用大小（位元組）"),
        templateargumentsize: wgULS("模板参数大小（字节）", "模板參數大小（位元組）"),
        expansiondepth: wgULS("最大展开深度", "最高展開深度"),
        expensivefunctioncount: wgULS("高开销解析器函数调用数", "高開銷解析器函數次數"),
        "unstrip-depth": wgULS("Unstrip递归深度", "Unstrip 迴圈深度"),
        "unstrip-size": wgULS("Unstrip展开后的大小（字节）", "Unstrip 傳遞擴充大小（位元組）"),
    };
    const luaLabels = {
        "limitreport-timeusage": wgULS("Lua 用时（秒）", "Lua 用時（秒）"),
        "limitreport-memusage": wgULS("Lua 内存占用（字节）", "Lua 記憶體用量（位元組）"),
    };
    let closeDialog;
    let editorSession = 0;

    const closeReport = () => {
        closeDialog?.();
        closeDialog = undefined;
    };

    const showReport = async (link) => {
        const session = editorSession;
        const require = await mw.loader.using(["vue", "@wikimedia/codex"]);
        // 编辑器可能在模块加载完成之前关闭。
        if (session !== editorSession || !link.isConnected || closeDialog) {
            return;
        }

        const { createApp, h, nextTick, ref } = require("vue");
        const { CdxDialog } = require("@wikimedia/codex");
        const report = mw.config.get("wgPageParseReport");
        const open = ref(true);
        const mount = document.createElement("div");
        document.body.append(mount);

        const format = (value) => {
            if (value === null || value === undefined) {
                return "—";
            }
            if (typeof value === "number") {
                return value.toLocaleString();
            }
            return typeof value === "object" ? JSON.stringify(value) : `${value}`;
        };
        const makeTable = (heading, headers, rows) => h("table", { "class": "wikitable" }, [
            h("caption", heading),
            h("thead", h("tr", headers.map((header) => h("th", { scope: "col" }, header)))),
            h("tbody", rows.map(([label, ...values]) => h("tr", [
                h("th", { scope: "row" }, label),
                ...values.map((value) => h("td", value)),
            ]))),
        ]);
        const metrics = [
            ...Object.entries(report?.limitreport ?? {}).filter(([key]) => key !== "timingprofile").map(([key, value]) => [typeof limitLabels[key] === "string" ? limitLabels[key] : key, value]),
            ...Object.entries(report?.scribunto ?? {}).map(([key, value]) => [typeof luaLabels[key] === "string" ? luaLabels[key] : key, value]),
        ];
        const rows = metrics.map(([label, value]) => [
            label,
            format(value?.value ?? value),
            format(value?.limit),
        ]);
        const profile = (report?.limitreport?.timingprofile ?? []).map((line) => {
            const match = /^(\s*[\d.]+%)\s+([\d.]+)\s+(\d+)\s+(.+)$/.exec(line);
            return match ? [match[4], match[1].trim(), match[2], match[3]] : [line, "—", "—", "—"];
        });

        const app = createApp({
            render: () => h(CdxDialog, {
                title,
                open: open.value,
                closeButtonLabel: wgULS("关闭", "關閉"),
                "onUpdate:open": (value) => {
                    if (!value) {
                        closeReport();
                    }
                },
            }, {
                "default": () => [
                    h("p", wgULS(
                        "此处显示当前网页提供的解析报告，不会主动解析草稿。2010 源码编辑器的整页预览可显示预览稿的报告；2017 源码编辑器和可视化编辑器的弹窗预览不会更新此处数据。",
                        "此處顯示目前網頁提供的解析報告，不會主動解析草稿。2010 原始碼編輯器的整頁預覽可顯示預覽稿的報告；2017 原始碼編輯器和視覺化編輯器的彈出式預覽不會更新此處資料。",
                    )),
                    rows.length > 0
                        ? makeTable(title, [wgULS("项目", "項目"), wgULS("用量", "用量"), wgULS("上限", "上限")], rows)
                        : h("p", wgULS("当前页面没有可用的解析报告。", "目前頁面沒有可用的解析報告。")),
                    profile.length > 0
                        ? makeTable(wgULS("模板展开耗时", "模板展開耗時"), [wgULS("模板", "模板"), wgULS("占比", "佔比"), wgULS("用时（毫秒）", "用時（毫秒）"), wgULS("调用次数", "呼叫次數")], profile)
                        : null,
                ],
            }),
        });
        closeDialog = () => {
            open.value = false;
            void nextTick(() => {
                app.unmount();
                mount.remove();
                link.querySelector("a")?.focus();
            });
        };
        app.mount(mount);
    };

    const syncPortletLink = () => {
        if (document.getElementById(linkId)) {
            return;
        }
        const pageInfo = document.getElementById("t-info");
        const [preferred, fallback] = pageInfo?.closest("#p-cactions") ? ["p-cactions", "p-tb"] : ["p-tb", "p-cactions"];
        const link = mw.util.addPortletLink(preferred, "#", title, linkId)
            ?? mw.util.addPortletLink(fallback, "#", title, linkId);
        if (pageInfo && link && pageInfo.parentElement === link.parentElement) {
            pageInfo.after(link);
        }
        link?.querySelector("a")?.addEventListener("click", async (event) => {
            event.preventDefault();
            try {
                await showReport(link);
            } catch {
                mw.notify(wgULS("无法打开解析器性能数据。", "無法開啟解析器效能資料。"), { type: "error" });
            }
        });
    };

    mw.hook("wikipage.content").add(syncPortletLink);
    mw.hook("ve.activationComplete").add(syncPortletLink);
    mw.hook("ve.deactivationComplete").add(() => {
        editorSession++;
        closeReport();
        syncPortletLink();
    });
    syncPortletLink();
});
