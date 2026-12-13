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
    const getCachedCode = async (url) => {
        // 读写必须使用同一个键，否则缓存永不命中（此前读 getItem(url)、写 setItem(前缀 + url)，
        // 键名不一致导致 30 天缓存实际从未生效，每次都重新从 CDN 拉取）
        // 不读取旧版可能把 HTTP 错误响应写进去的缓存。
        const key = `AnnTools-libCachedCode:v2:${url}`;
        let { code } = localObjectStorage.getItem(key) || {}; // 读取缓存
        if (typeof code !== "string") { // 如无则获取数据
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${url}`);
            }
            code = await response.text();
        }
        localObjectStorage.setItem(key, { code }); // 设置缓存
        return code;
    };
    const getCachedCodeUrl = async (url) => codeToUrl(await getCachedCode(url));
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
        const { host, pathname } = new URL(primary);
        return [primary, ...["cdn.jsdelivr.net", "fastly.jsdelivr.net", "testingcf.jsdelivr.net"]
            .filter((mirror) => mirror !== host)
            .map((mirror) => `https://${mirror}${pathname}`)];
    };
    // 只在一次加载明确失败后试下一源，不并行注入同一脚本。
    const loadFirst = async (urls, load) => {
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
    const injectCachedCode = async (url, _type) => {
        const type = _type.toLowerCase();
        if (["script", "javascript", "js"].includes(type)) {
            const scriptUrl = await getCachedCodeUrl(url);
            try {
                await loadScript(scriptUrl);
            } finally {
                URL.revokeObjectURL(scriptUrl);
            }
            return;
        }
        if (["css", "style"].includes(type)) {
            mw.loader.addStyleTag(await getCachedCode(url));
            return;
        }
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
