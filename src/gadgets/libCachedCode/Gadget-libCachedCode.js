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
    // 定期复检的记录过期后仍可在 CDN 故障时回退，不使用存储层的自动过期。
    const revalidatedStorage = new LocalObjectStorage("AnnTools-libCachedCode-revalidate");
    const pending = new Map();
    const fetchCode = async (url, timeoutMs, revalidate) => {
        // 只取消还未注入的下载，不能对已经插入页面的脚本强行切源。
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(url, { signal: controller.signal, ...revalidate ? { cache: "no-cache" } : {} });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${url}`);
            }
            return await response.text();
        } finally {
            clearTimeout(timeout);
        }
    };
    const getCachedCode = (url, timeoutMs = 8000, { revalidateAfterMs } = {}) => {
        // 不读取旧版可能把 HTTP 错误响应写进去的缓存，只迁移 v2。
        const key = `AnnTools-libCachedCode:v2:${url}`;
        const revalidate = revalidateAfterMs !== undefined;
        const { code, fetchedAt } = (revalidate ? revalidatedStorage : localObjectStorage).getItem(key) || {};
        const now = Date.now();
        if (typeof code === "string") {
            if (!revalidate) {
                localObjectStorage.setItem(key, { code });
                return Promise.resolve(code);
            }
            if (Number.isFinite(fetchedAt) && fetchedAt <= now && now - fetchedAt < revalidateAfterMs) {
                return Promise.resolve(code);
            }
        }
        const pendingKey = revalidate ? `revalidate:${key}` : key;
        if (pending.has(pendingKey)) {
            return pending.get(pendingKey);
        }
        const request = (async () => {
            try {
                const downloaded = await fetchCode(url, timeoutMs, revalidate);
                if (revalidate) {
                    if (!downloaded.trim()) {
                        throw new Error(`Empty response: ${url}`);
                    }
                    revalidatedStorage.setItem(key, { code: downloaded, fetchedAt: Date.now() });
                } else {
                    localObjectStorage.setItem(key, { code: downloaded });
                }
                return downloaded;
            } catch (error) {
                if (revalidate) {
                    // 旧格式没有下载时间；仅在刷新失败时使用，不写回或续期。
                    const fallback = code ?? localObjectStorage.getItem(key)?.code;
                    if (typeof fallback === "string") {
                        return fallback;
                    }
                }
                throw error;
            } finally {
                pending.delete(pendingKey);
            }
        })();
        pending.set(pendingKey, request);
        return request;
    };
    const getCachedCodeUrl = async (url, timeoutMs, options) => codeToUrl(await getCachedCode(url, timeoutMs, options));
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
    const injectCachedCode = async (url, _type, timeoutMs, options) => {
        const type = _type.toLowerCase();
        if (["script", "javascript", "js"].includes(type)) {
            const scriptUrl = await getCachedCodeUrl(url, timeoutMs, options);
            try {
                await loadScript(scriptUrl);
            } finally {
                URL.revokeObjectURL(scriptUrl);
            }
            return;
        }
        if (["css", "style"].includes(type)) {
            mw.loader.addStyleTag(await getCachedCode(url, timeoutMs, options));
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
