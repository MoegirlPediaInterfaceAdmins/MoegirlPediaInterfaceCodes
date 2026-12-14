"use strict";
window.RLQ ||= [];
window.RLQ.push([["mediawiki.base", "moment", "oojs-ui", "jquery"], async () => {
    const MAX_LENGTH_PER_REQUEST = 19;
    const DEBUGMODE = mw.config.get("wgUserId") === 69859;
    /**
     * @typedef { "name" | "face_url" | "follower" | "following" | "video_count" } dataType
     */
    /**
     * @typedef { Record<dataType, HTMLElement[]> } nodesCollection
     */
    /**
     * @type { dataType[] }
     */
    const typelist = [
        "name",
        "face_url",
        "follower",
        "following",
        "video_count",
    ];
    const formats = ["toFixed", "plain", "separate"];
    /**
     * @type { Record<string, nodesCollection> }
     */
    const map = {};
    /**
     * @returns { HTMLElement[] }
     */
    const getNodes = () => [...document.querySelectorAll(".bilibiliUP")];
    /**
     * @param { { type: "network", information: Response } | { type: "networkException", information: DOMException } | { type: "error", information: Error } } error
     */
    const sendError = (error) => {
        console.error("widget:BilibiliUP", error.type, "occurred:", error.information);
        const nodes = getNodes();
        for (const node of nodes) {
            node.textContent = `BilibiliUP ${wgUVS("运行错误", "執行錯誤")}`;
        }
        if (error.type === "network" && error.information.status === 429) {
            nodes[0].textContent += [
                wgUVS(
                    /* BilibiliUP 运行错误 */"：非常抱歉，但由于过多的请求，现已触发数据统计服务器的临时封禁措施。",
                    /* BilibiliUP 執行錯誤 */"：非常抱歉，但由於過多的請求，現已觸發資料統計伺服器的臨時封鎖措施。",
                ),
                wgUVS(
                    "这可能是因为您短时间内打开了多个页面进而产生大量请求导致的，请等待1分钟后刷新本页面，并建议您打开相关数据统计页面时每次间隔1分钟，感谢您的合作！",
                    "這可能是因為您短時間內打開了多個頁面進而產生大量請求導致的，請等待1分鐘後重新整理本頁面，並建議您開啟相關資料統計頁面時每次間隔1分鐘，感謝您的合作！",
                ),
            ].join("\n");
            return;
        }
        nodes[0].textContent += "：";
        if (error.type === "networkException") {
            switch (error.information.name) {
                case "NetworkError": {
                    nodes[0].textContent += wgUVS("发生网络错误，请检查你的网络。");
                    return;
                }
                case "AbortError":
                case "TimeoutError": {
                    nodes[0].textContent += wgUVS("请求超时，请检查你的网络，或等待一段时间后再试。");
                    return;
                }
                default: {
                    nodes[0].textContent += `发生网络错误：${error.information.name} - ${error.information.message}`;
                    return;
                }
            }
        }
        const reason = {
            type: error.type,
        };
        if (error.type === "network") {
            reason.information = {
                status: error.information.status,
                statusText: error.information.statusText,
            };
        } else {
            reason.information = {
                name: error.information.name,
                message: error.information.message,
            };
            if (error.information.stack) {
                reason.information.stack = error.information.stack.split("\n")[1];
            }
        }
        for (const [k, v] of Object.entries(reason)) {
            nodes[0].textContent += `\n${k}: ${JSON.stringify(v, undefined, 4)}`;
        }
    };
    /**
     * @param {HTMLElement} node
     * @param {...(string | HTMLElement)} msg
     */
    const setErrorMsg = (node, ...msg) => {
        node.innerText = "";
        node.append(...msg);
        node.style.fontStyle = "italic";
    };
    /**
     * @param { URL | RequestInfo } input
     * @param { RequestInit & { timeout?: number }} [init]
     */
    const ajax = async (input, init) => {
        const timeout = Number.isSafeInteger(init?.timeout) && init.timeout > 0 ? init.timeout : 60000;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeout);
        const response = await fetch(input, {
            ...init ? init : {},
            signal: controller.signal,
        }).catch((e) => e instanceof DOMException ? e : new DOMException(JSON.stringify(e, null, 4), "UnknownError"));
        clearTimeout(timeoutId);
        return response;
    };
    for (const ele of getNodes()) {
        /**
         * @type { dataType | undefined }
         */
        let type = ele.dataset.type;
        const { id, onlyTime } = ele.dataset;
        if (!/^\d+$/.test(id) || isNaN(+id)) {
            setErrorMsg(ele, wgUVS("(参数 id 错误)", "(引數 id 錯誤)"));
            continue;
        }
        if (!typelist.includes(type)) {
            if (typeof onlyTime === "string" && onlyTime.length > 0) {
                type = typelist[0];
            } else {
                setErrorMsg(ele, wgUVS("(参数 type 错误)", "(引數 type 錯誤)"));
                continue;
            }
        }
        if (!$.isPlainObject(map[id])) {
            map[id] = {};
        }
        if (!Array.isArray(map[id][type])) {
            map[id][type] = [];
        }
        map[id][type].push(ele);
        ele.innerText = "加载中……";
    }
    const mids = Object.keys(map);
    try {
        for (let i = 0, l = Math.floor(mids.length / MAX_LENGTH_PER_REQUEST) + 1; i < l; i++) {
            const midset = mids.slice(i * MAX_LENGTH_PER_REQUEST, i * MAX_LENGTH_PER_REQUEST + MAX_LENGTH_PER_REQUEST);
            if (midset.length === 0) {
                continue;
            }
            const url = new URL("https://moegirlpedia.annangela.cn/bilibiliCollector/UP");
            url.searchParams.set("mid", midset.join("|"));
            const response = await ajax(url, {
                method: "GET",
            });
            if (response instanceof DOMException) {
                sendError({
                    type: "networkException",
                    information: response,
                });
                throw false;
            }
            if (!response.ok) {
                sendError({
                    type: "network",
                    information: response,
                });
                throw false;
            }
            const { query: { code, message, status, users }, requestId } = await response.json();
            console.info("Widget:BilibiliUP", "requestId", requestId);
            if (code !== 0) {
                console.info("Widget:BilibiliUP", `mid${midset.join("|")}`, code, message);
            }
            for (const mid of midset) {
                const data = code === 0 ? users?.mid?.[mid] : null;
                for (const [type, nodes] of Object.entries(map[mid])) {
                    for (const node of nodes) {
                        if (data?.code !== 0 || data.error) {
                            setErrorMsg(node, `(${wgUVS("请求数据出错", "請求資料出錯")}${requestId ? `，requestId ${requestId}` : ""})`);
                            if (DEBUGMODE) {
                                node.title = `onlineResult[mid${mid}]:\n${JSON.stringify(data, undefined, 4)}`;
                            }
                            continue;
                        }
                        const { onlyTime, dateFormat } = node.dataset;
                        const value = onlyTime ? data.time : data.data?.[type];
                        if (!["string", "number"].includes(typeof value) || value === "") {
                            setErrorMsg(node, `(mid${mid}[${type}] ${wgUVS("无数据", "無資料")}${requestId ? `，requestId ${requestId}` : ""})`);
                            continue;
                        }
                        if (onlyTime) {
                            node.innerText = moment(/^\d{12,}$/.test(value) ? +value : value).format(dateFormat || "LLL");
                            continue;
                        }
                        if (type === "face_url") {
                            const image = document.createElement("img");
                            image.referrerPolicy = "no-referrer";
                            try {
                                const url = new URL(value, document.baseURI);
                                if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
                                    throw new TypeError();
                                }
                                image.src = url.href;
                            } catch {
                                setErrorMsg(node, wgUVS("(头像地址错误)", "(頭像地址錯誤)"));
                                continue;
                            }
                            image.style.height = "auto";
                            image.style.width = "150px";
                            try {
                                const style = Object.fromEntries(node.dataset.imgStyle.split(/\s*,\s*/).map((s) => [s.split(/\s*:\s*/)[0].trim().toLowerCase(), s.split(/\s*:\s*/).slice(1).join(":").trim()]));
                                if (/^[1-9]\d+(?:\.\d+)?$/.test(style.height)) {
                                    image.style.height = `${style.height}px`;
                                }
                                if (/^[1-9]\d+(?:\.\d+)?$/.test(style.width)) {
                                    image.style.width = `${style.width}px`;
                                } else if (image.style.height === "auto") {
                                    image.style.width = "150px";
                                }
                                if (style.link.length > 0) {
                                    image.style.cursor = "pointer";
                                    image.title = `点击前往UP【${data.data.name}】（${mid}）的B站空间`;
                                    image.addEventListener("click", () => {
                                        window.open(`https://space.bilibili.com/${mid}`, "_blank", "noopener,noreferrer")?.focus?.();
                                    }, {
                                        passive: true,
                                    });
                                }
                            } catch { }
                            node.innerHTML = "";
                            node.append(image);
                            continue;
                        }
                        let format = node.dataset.format;
                        let result;
                        if (!formats.includes(format)) {
                            format = "toFixed";
                        }
                        if (!/^[1-9]\d+(?:\.\d+)?$/.test(value)) {
                            format = "plain";
                        }
                        let decimalLength = parseInt(node.dataset.decimalLength);
                        if (!Number.isInteger(decimalLength) || decimalLength < 1 || decimalLength > 100) {
                            decimalLength = 2;
                        }
                        switch (format) {
                            case "toFixed": {
                                if (!/\D/.test(`${value}`) && value > 10000) {
                                    result = `${(value / 10000).toFixed(decimalLength)}${wgUVS("万", "萬")}`;
                                } else {
                                    result = value;
                                }
                                break;
                            }
                            case "plain": {
                                result = value;
                                break;
                            }
                            case "separate": {
                                result = `${value}`.split("").reverse().map((digit, index) => index > 0 && index % 3 === 0 ? `${digit},` : digit).reverse().join("");
                                break;
                            }
                        }
                        node.innerText = result;
                        if (DEBUGMODE) {
                            node.title = `onlineResult[mid${mid}]:\n${JSON.stringify(data, undefined, 4)}`;
                        }
                        if (status !== "ok") {
                            node.style.textDecoration = "underline";
                            if (!DEBUGMODE) {
                                node.title = `${wgUVS("无法获取最新数据", "無法獲取最新資料")}：${status} - ${message}`;
                            }
                        }
                    }
                }
            }
        }
    } catch (e) {
        if (e !== false) {
            sendError({
                type: "error",
                information: e,
            });
        }
    }
}]);
