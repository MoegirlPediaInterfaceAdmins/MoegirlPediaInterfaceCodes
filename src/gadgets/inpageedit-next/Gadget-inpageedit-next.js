"use strict";

(async () => {
    const isLoadedV2 = mw.loader.getState("ext.gadget.InPageEdit-v2") === "ready" || window.InPageEdit?.__loaded === true;
    if (isLoadedV2) {
        mw.notify("无法同时安装 InPageEdit v2 和 InPageEdit NEXT，请卸载其中之一。", {
            type: "warn",
        });
        return;
    }

    const officialRegistry = "https://registry.ipe.wiki/registry.v2.json";
    const probeKey = "AnnTools-ipeNext:registry-reachability:v1";
    const probeOfficialRegistry = async () => {
        // 索引的 IndexedDB 缓存不代表官方源可达；短期记住独立探测结果，避免每页加一次请求。
        try {
            const result = JSON.parse(localStorage.getItem(probeKey) || "null");
            if (typeof result?.reachable === "boolean" && result.expiresAt > Date.now()) {
                return result.reachable;
            }
        } catch {
            // 存储不可用或内容无效时，直接探测。
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);
        let reachable = false;
        try {
            const response = await fetch(officialRegistry, { cache: "no-store", signal: controller.signal });
            reachable = response.ok && (await response.json())?.manifest_version === 2;
        } catch {
            // 网络不可达或返回的不是可用索引时，使用镜像。
        } finally {
            clearTimeout(timeout);
        }

        try {
            localStorage.setItem(probeKey, JSON.stringify({ reachable, expiresAt: Date.now() + 5 * 60 * 1000 }));
        } catch {
            // 存不下时不影响本次加载。
        }
        return reachable;
    };

    const coreVersionKey = "AnnTools-ipeNext:core-version:v1";
    const isStableVersion = (version) => typeof version === "string"
        && /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/u.test(version);
    const resolveCoreVersion = async () => {
        // 只缓存版本元数据。命中不续期，网络故障时保留上一次成功解析的稳定版。
        let cached;
        try {
            cached = JSON.parse(localStorage.getItem(coreVersionKey) || "null");
        } catch {
            // 存储不可用或内容无效时，直接查询 npm。
        }
        const previousVersion = isStableVersion(cached?.version) ? cached.version : undefined;
        if (previousVersion && Number.isFinite(cached.expiresAt) && cached.expiresAt > Date.now()) {
            return previousVersion;
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);
        try {
            const response = await fetch("https://registry.npmjs.org/@inpageedit%2Fcore/latest", {
                cache: "no-cache",
                credentials: "omit",
                redirect: "error",
                signal: controller.signal,
            });
            if (!response.ok) {
                throw new Error(`npm HTTP ${response.status}`);
            }
            const { version } = await response.json();
            if (!isStableVersion(version)) {
                throw new Error("npm latest did not return an exact stable version");
            }
            try {
                localStorage.setItem(coreVersionKey, JSON.stringify({ version, expiresAt: Date.now() + 15 * 60 * 1000 }));
            } catch {
                // 存不下时仍使用刚取得的版本。
            }
            return version;
        } catch (error) {
            if (previousVersion) {
                return previousVersion;
            }
            throw error;
        } finally {
            clearTimeout(timeout);
        }
    };

    try {
        const [reachable, coreVersion] = await Promise.all([probeOfficialRegistry(), resolveCoreVersion()]);
        let coreOrigin;
        // 核心启动前就登记默认值。用户保存的镜像优先于站点默认值。
        (window.__IPE_MODULES__ ||= []).push({
            name: "moegirl-site-defaults",
            apply: (ctx) => {
                if (!reachable) {
                    ctx.preferences.setDefaults("market", {
                        registryMirror: `${coreOrigin}/gh/inpageedit/plugin-registry@dist/registry.v2.json`,
                    });
                }
                // 保持官方索引作为插件身份，镜像只影响实际取文件的地址。
                ctx.preferences.setDefaults("marketPlugins", {
                    [`${officialRegistry}#page-action-quick-edit`]: {},
                });
                // 受缓存策略影响，本站用户界面语言（wgUserLanguage）固定为 zh，简繁只体现在变体（wgUserVariant）上：
                // 界面语言默认跟随变体，用户在 IPE 设置里另选语言时以用户的选择为准。
                const variant = mw.config.get("wgUserVariant");
                if (mw.config.get("wgUserLanguage") === "zh" && variant?.startsWith("zh-")) {
                    ctx.preferences.setDefaults("i18n", { language: variant });
                }
            },
        });

        // IPE-N 官方安装说明使用 cdn.jsdelivr.net；模块内的相对引用仍从同一源加载。
        await libCachedCode.loadFirst(
            libCachedCode.jsDelivrURLs(`https://cdn.jsdelivr.net/npm/@inpageedit/core@${coreVersion}/dist/index.js`),
            (url) => {
                coreOrigin = new URL(url).origin;
                return libCachedCode.loadScript(url, "module");
            },
        );
    } catch (error) {
        console.error("[InPageEdit NEXT] 加载失败", error);
    }
})();
