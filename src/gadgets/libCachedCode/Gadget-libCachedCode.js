"use strict";
(() => {
    const localObjectStorage = new LocalObjectStorage("AnnTools-libCachedCode", { expires: [30, "days"] });
    for (const i of Object.keys(localStorage)) { // 移除旧版本缓存
        if (i.startsWith("AnnTools-libCachedCode")) {
            localStorage.removeItem(i);
        }
    }
    const codeToUrl = (code) => {
        const blob = new Blob([code], { type: "text/plain" });
        return URL.createObjectURL(blob);
    };
    const pending = new Map();
    const fetchCode = async (url, key, timeoutMs) => {
        // 只取消还未注入的下载，不能对已经插入页面的脚本强行切源。
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${url}`);
            }
            const code = await response.text();
            localObjectStorage.setItem(key, { code });
            return code;
        } finally {
            clearTimeout(timeout);
        }
    };
    const getCachedCode = async (url, timeoutMs = 8000) => {
        // 读写必须使用同一个键，否则缓存永不命中（此前读 getItem(url)、写 setItem(前缀 + url)，
        // 键名不一致导致 30 天缓存实际从未生效，每次都重新从 CDN 拉取）
        // 不读取旧版可能把 HTTP 错误响应写进去的缓存。
        const key = `AnnTools-libCachedCode:v2:${url}`;
        const { code } = localObjectStorage.getItem(key) || {};
        if (typeof code === "string") {
            localObjectStorage.setItem(key, { code });
            return code;
        }
        if (pending.has(key)) {
            return pending.get(key);
        }
        const request = fetchCode(url, key, timeoutMs);
        pending.set(key, request);
        try {
            return await request;
        } finally {
            pending.delete(key);
        }
    };
    const getCachedCodeUrl = async (url, timeoutMs) => codeToUrl(await getCachedCode(url, timeoutMs));
    const loadScript = (url, type = "text/javascript") => new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.type = type;
        script.src = url;
        script.addEventListener("load", () => resolve(), { once: true });
        script.addEventListener("error", () => {
            script.remove();
            reject(new Error(`Failed to load script: ${url}`));
        }, { once: true });
        document.head.append(script);
    });
    const jsDelivrURLs = (primary) => {
        const { host, pathname, search, hash } = new URL(primary);
        return [primary, ...["cdn.jsdelivr.net", "fastly.jsdelivr.net", "testingcf.jsdelivr.net"]
            .filter((mirror) => mirror !== host)
            .map((mirror) => `https://${mirror}${pathname}${search}${hash}`)];
    };
    const injectCachedCode = async (url, _type, timeoutMs) => {
        const type = _type.toLowerCase();
        if (["script", "javascript", "js"].includes(type)) {
            const scriptUrl = await getCachedCodeUrl(url, timeoutMs);
            try {
                await loadScript(scriptUrl);
            } finally {
                URL.revokeObjectURL(scriptUrl);
            }
            return;
        }
        if (["css", "style"].includes(type)) {
            mw.loader.addStyleTag(await getCachedCode(url, timeoutMs));
            return;
        }
    };
    // 只在一次加载明确失败后试下一源，不并行注入同一脚本。
    const loadFirst = async (urls, load = (url) => injectCachedCode(url, "script")) => {
        let lastError;
        for (const url of urls) {
            try {
                return await load(url);
            } catch (error) {
                lastError = error;
            }
        }
        throw lastError ?? new Error("No CDN sources configured");
    };
    const batchInjectCachedCode = (urls, type) => Promise.all(urls.map((url) => injectCachedCode(url, type)));
    window.libCachedCode = {
        getCachedCode,
        getCachedCodeUrl,
        injectCachedCode,
        batchInjectCachedCode,
        jsDelivrURLs,
        loadFirst,
        loadScript,
    };
})();
