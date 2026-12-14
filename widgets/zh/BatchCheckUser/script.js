"use strict";

(window.RLQ ||= []).push([
    ["jquery", "mediawiki.api", "mediawiki.base", "mediawiki.util"],
    async () => {
        const pageName = mw.config.get("wgPageName");
        if (pageName !== "MediaWiki:BatchCheckUser") {
            return;
        }

        await $.ready;

        if (mw.config.get("skin") === "moeskin") {
            $(".latest-contributors").remove();
        }

        // 兼容不同皮肤（Vector 2022 / MoeSkin 等）的内容容器查找
        const $container = (() => {
            const $parserOutput = $("#mw-content-text > .mw-parser-output").first();
            if ($parserOutput.length > 0) {
                return $parserOutput;
            }
            const $anyParserOutput = $("#mw-content-text .mw-parser-output").first();
            if ($anyParserOutput.length > 0) {
                return $anyParserOutput;
            }
            const $contentText = $("#mw-content-text");
            if ($contentText.length > 0) {
                return $contentText;
            }
            return $("#moe-body-content, #bodyContent, .mw-body-content, main").first();
        })();

        // 移除 #loading 的 checkuser-show 类名并彻底隐藏加载中占位图与进度文字
        const $legacyLoading = $("#loading").removeAttr("class").addClass("bcu-legacy-hidden").hide();
        const $legacyProgress = $("#progress").hide();
        const $legacyCurrent = $("#step");
        const $legacyTotal = $("#total");
        $("#ellipsis").hide();

        const api = new mw.Api();

        // 权限检查
        const userGroups = mw.config.get("wgUserGroups") || [];
        if (!userGroups.includes("checkuser")) {
            try {
                await api.loadMessagesIfMissing([
                    "Permissionserrors",
                    "Permissionserrorstext-withaction",
                    "Badaccess-groups",
                    "Group-checkuser",
                    "Right-checkuser",
                ]);
            } catch {}
            const permTitle = mw.message("Permissionserrors").exists() ? mw.msg("Permissionserrors") : "权限错误";
            const userright = mw.message("Right-checkuser").exists() ? mw.msg("Right-checkuser") : "核查用户的IP地址和其他信息";
            const groupLabel = mw.message("Group-checkuser").exists() ? mw.msg("Group-checkuser") : "用户查核员";
            const usergroup = `<a href="${mw.util.getUrl("萌娘百科:用户查核员")}">${mw.html.escape(groupLabel)}</a>`;
            $("#firstHeading").text(permTitle);
            document.title = permTitle;
            $("#siteSub").remove();
            $container.html(
                "<div class=\"bcu-app\"><div class=\"bcu-msg-error\">"
                + `<p style="margin:0 0 8px;font-weight:700;">${mw.html.escape(mw.message("Permissionserrorstext-withaction").exists() ? mw.msg("Permissionserrorstext-withaction", "", userright) : `您没有权限执行该操作（需要权限：${userright}）。`)}</p>`
                + `<p style="margin:0;">${mw.message("Badaccess-groups").exists() ? mw.msg("Badaccess-groups", usergroup, 1) : `您请求的操作仅限于以下群组中的用户使用：${usergroup}。`}</p>`
                + "</div></div>",
            );
            return;
        }

        // 按需加载可选依赖模块
        await Promise.allSettled(
            ["ext.gadget.site-lib", "moment"].map((mod) => {
                if (mw.loader.getState(mod) !== null) {
                    return mw.loader.using([mod]);
                }
                return Promise.resolve();
            }),
        );

        // 加载原生 Vue 与 Codex
        let Vue = null;
        let Codex = null;
        if (mw.loader.getState("vue") !== null && mw.loader.getState("@wikimedia/codex") !== null) {
            try {
                const loaded = await new Promise((resolve, reject) => {
                    mw.loader.using(
                        ["vue", "@wikimedia/codex"],
                        (require) => {
                            try {
                                resolve({
                                    Vue: require("vue"),
                                    Codex: require("@wikimedia/codex"),
                                });
                            } catch (e) {
                                reject(e);
                            }
                        },
                        reject,
                    );
                });
                if (loaded?.Vue && typeof loaded.Vue.createMwApp === "function" && loaded?.Codex) {
                    Vue = loaded.Vue;
                    Codex = loaded.Codex;
                }
            } catch (err) {
                console.warn("BatchCheckUser: @wikimedia/codex 加载失败", err);
            }
        }

        const uls = (hans, hant, cn, tw, hk) => {
            if (typeof window.wgULS === "function") {
                return window.wgULS(hans, hant, cn, tw, hk);
            }
            const lang = (mw.config.get("wgUserVariant") || mw.config.get("wgUserLanguage") || "zh-hans").toLowerCase();
            if (lang.includes("hant") || lang.includes("tw") || lang.includes("hk")) {
                return tw || hk || hant || hans;
            }
            return cn || hans || hant;
        };

        const escapeHTML = (str) => mw.html.escape(String(str ?? ""));
        const sanitizeHTML = (str) => {
            if (typeof window.oouiDialog?.sanitize === "function") {
                return window.oouiDialog.sanitize(String(str ?? ""));
            }
            return escapeHTML(str);
        };

        const toolName = uls("批量查核工具", "批量查核工具");
        const batchReasonPrefix = "【自动批量查核工具】";
        const userConcurrency = 3;
        const ipConcurrency = 4;

        const ipResultMap = {
            high: [
                ["纯真（CZ88.net）", "qqwry"],
                ["ZX IPv6", "zxipv6wry"],
                ["ip2region v2", "ip2region"],
            ],
            low: [
                ["IPIP 试用版 IP 地址数据库", "ipip"],
                ["MaxMind GeoLite2 城市数据库", "geoip"],
                ["DB-IP IP to City Lite 城市数据库", "dbip"],
            ],
        };

        const checkedUsers = new Map();
        const checkedUsersWithAbuselog = new Set();
        const checkedUserRequests = new Map();
        const checkedIPs = new Map();
        const checkedIPRequests = new Map();
        const checkedAbuselogs = new Map();
        const checkedAbuselogRequests = new Map();
        const ipGeos = new Map();
        const ipGeoRequests = new Map();
        let consoleMessageCount = 0;

        for (const [propName, mapRef] of [
            ["checkedUsers", checkedUsers],
            ["checkedIPs", checkedIPs],
            ["checkedAbuselogs", checkedAbuselogs],
            ["ipGeos", ipGeos],
        ]) {
            try {
                Reflect.defineProperty(window, propName, {
                    configurable: true,
                    enumerable: true,
                    get: () => mapRef,
                });
            } catch {}
        }

        const generateRandomString = (repeat = 1) => {
            let count = 0;
            let result = "";
            while (++count <= repeat) {
                result += Math.random().toString(36).slice(2);
            }
            return result;
        };

        const logConsoleWarning = (...args) => {
            consoleMessageCount += 1;
            console.warn(...args);
        };

        const normalizeErrorMessage = (errorLike) => {
            if (Array.isArray(errorLike)) {
                return errorLike.map((item) => normalizeErrorMessage(item)).join("\n\n");
            }
            if (errorLike instanceof Error) {
                return errorLike.message || `${errorLike}`;
            }
            if ($.isPlainObject(errorLike)) {
                if (errorLike.error?.info) {
                    return `[${errorLike.error.code || "api-error"}] ${errorLike.error.info}`;
                }
                return JSON.stringify(errorLike, null, 2);
            }
            return `${errorLike}`;
        };

        const parseErrorStack = (errorLike) =>
            errorLike instanceof Error && errorLike.stack
                ? ` ${(errorLike.stack.split("\n")[1] || errorLike.stack.split("\n")[0] || "").trim()}`.replace(/^ $/, "")
                : "";

        // ==================== 原生 IPv4 / IPv6 工具函数 ====================
        const parseIPv4Octets = (ip) => {
            const raw = String(ip ?? "").trim().split("/")[0];
            if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(raw)) {
                return null;
            }
            const parts = raw.split(".").map((n) => Number(n));
            if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
                return null;
            }
            return parts;
        };

        const parseIPv6Groups = (ip) => {
            let raw = String(ip ?? "").trim().split("/")[0];
            if (!raw || !raw.includes(":")) {
                return null;
            }
            if (raw.includes(".")) {
                const lastColon = raw.lastIndexOf(":");
                const octets = parseIPv4Octets(raw.slice(lastColon + 1));
                if (!octets) {
                    return null;
                }
                raw = `${raw.slice(0, lastColon)}:${(octets[0] << 8 | octets[1]).toString(16)}:${(octets[2] << 8 | octets[3]).toString(16)}`;
            }
            const doubleColonCount = (raw.match(/::/g) || []).length;
            if (doubleColonCount > 1) {
                return null;
            }
            let groups;
            if (doubleColonCount === 1) {
                const [leftRaw, rightRaw] = raw.split("::");
                const left = leftRaw ? leftRaw.split(":") : [];
                const right = rightRaw ? rightRaw.split(":") : [];
                const missing = 8 - (left.length + right.length);
                if (missing < 1) {
                    return null;
                }
                groups = [...left, ...Array(missing).fill("0"), ...right];
            } else {
                groups = raw.split(":");
                if (groups.length !== 8) {
                    return null;
                }
            }
            if (groups.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) {
                return null;
            }
            return groups.map((g) => parseInt(g, 16));
        };

        const compressIPv6FromGroups = (groups) => {
            const hexGroups = groups.map((g) => g.toString(16).toLowerCase());
            let bestStart = -1, bestLen = 0, curStart = -1, curLen = 0;
            for (let i = 0; i < 8; i++) {
                if (groups[i] === 0) {
                    if (curStart === -1) {
                        curStart = i;
                        curLen = 1;
                    } else { curLen += 1; }
                    if (curLen > bestLen && curLen >= 2) {
                        bestStart = curStart;
                        bestLen = curLen;
                    }
                } else {
                    curStart = -1;
                    curLen = 0;
                }
            }
            if (bestStart === -1) {
                return hexGroups.join(":");
            }
            const prefix = hexGroups.slice(0, bestStart).join(":");
            const suffix = hexGroups.slice(bestStart + bestLen).join(":");
            if (!prefix && !suffix) {
                return "::";
            }
            if (!prefix) {
                return `::${suffix}`;
            }
            if (!suffix) {
                return `${prefix}::`;
            }
            return `${prefix}::${suffix}`;
        };

        const isIPv4 = (ip) => parseIPv4Octets(ip) !== null;
        const isIPv6 = (ip) => parseIPv6Groups(ip) !== null;

        const normalizeIPAddress = (ip) => {
            const raw = String(ip ?? "").trim();
            if (!raw) {
                return "";
            }
            const [addrPart, cidrPart] = raw.split("/", 2);
            const v4 = parseIPv4Octets(addrPart);
            if (v4) {
                return cidrPart !== undefined ? `${v4.join(".")}/${cidrPart}` : v4.join(".");
            }
            const v6 = parseIPv6Groups(addrPart);
            if (v6) {
                const expanded = v6.map((g) => g.toString(16).toUpperCase()).join(":");
                return cidrPart !== undefined ? `${expanded}/${cidrPart}` : expanded;
            }
            if (typeof mw.util?.sanitizeIP === "function") {
                return `${mw.util.sanitizeIP(raw) || raw}`.trim();
            }
            return raw;
        };

        const prettifyIPAddress = (ip) => {
            const raw = String(ip ?? "").trim();
            if (!raw) {
                return "";
            }
            const [addrPart, cidrPart] = raw.split("/", 2);
            const v4 = parseIPv4Octets(addrPart);
            if (v4) {
                return cidrPart !== undefined ? `${v4.join(".")}/${cidrPart}` : v4.join(".");
            }
            const v6 = parseIPv6Groups(addrPart);
            if (v6) {
                const compressed = compressIPv6FromGroups(v6);
                return cidrPart !== undefined ? `${compressed}/${cidrPart}` : compressed;
            }
            if (typeof mw.util?.prettifyIP === "function") {
                return mw.util.prettifyIP(raw) || raw;
            }
            return raw;
        };

        const isPrivateIPAddress = (ip) => {
            const raw = String(ip ?? "").trim().split("/")[0];
            const v4 = parseIPv4Octets(raw);
            if (v4) {
                const [a, b, c] = v4;
                if (a === 0 || a === 10 || a === 127) {
                    return true;
                }
                if (a === 100 && b >= 64 && b <= 127) {
                    return true;
                }
                if (a === 169 && b === 254) {
                    return true;
                }
                if (a === 172 && b >= 16 && b <= 31) {
                    return true;
                }
                if (a === 192 && b === 168) {
                    return true;
                }
                if (a === 192 && b === 0 && (c === 0 || c === 2)) {
                    return true;
                }
                if (a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) {
                    return true;
                }
                if (a === 203 && b === 0 && c === 113) {
                    return true;
                }
                if (a >= 224) {
                    return true;
                }
                return false;
            }
            const v6 = parseIPv6Groups(raw);
            if (v6) {
                if (v6.slice(0, 7).every((x) => x === 0) && (v6[7] === 0 || v6[7] === 1)) {
                    return true;
                }
                if (v6.slice(0, 5).every((x) => x === 0) && v6[5] === 0xffff) {
                    return isPrivateIPAddress(`${v6[6] >> 8}.${v6[6] & 0xff}.${v6[7] >> 8}.${v6[7] & 0xff}`);
                }
                if ((v6[0] & 0xfe00) === 0xfc00 || (v6[0] & 0xffc0) === 0xfe80) {
                    return true;
                }
                if ((v6[0] & 0xff00) === 0xff00 || v6[0] === 0x2001 && v6[1] === 0x0db8) {
                    return true;
                }
                return false;
            }
            return false;
        };

        const isPublicIPAddress = (ip) => {
            const raw = String(ip ?? "").trim().split("/")[0];
            if (!isIPv4(raw) && !isIPv6(raw)) {
                return false;
            }
            return !isPrivateIPAddress(raw);
        };

        const logExcludedIPAddress = (details) => logConsoleWarning("BatchCheckUser: excluded private/invalid IP", details);

        const buildIPTarget = (ip) => {
            const normalizedIP = normalizeIPAddress(ip);
            const v6Groups = parseIPv6Groups(normalizedIP);
            if (!v6Groups) {
                return { normalizedIP, lookupKey: normalizedIP, groupKey: normalizedIP, displayIP: prettifyIPAddress(normalizedIP), isIPv6: false };
            }
            const prefixGroups = [...v6Groups.slice(0, 4), 0, 0, 0, 0];
            const subnetBase = prefixGroups.map((g) => g.toString(16).toUpperCase()).join(":");
            const prettifiedSubnetBase = compressIPv6FromGroups(prefixGroups);
            return { normalizedIP, lookupKey: `${subnetBase}/64`, groupKey: `${subnetBase}/64`, displayIP: `${prettifiedSubnetBase}/64`, isIPv6: true };
        };

        // ==================== 时间戳格式化 ====================
        const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
            year: "numeric",
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
        });

        const formatTimestampMs = (ms) => {
            if (typeof window.moment === "function") {
                try {
                    return window.moment(ms).format("YYYY-MM-DD HH:mm");
                } catch {}
            }
            return dateTimeFormatter.format(new Date(ms));
        };

        const parseTimestampMs = (ts) => {
            if (typeof ts === "number" && Number.isFinite(ts)) {
                return ts;
            }
            const str = String(ts ?? "").trim();
            if (!str) {
                return NaN;
            }
            if (/^\d{14}$/.test(str)) {
                return Date.parse(`${str.slice(0, 4)}-${str.slice(4, 6)}-${str.slice(6, 8)}T${str.slice(8, 10)}:${str.slice(10, 12)}:${str.slice(12, 14)}Z`);
            }
            const parsed = Date.parse(str);
            if (Number.isFinite(parsed)) {
                return parsed;
            }
            if (typeof window.moment === "function") {
                const m = window.moment(str).valueOf();
                if (Number.isFinite(m)) {
                    return m;
                }
            }
            return NaN;
        };

        const sortTimestamps = (timestamps) => [...timestamps].sort((a, b) => a - b);

        const normalizeTimestamps = (timestamps) =>
            sortTimestamps(
                timestamps.flatMap((timestamp) => {
                    if (!timestamp) {
                        return [];
                    }
                    const ms = parseTimestampMs(timestamp);
                    if (Number.isFinite(ms)) {
                        return [ms];
                    }
                    logConsoleWarning("BatchCheckUser: invalid timestamp", timestamp);
                    return [];
                }),
            );

        const calculateTimeRange = (timestamps) => {
            const normalized = normalizeTimestamps(timestamps);
            if (normalized.length === 0) {
                return "";
            }
            const first = formatTimestampMs(normalized[0]);
            const last = formatTimestampMs(normalized[normalized.length - 1]);
            return normalized.length > 1 && first !== last ? `${first} ~ ${last}` : first;
        };

        const mergeCountParts = (parts) => {
            const normalizedParts = parts.map((p) => `${p ?? ""}`.trim()).filter((p) => p !== "" && p !== "0");
            if (normalizedParts.length === 0) {
                return 0;
            }
            if (normalizedParts.every((p) => !Number.isNaN(+p))) {
                return normalizedParts.reduce((s, p) => s + +p, 0);
            }
            return normalizedParts.join(" + ");
        };

        const buildAggregatedTimeRange = ({ activityTimestamps, abuseTimestamps }) => {
            const timeRanges = [];
            const activityTimeRange = calculateTimeRange(activityTimestamps);
            if (activityTimeRange) {
                timeRanges.push(activityTimeRange);
            }
            const abuseTimeRange = calculateTimeRange(abuseTimestamps);
            if (abuseTimeRange) {
                timeRanges.push(`${abuseTimeRange}（滥用日志）`);
            }
            return timeRanges.join(" + ") || uls("未知", "未知");
        };

        const createGroupedIPResult = ({ lookupKey, groupKey, displayIP, isIPv6: isV6 }) => ({
            lookupKey,
            groupKey,
            displayIP,
            isIPv6: isV6,
            originalIps: [],
            originalIpSet: new Set(),
            activityTimestamps: [],
            abuseTimestamps: [],
            countParts: [],
        });

        const appendGroupedOriginalIP = (group, ip) => {
            if (group.originalIpSet.has(ip)) {
                return;
            }
            group.originalIpSet.add(ip);
            group.originalIps.push(ip);
        };

        const resolveWithRequestCache = ({ cache, requests, key, resolver }) => {
            if (cache.has(key)) {
                return cache.get(key);
            }
            if (requests.has(key)) {
                return requests.get(key);
            }
            const pending = (async () => {
                try {
                    const value = await resolver();
                    cache.set(key, value);
                    return value;
                } finally {
                    requests.delete(key);
                }
            })();
            requests.set(key, pending);
            return pending;
        };

        const retry = async ({ times = 3, label, shouldRetry, executor }) => {
            let lastError;
            for (let attempt = 1; attempt <= times; attempt++) {
                try {
                    return await executor(attempt);
                } catch (error) {
                    lastError = error;
                    if (attempt >= times || !shouldRetry(error, attempt)) {
                        throw error;
                    }
                    logConsoleWarning(label, attempt, error);
                }
            }
            throw lastError;
        };

        const mapLimit = async (items, limit, mapper) => {
            const values = Array.from(items);
            const results = new Array(values.length);
            let nextIndex = 0;
            const workers = Array.from({ length: Math.min(limit, values.length) }, async () => {
                while (nextIndex < values.length) {
                    const currentIndex = nextIndex;
                    nextIndex += 1;
                    results[currentIndex] = await mapper(values[currentIndex], currentIndex);
                }
            });
            await Promise.all(workers);
            return results;
        };

        // ==================== IP 地理位置查询 ====================
        const requestPConline = (ip) =>
            new Promise((resolve) => {
                const callbackName = `AnnTools_CheckUsers_Callback_${generateRandomString(3)}`;
                const script = document.createElement("script");
                const timer = { id: 0 };
                const cleanup = () => {
                    clearTimeout(timer.id);
                    script.remove();
                    Reflect.deleteProperty(window, callbackName);
                };
                timer.id = setTimeout(() => {
                    cleanup();
                    resolve(null);
                }, 5000);
                script.referrerPolicy = "no-referrer";
                script.src = `https://whois.pconline.com.cn/ipJson.jsp?callback=${callbackName}&ip=${encodeURIComponent(ip)}&_=${generateRandomString(3)}`;
                window[callbackName] = (data) => {
                    cleanup();
                    resolve(data);
                };
                script.addEventListener("error", () => {
                    cleanup();
                    resolve(null);
                });
                document.head.append(script);
            });

        const getIPGeoFromAnnAngelaCN = async (ip) => {
            const response = await $.ajax({
                url: "https://moegirlpedia.annangela.cn/nali",
                data: { ip: prettifyIPAddress(ip) },
                type: "GET",
                timeout: 8000,
            });
            return response?.query?.result ?? {};
        };

        let onSubStepComplete = () => {};

        const getIPGeo = (ip) =>
            resolveWithRequestCache({
                cache: ipGeos,
                requests: ipGeoRequests,
                key: ip,
                resolver: async () => {
                    try {
                        return await retry({
                            times: 2,
                            label: "getIPGeo",
                            shouldRetry: () => true,
                            executor: async () => {
                                const result = [];
                                let response = {};
                                try {
                                    response = await getIPGeoFromAnnAngelaCN(ip);
                                } catch (e) {
                                    logConsoleWarning("BatchCheckUser: nali geo lookup failed", ip, e);
                                }

                                for (const [name, key] of ipResultMap.high) {
                                    if (response[key]) {
                                        result.push({ name, tier: "high", value: response[key] });
                                    }
                                }

                                if (isIPv4(ip)) {
                                    const pconlineResult = await requestPConline(ip);
                                    if ($.isPlainObject(pconlineResult)) {
                                        result.push({
                                            name: "太平洋网络（PConline）v2.0",
                                            tier: "high",
                                            html: pconlineResult.addr
                                                ? sanitizeHTML(pconlineResult.addr)
                                                : `<pre>${sanitizeHTML(JSON.stringify(pconlineResult, null, 2).replace(/^{|}$/g, "").trim())}</pre>`,
                                        });
                                    }
                                }

                                for (const [name, key] of ipResultMap.low) {
                                    if (response[key]) {
                                        result.push({ name, tier: "low", value: response[key] });
                                    }
                                }

                                onSubStepComplete();
                                return result;
                            },
                        });
                    } catch (err) {
                        logConsoleWarning("BatchCheckUser: getIPGeo failed after retries", ip, err);
                        return [];
                    }
                },
            });

        // ==================== CheckUser & AbuseLog API 请求 ====================
        const apiPostAutoRetry = (data, retryTimes = 5) =>
            retry({
                times: retryTimes,
                label: "apiPostAutoRetry",
                shouldRetry: (error) => error === "http" || error === "badtoken",
                executor: async () => {
                    const csrfToken = mw.user.tokens.get("csrfToken");
                    const payload = { format: "json", formatversion: "2", ...data };
                    if (payload.list === "checkuser") {
                        payload.cutoken = csrfToken;
                    }
                    return await api.post(payload);
                },
            });

        const extractCheckUserEntries = (response, fieldName) => {
            const cuNode = response?.query?.checkuser;
            if (!cuNode) {
                return [];
            }
            const rawList = cuNode[fieldName] ?? cuNode;
            if (Array.isArray(rawList)) {
                return rawList;
            }
            if ($.isPlainObject(rawList)) {
                return Object.values(rawList);
            }
            return [];
        };

        const checkIP = async (lookupKey, cureason = uls("测试", "測試"), cutimecond = "-90 days") => {
            const cacheKey = `${lookupKey}\u0000${cutimecond}`;
            const result = await resolveWithRequestCache({
                cache: checkedIPs,
                requests: checkedIPRequests,
                key: cacheKey,
                resolver: async () => {
                    if (isPrivateIPAddress(lookupKey)) {
                        logExcludedIPAddress({ source: "checkIP", ip: lookupKey, lookupKey, cureason });
                        return [];
                    }
                    const response = await apiPostAutoRetry({
                        action: "query",
                        list: "checkuser",
                        curequest: "ipusers",
                        cutarget: prettifyIPAddress(lookupKey),
                        cureason,
                        cutimecond,
                        culimit: "max",
                    });
                    const ipusers = extractCheckUserEntries(response, "ipusers");
                    onSubStepComplete();
                    return ipusers.map((entry) => {
                        const start = entry.start ?? entry.timestamp;
                        const end = entry.end ?? entry.timestamp;
                        const editcount = entry.editcount ?? entry.count ?? 0;
                        const rawAgents = entry.agents ?? [];
                        const agents = Array.isArray(rawAgents)
                            ? rawAgents
                            : $.isPlainObject(rawAgents)
                                ? Object.values(rawAgents)
                                : [String(rawAgents)];
                        return {
                            user: entry.name ?? entry.user ?? "",
                            timeRange: calculateTimeRange([start, end]) || uls("未知", "未知"),
                            times: editcount,
                            userAgents: agents.filter(Boolean),
                        };
                    });
                },
            });
            return { ip: lookupKey, result };
        };

        const checkAbusePrivate = (user) =>
            resolveWithRequestCache({
                cache: checkedAbuselogs,
                requests: checkedAbuselogRequests,
                key: user,
                resolver: async () => {
                    try {
                        const response = await apiPostAutoRetry({
                            action: "query",
                            list: "abuselog",
                            afluser: user,
                            afllimit: "max",
                            aflprop: "ip|timestamp",
                        });
                        const abuselog = response?.query?.abuselog || [];
                        const ips = new Map();
                        for (const { ip, timestamp } of abuselog) {
                            if (!ip) {
                                continue;
                            }
                            const normalizedIP = normalizeIPAddress(ip);
                            if (!isPublicIPAddress(normalizedIP)) {
                                logExcludedIPAddress({ source: "checkAbusePrivate", user, ip, normalizedIP, timestamp });
                                continue;
                            }
                            if (!ips.has(normalizedIP)) {
                                ips.set(normalizedIP, []);
                            }
                            ips.get(normalizedIP).push(...normalizeTimestamps([timestamp]));
                        }
                        return ips;
                    } catch (err) {
                        logConsoleWarning("BatchCheckUser: AbuseLog IP query unavailable or failed", user, err);
                        return new Map();
                    }
                },
            });

        const checkuser = async (user, ifUsingAbuselog = true, cureason = uls("测试", "測試"), cutimecond = "-90 days") => {
            const userCacheKey = `${user}\u0000${cutimecond}`;
            if (checkedUsers.has(userCacheKey) && (!ifUsingAbuselog || checkedUsersWithAbuselog.has(userCacheKey))) {
                return { user, result: checkedUsers.get(userCacheKey) };
            }

            const requestKey = `${userCacheKey}\u0000${ifUsingAbuselog ? "1" : "0"}`;
            if (checkedUserRequests.has(requestKey)) {
                return { user, result: await checkedUserRequests.get(requestKey) };
            }

            const pending = (async () => {
                const abusePrivate = ifUsingAbuselog ? new Map(await checkAbusePrivate(user)) : new Map();
                const response = await apiPostAutoRetry({
                    action: "query",
                    list: "checkuser",
                    curequest: "userips",
                    cutarget: user,
                    cureason,
                    cutimecond,
                    culimit: "max",
                });
                const userips = extractCheckUserEntries(response, "userips");

                const groupedResults = new Map();
                const getGroupedResult = (ip, details = {}) => {
                    const normalizedIP = normalizeIPAddress(ip);
                    if (!isPublicIPAddress(normalizedIP)) {
                        logExcludedIPAddress({ source: "checkuser", user, ip, normalizedIP, ...details });
                        return null;
                    }
                    const target = buildIPTarget(normalizedIP);
                    if (!groupedResults.has(target.groupKey)) {
                        groupedResults.set(target.groupKey, createGroupedIPResult(target));
                    }
                    const group = groupedResults.get(target.groupKey);
                    appendGroupedOriginalIP(group, target.normalizedIP);
                    return group;
                };

                for (const entry of userips) {
                    const address = entry.address ?? entry.ip ?? "";
                    const start = entry.start ?? entry.timestamp;
                    const end = entry.end ?? entry.timestamp;
                    const editcount = entry.editcount ?? entry.count ?? 0;
                    const normalizedAddress = normalizeIPAddress(address);
                    const group = getGroupedResult(normalizedAddress, { phase: "userips", start, end, editcount });
                    if (!group) {
                        continue;
                    }
                    group.activityTimestamps.push(...normalizeTimestamps([start, end]));
                    group.countParts.push(editcount);

                    const timestamps = abusePrivate.get(normalizedAddress) || [];
                    if (timestamps.length > 0) {
                        group.abuseTimestamps.push(...timestamps);
                        group.countParts.push(timestamps.length);
                        abusePrivate.delete(normalizedAddress);
                    }
                }

                for (const [ip, timestamps] of abusePrivate.entries()) {
                    const group = getGroupedResult(ip, { phase: "abusePrivate", timestamps, count: timestamps.length });
                    if (!group) {
                        continue;
                    }
                    group.abuseTimestamps.push(...timestamps);
                    group.countParts.push(timestamps.length);
                }

                const mergedResult = await mapLimit(
                    Array.from(groupedResults.values()),
                    ipConcurrency,
                    async (group) => {
                        const [geoList, subUser] = await Promise.all([
                            mapLimit(group.originalIps, ipConcurrency, async (ip) => ({ ip, value: await getIPGeo(ip) })),
                            checkIP(group.lookupKey, cureason, cutimecond),
                        ]);
                        return {
                            ip: group.displayIP,
                            lookupKey: group.lookupKey,
                            originalIps: group.originalIps.map((ip) => prettifyIPAddress(ip)),
                            timeRange: buildAggregatedTimeRange({ activityTimestamps: group.activityTimestamps, abuseTimestamps: group.abuseTimestamps }),
                            times: mergeCountParts(group.countParts),
                            ipGeos: geoList,
                            isIPv6Group: group.isIPv6,
                            subUser,
                        };
                    },
                );

                if (mergedResult.length === 0) {
                    const error = new Error(uls("无结果（所选时间范围内未找到公网 IP 记录）", "無結果（所選時間範圍內未找到公網 IP 記錄）"));
                    error.stack = "";
                    throw error;
                }

                checkedUsers.set(userCacheKey, mergedResult);
                checkedUsers.set(user, mergedResult);
                if (ifUsingAbuselog) {
                    checkedUsersWithAbuselog.add(userCacheKey);
                    checkedUsersWithAbuselog.add(user);
                }
                return mergedResult;
            })();

            checkedUserRequests.set(requestKey, pending);
            try {
                return { user, result: await pending };
            } finally {
                checkedUserRequests.delete(requestKey);
            }
        };

        // ==================== UI 辅助渲染 ====================
        const generateUserTemplate = (user) => {
            const sanitizedUser = sanitizeHTML(user);
            const encodedUser = encodeURIComponent(user);
            return (
                "<span class=\"bcu-user-chip\">"
                + `<a target="_blank" rel="nofollow noreferrer noopener" class="bcu-user-main" href="${mw.util.getUrl(`User:${user}`)}">${sanitizedUser}</a>`
                + "<span class=\"userlink\">"
                + "<span class=\"userlink-label\">[更多]</span>"
                + "<span class=\"userlink-menu\">"
                + `<span class="userlink-item"><a target="_blank" href="${mw.util.getUrl(`User_talk:${user}`)}">讨论页</a></span>`
                + `<span class="userlink-item"><a target="_blank" href="${mw.util.getUrl(`Special:用户贡献/${user}`)}" title="Special:用户贡献/${sanitizedUser}">贡献</a></span>`
                + `<span class="userlink-item"><a target="_blank" href="https://commons.moegirl.org.cn/Special:%E6%96%87%E4%BB%B6%E5%88%97%E8%A1%A8/${encodedUser}" class="extiw" title="萌娘共享:Special:文件列表/${sanitizedUser}">上传历史</a></span>`
                + `<span class="userlink-item"><a target="_blank" href="${mw.util.getUrl(`Special:封禁/${user}`)}" title="Special:封禁/${sanitizedUser}">封禁及历史</a></span>`
                + `<span class="userlink-item"><a target="_blank" href="${mw.util.getUrl(`Special:删除的贡献/${user}`)}" title="Special:删除的贡献/${sanitizedUser}">被删贡献</a></span>`
                + `<span class="userlink-item"><a target="_blank" href="${mw.util.getUrl(`Special:日志/move/${user}`)}" title="Special:日志/move/${sanitizedUser}">移动日志</a></span>`
                + `<span class="userlink-item"><a target="_blank" href="${mw.util.getUrl(`Special:日志/patrol/${user}`)}" title="Special:日志/patrol/${sanitizedUser}">巡查日志</a></span>`
                + `<span class="userlink-item"><a target="_blank" href="${mw.util.getUrl(`Special:用户权限/${user}`)}" title="Special:用户权限/${sanitizedUser}">用户权限及日志</a></span>`
                + `<span class="userlink-item"><a target="_blank" href="/Special:%E6%BB%A5%E7%94%A8%E6%97%A5%E5%BF%97?wpSearchUser=${encodedUser}" title="Special:滥用日志 - ${sanitizedUser}">滥用日志</a></span>`
                + `<span class="userlink-item"><a target="_blank" href="${mw.util.getUrl(`Special:用户查核/${user}`)}" title="Special:用户查核/${sanitizedUser}">Special:用户查核</a></span>`
                + "</span></span></span>"
            );
        };

        const renderGeoRows = (ipGeo) => {
            if (!ipGeo || ipGeo.length === 0) {
                return `<tr><td colspan="2" class="bcu-empty-cell">${uls("暂无结果", "暫無結果")}</td></tr>`;
            }
            return ipGeo
                .map(({ name, tier, value, html }) => {
                    const badge
                        = tier === "high"
                            ? "<span class=\"bcu-chip bcu-chip--notice\">推荐</span>"
                            : "<span class=\"bcu-chip\">参考</span>";
                    return `<tr><td class="bcu-geo-db">${sanitizeHTML(name)} ${badge}</td><td class="bcu-geo-val">${html ?? sanitizeHTML(value)}</td></tr>`;
                })
                .join("");
        };

        const serializeGeoEntries = (entries) =>
            JSON.stringify((entries || []).map(({ name, value, html }) => ({ name, value: value ?? null, html: html ?? null })));

        const renderGeoTables = (geoList) => {
            if (!geoList || geoList.length === 0) {
                return `<div class="bcu-empty-cell">${uls("暂无地理信息", "暫無地理資訊")}</div>`;
            }
            if (geoList.length === 1) {
                return `<table class="bcu-table bcu-geo-table"><thead><tr><th>数据库名称</th><th>查询结果</th></tr></thead><tbody>${renderGeoRows(geoList[0].value)}</tbody></table>`;
            }
            const groupedTables = new Map();
            for (const { ip, value } of geoList) {
                const key = serializeGeoEntries(value);
                if (!groupedTables.has(key)) {
                    groupedTables.set(key, { ips: [], value });
                }
                groupedTables.get(key).ips.push(ip);
            }
            return Array.from(groupedTables.values())
                .map(
                    ({ ips, value }) =>
                        "<div class=\"bcu-geo-group\">"
                        + `<div class="bcu-ip-pills">${ips.map((ip) => `<code class="bcu-ip-code">${sanitizeHTML(prettifyIPAddress(ip))}</code>`).join(" ")}</div>`
                        + `<table class="bcu-table bcu-geo-table"><thead><tr><th>数据库名称</th><th>查询结果</th></tr></thead><tbody>${renderGeoRows(value)}</tbody></table>`
                        + "</div>",
                )
                .join("");
        };

        const renderUserAgentItems = (userAgents) =>
            userAgents && userAgents.length > 0
                ? userAgents.map((ua) => `<li><code class="bcu-ua-code">${sanitizeHTML(ua)}</code></li>`).join("")
                : "<li><span class=\"bcu-hint\">-</span></li>";

        const normalizeUsers = (rawValue) => [
            ...new Set(
                `${rawValue || ""}`
                    .split(/\r*\n+/)
                    .map((name) => name.trim())
                    .filter(Boolean)
                    .map((name) =>
                        name
                            .replace(/^[[【]+|[\]】]+$/g, "")
                            .replace(/^(?:user(?:_talk)?|u|(?:用[戶户]|使用者)(?:[对對][话話]|[讨討][论論])?)\s*:/i, "")
                            .replace(/_/g, " ")
                            .trim())
                    .filter(Boolean),
            ),
        ];

        const batchCheckReasonOptions = [
            "维护组申请",
            "讨论版申请",
            "反破坏",
            "用户组变更验证",
            "投票验证",
            "其他",
        ];

        const batchCheckTimeOptions = [
            { value: "-90 days", label: uls("最近 90 天（完整保留期，推荐）", "最近 90 天（完整保留期，推薦）") },
            { value: "-30 days", label: uls("最近 30 天", "最近 30 天") },
            { value: "-2 weeks", label: uls("最近 2 周（API 默认）", "最近 2 週（API 預設）") },
            { value: "-7 days", label: uls("最近 7 天", "最近 7 天") },
        ];

        const batchCheckNavigationLinks = [
            { href: mw.util.getUrl("Special:用户查核"), title: "Special:用户查核", text: uls("Special:用户查核", "Special:使用者查核", null, null, "Special:用戶查核") },
            { href: mw.util.getUrl("Special:用户查核日志"), title: "Special:用户查核日志", text: uls("Special:用户查核日志", "Special:使用者查核日誌", null, null, "Special:用戶查核日誌") },
            { href: mw.util.getUrl("Special:封禁"), title: "Special:封禁", text: uls("Special:封禁", "Special:封鎖") },
            { href: mw.util.getUrl("萌娘百科:用户查核方针"), title: "萌娘百科:用户查核方针", text: uls("用户查核方针", "使用者查核方針", null, null, "用戶查核方針") },
            { href: mw.util.getUrl("萌娘百科:分身账户方针"), title: "萌娘百科:分身账户方针", text: uls("分身账户方针", "分身賬戶方針") },
            { href: mw.util.getUrl("萌娘百科:用户查核记录"), title: "萌娘百科:用户查核记录", text: uls("用户查核记录", "使用者查核記錄", null, null, "用戶查核記錄") },
            { href: mw.util.getUrl("萌娘百科:长期破坏者"), title: "萌娘百科:长期破坏者", text: uls("长期破坏者", "長期破壞者") },
        ];

        // 注入基于 Codex Design Tokens 的响应式样式（完整适配日间 / 夜间模式）
        const codexStyles = "/* WIDGET:JS-CSS */";
        mw.util.addCSS(codexStyles);

        if (!Vue || !Codex) {
            $container.prepend(
                `<div class="bcu-app"><div class="bcu-msg-error">${escapeHTML(uls("当前环境未加载 @wikimedia/codex 模块，无法渲染界面。", "當前環境未載入 @wikimedia/codex 模組，無法渲染介面。"))}</div></div>`,
            );
            return;
        }

        const mountEl = document.createElement("div");
        $container.prepend(mountEl);

        const FallbackInfoChip = {
            props: { status: { type: String, "default": "notice" } },
            template: "<span class=\"bcu-chip\" :class=\"'bcu-chip--' + status\"><slot /></span>",
        };
        const FallbackProgressBar = { template: "<div></div>" };

        let notification = null;
        let lastAllDiscoveredUsers = [];
        let lastWikitextSummary = "";
        const ipJumpCursor = new Map();

        const app = Vue.createMwApp({
            data: () => ({
                rawUsers: "",
                selectedReason: "",
                extraReason: "",
                timeCond: "-90 days",
                usingAbuselog: true,

                reasonMenuItems: batchCheckReasonOptions.map((opt) => ({ label: opt, value: opt })),
                timeMenuItems: batchCheckTimeOptions.map(({ value, label }) => ({ label, value })),
                navigationLinks: batchCheckNavigationLinks,

                isRunning: false,
                stepCount: 0,
                totalCount: 0,
                subStepCount: 0,
                hasResults: false,

                summary: {
                    fulfilledUsersCount: 0,
                    totalUsersCount: 0,
                    ipSubnetsCount: 0,
                    discoveredUsersCount: 0,
                    sharedIpCount: 0,
                    sharedIpHtml: "",
                },
                resultCards: [], // { user, rejected, errorText, resultLength, otherAccountsCount, collapsed, ipCardsHtml }

                dialog: {
                    open: false,
                    title: "",
                    text: "",
                    resolver: null,
                },
            }),
            computed: {
                normalizedUsersList() {
                    return normalizeUsers(this.rawUsers);
                },
                userCountText() {
                    return `${this.normalizedUsersList.length} ${uls("个有效用户", "個有效用戶")}`;
                },
                combinedReason() {
                    const base = String(this.selectedReason || "").trim();
                    const extra = String(this.extraReason || "").trim().replace(/^[:：]+/, "").trim();
                    if (!base) {
                        return "";
                    }
                    return extra ? `${base}：${extra}` : base;
                },
                reasonPreviewText() {
                    return this.combinedReason
                        ? `${batchReasonPrefix}${this.combinedReason}`
                        : `${batchReasonPrefix}（${uls("待选择理由", "待選擇理由")}）`;
                },
                progressPercent() {
                    if (!this.totalCount) {
                        return 0;
                    }
                    return Math.round(this.stepCount / this.totalCount * 100);
                },
            },
            mounted() {
                $legacyLoading.removeAttr("class").addClass("bcu-legacy-hidden").hide();
                $legacyProgress.hide();

                onSubStepComplete = () => {
                    this.subStepCount += 1;
                };

                window.addEventListener("focus", () => {
                    if (!document.hidden && typeof notification?.close === "function") {
                        notification.close();
                    }
                });
            },
            methods: {
                uls,
                showAlert(message, title = toolName) {
                    return new Promise((resolve) => {
                        this.dialog.title = title;
                        this.dialog.text = String(message ?? "");
                        this.dialog.resolver = resolve;
                        this.dialog.open = true;
                    });
                },
                onDialogPrimary() {
                    const r = this.dialog.resolver;
                    this.dialog.resolver = null;
                    this.dialog.open = false;
                    if (r) {
                        r();
                    }
                },
                onDialogOpenChange(val) {
                    this.dialog.open = val;
                    if (!val && this.dialog.resolver) {
                        const r = this.dialog.resolver;
                        this.dialog.resolver = null;
                        r();
                    }
                },
                cleanUsers() {
                    this.rawUsers = this.normalizedUsersList.join("\n");
                },
                clearCache: () => {
                    checkedUsers.clear();
                    checkedUsersWithAbuselog.clear();
                    checkedIPs.clear();
                    checkedAbuselogs.clear();
                    ipGeos.clear();
                    mw.notify(uls("已清空本页查核与 IP 地理信息缓存。", "已清空本頁查核與 IP 地理資訊快取。"), {
                        title: toolName,
                        type: "info",
                    });
                },
                expandAll() {
                    this.resultCards.forEach((c) => {
                        c.collapsed = false;
                    });
                },
                collapseAll() {
                    this.resultCards.forEach((c) => {
                        c.collapsed = true;
                    });
                },
                toggleCard: (card, event) => {
                    if ($(event.target).closest("a, button, .userlink").length > 0) {
                        return;
                    }
                    card.collapsed = !card.collapsed;
                },
                copyTextToClipboard: async (text, label) => {
                    try {
                        await navigator.clipboard.writeText(text);
                    } catch {
                        const $temp = $("<textarea>").val(text).appendTo(document.body).select();
                        document.execCommand("copy");
                        $temp.remove();
                    }
                    mw.notify(`${label}已复制到剪贴板`, { title: toolName, type: "info" });
                },
                copyAllUsers() {
                    if (lastAllDiscoveredUsers.length === 0) {
                        mw.notify("暂无可复制的用户名", { title: toolName, type: "warn" });
                        return;
                    }
                    this.copyTextToClipboard(lastAllDiscoveredUsers.join("\n"), `共 ${lastAllDiscoveredUsers.length} 个关联用户名`);
                },
                copyWikitext() {
                    if (!lastWikitextSummary) {
                        mw.notify("暂无可复制的查核报告", { title: toolName, type: "warn" });
                        return;
                    }
                    this.copyTextToClipboard(lastWikitextSummary, "Wikitext 查核摘要");
                },
                handleSummaryClick(e) {
                    const $jump = $(e.target).closest(".bcu-ip-jump");
                    if ($jump.length === 0) {
                        return;
                    }
                    e.preventDefault();
                    const targetIp = $jump.attr("data-ip") || "";
                    if (!targetIp) {
                        return;
                    }

                    const $list = $(this.$el).find("#bcuResultsList");
                    const $targets = $list.find(".bcu-ip-card").filter((_, el) => $(el).attr("data-ip") === targetIp);
                    if ($targets.length === 0) {
                        return;
                    }

                    const prevIdx = ipJumpCursor.get(targetIp) ?? -1;
                    const nextIdx = (prevIdx + 1) % $targets.length;
                    ipJumpCursor.set(targetIp, nextIdx);

                    const $targetCard = $targets.eq(nextIdx);
                    const userIndex = Number($targetCard.closest(".bcu-user-card").attr("data-card-index"));
                    if (Number.isInteger(userIndex) && this.resultCards[userIndex]) {
                        this.resultCards[userIndex].collapsed = false;
                    }

                    this.$nextTick(() => {
                        $list.find(".bcu-ip-card").removeClass("is-highlighted");
                        $targetCard.addClass("is-highlighted");
                        $targetCard[0]?.scrollIntoView({ behavior: "smooth", block: "center" });
                        setTimeout(() => $targetCard.removeClass("is-highlighted"), 2200);
                    });
                },
                handleEnterSubmit(e) {
                    if (e.key === "Enter" && !this.isRunning) {
                        e.preventDefault();
                        this.submitCheck();
                    }
                },
                userHeaderHtml: (user) => generateUserTemplate(user),
                async submitCheck() {
                    if (this.isRunning) {
                        return;
                    }
                    if (window.Notification && window.Notification.permission === "default") {
                        (async () => {
                            try {
                                await Notification.requestPermission();
                            } catch {
                                // Notifications are optional; continue checking.
                            }
                        })();
                    }

                    const reason = this.combinedReason;
                    if (!reason) {
                        await this.showAlert(uls("请选择查核理由！", "請選擇查核理由！"), toolName);
                        return;
                    }

                    const users = this.normalizedUsersList;
                    if (users.length === 0) {
                        await this.showAlert(uls("请输入至少一个用户名！", "請輸入至少一個使用者名稱！", null, null, "請輸入至少一個用戶名！"), toolName);
                        return;
                    }

                    let completedCount = 0;
                    this.subStepCount = 0;
                    ipJumpCursor.clear();
                    const ifUsingAbuselog = this.usingAbuselog;
                    const cutimecond = String(this.timeCond || "-90 days");
                    const consoleMessageCountAtStart = consoleMessageCount;

                    this.resultCards = [];
                    this.hasResults = false;
                    this.isRunning = true;
                    this.totalCount = users.length;
                    this.stepCount = 0;
                    $legacyTotal.text(users.length);
                    $legacyCurrent.text(0);

                    try {
                        const checkuserResults = await mapLimit(users, userConcurrency, async (user) => {
                            try {
                                return {
                                    status: "fulfilled",
                                    value: await checkuser(user, ifUsingAbuselog, `${batchReasonPrefix}${reason}`, cutimecond),
                                };
                            } catch (error) {
                                return { status: "rejected", reason: { user, error } };
                            } finally {
                                completedCount += 1;
                                this.stepCount = completedCount;
                                $legacyCurrent.text(completedCount);
                            }
                        });

                        const allIpSubnets = new Set();
                        const allDiscoveredUsers = new Set();
                        const ipToUsersMap = new Map();
                        const wikitextLines = [`=== 批量查核报告（${reason}） ===`];
                        const builtCards = [];
                        let fulfilledUsersCount = 0;

                        for (const { status, value, reason: rejectedReason } of checkuserResults) {
                            if (status === "rejected") {
                                const { user, error } = rejectedReason;
                                const errText = `${normalizeErrorMessage(error)}${parseErrorStack(error)}`;
                                builtCards.push({
                                    user,
                                    rejected: true,
                                    errorText: errText,
                                    resultLength: 0,
                                    otherAccountsCount: 0,
                                    collapsed: false,
                                    ipCardsHtml: "",
                                });
                                wikitextLines.push(`* {{User|${user}}}：${normalizeErrorMessage(error)}`);
                                continue;
                            }

                            fulfilledUsersCount += 1;
                            const { user, result } = value;
                            allDiscoveredUsers.add(user);

                            const relatedAccountsOnUser = new Set();
                            for (const item of result) {
                                allIpSubnets.add(item.ip);
                                if (!ipToUsersMap.has(item.ip)) {
                                    ipToUsersMap.set(item.ip, new Set());
                                }
                                for (const u of item.subUser.result) {
                                    if (u.user) {
                                        allDiscoveredUsers.add(u.user);
                                        relatedAccountsOnUser.add(u.user);
                                        ipToUsersMap.get(item.ip).add(u.user);
                                    }
                                }
                            }

                            const otherAccountsCount = Math.max(
                                0,
                                relatedAccountsOnUser.size - (relatedAccountsOnUser.has(user) ? 1 : 0),
                            );

                            wikitextLines.push(
                                `* {{User|${user}}}（共 ${result.length} 个 IP 段，关联用户：${Array.from(relatedAccountsOnUser).map((u) => `{{User|${u}}}`).join("、")}）`,
                            );

                            const ipCardsHtml = result
                                .map(({ ip, originalIps, timeRange, times, subUser: { result: subUserResult }, ipGeos: geoItems, isIPv6Group }) => {
                                    const isMultiUser = subUserResult.length > 1;
                                    const origIpsHTML = isIPv6Group
                                        ? `<details class="bcu-details"><summary>${uls(`展开 ${originalIps.length} 个原始 IPv6 地址`, `展開 ${originalIps.length} 個原始 IPv6 位址`)}</summary><div class="bcu-ip-pills">${originalIps.map((oip) => `<code class="bcu-ip-code">${sanitizeHTML(oip)}</code>`).join(" ")}</div></details>`
                                        : "";
                                    const subUsersRowsHTML = subUserResult
                                        .map(
                                            ({ user: subUser, timeRange: subUserTimeRange, times: subUserTimes, userAgents }) =>
                                                "<tr>"
                                                + `<td style="word-break:break-all;">${generateUserTemplate(subUser)}</td>`
                                                + `<td>${sanitizeHTML(subUserTimeRange)}</td>`
                                                + `<td><b>${sanitizeHTML(subUserTimes)}</b></td>`
                                                + `<td><ol style="margin:0;padding-left:18px;">${renderUserAgentItems(userAgents)}</ol></td>`
                                                + "</tr>",
                                        )
                                        .join("");

                                    return (
                                        `<div class="bcu-ip-card" data-ip="${escapeHTML(ip)}">`
                                        + "<div class=\"bcu-ip-card-header\">"
                                        + "<div style=\"display:flex;align-items:center;flex-wrap:wrap;gap:8px;\">"
                                        + `<code class="bcu-ip-code">${sanitizeHTML(ip)}</code>`
                                        + `${isIPv6Group ? "<span class=\"bcu-chip bcu-chip--notice\">IPv6 /64 聚合</span>" : "<span class=\"bcu-chip\">IPv4</span>"}`
                                        + `<span class="bcu-chip ${isMultiUser ? "bcu-chip--warning" : "bcu-chip--success"}">${uls("同段用户数", "同段用戶數")}：${subUserResult.length}</span>`
                                        + "</div>"
                                        + `<div class="bcu-hint">${uls("时间", "時間")}：${sanitizeHTML(timeRange)} ｜ ${uls("操作次数", "操作次數")}：<b>${sanitizeHTML(times)}</b></div>`
                                        + "</div>"
                                        + "<div class=\"bcu-ip-card-body\">"
                                        + `${origIpsHTML}`
                                        + `<div><div style="font-size:13px;font-weight:700;margin-bottom:6px;color:var(--bcu-text-subtle);">${uls("IP 地理位置信息", "IP 地理位置資訊")}</div>${renderGeoTables(geoItems)}</div>`
                                        + "<div>"
                                        + `<div style="font-size:13px;font-weight:700;margin-bottom:6px;color:var(--bcu-text-subtle);">${uls("该 IP / 段下的所有用户", "該 IP / 段下的所有用戶")}（${subUserResult.length}）</div>`
                                        + "<div class=\"bcu-table-wrap\"><table class=\"bcu-table\">"
                                        + `<thead><tr><th>${uls("用户", "用戶")}</th><th>${uls("时间范围", "時間範圍")}</th><th>${uls("操作次数", "操作次數")}</th><th>User-Agent</th></tr></thead>`
                                        + `<tbody>${subUsersRowsHTML}</tbody>`
                                        + "</table></div>"
                                        + "</div>"
                                        + "</div>"
                                        + "</div>"
                                    );
                                })
                                .join("");

                            builtCards.push({
                                user,
                                rejected: false,
                                errorText: "",
                                resultLength: result.length,
                                otherAccountsCount,
                                collapsed: false,
                                ipCardsHtml,
                            });
                        }

                        lastAllDiscoveredUsers = Array.from(allDiscoveredUsers);
                        lastWikitextSummary = wikitextLines.join("\n");

                        const sharedIpEntries = Array.from(ipToUsersMap.entries()).filter(([, uSet]) => uSet.size > 1);
                        const sharedIpHtml
                            = sharedIpEntries.length > 0
                                ? "<div class=\"bcu-corr-box\">"
                                + `<div style="font-weight:700;margin-bottom:6px;color:var(--bcu-warn);">${uls(`检测到 ${sharedIpEntries.length} 个共用 IP / /64 段（存在多账户交叉，点击 IP 可定位至对应章节）：`, `檢測到 ${sharedIpEntries.length} 個共用 IP / /64 段（存在多帳戶交叉，點擊 IP 可定位至對應章節）：`)}</div>`
                                + `<ul style="margin:0;padding-left:18px;">${
                                    sharedIpEntries
                                        .map(
                                            ([ip, uSet]) =>
                                                `<li style="margin-bottom:4px;"><a href="#" class="bcu-ip-code bcu-ip-jump" data-ip="${escapeHTML(ip)}" title="${uls("点击跳转到下方对应 IP 章节", "點擊跳轉到下方對應 IP 章節")}">${sanitizeHTML(ip)}</a>：${Array.from(uSet).map((u) => generateUserTemplate(u)).join("、")}</li>`,
                                        )
                                        .join("")
                                }</ul></div>`
                                : `<div class="bcu-corr-box" style="color:var(--bcu-success);font-weight:700;">${uls("本次查核未发现同一 IP / /64 段下存在多个不同账户。", "本次查核未發現同一 IP / /64 段下存在多個不同帳戶。")}</div>`;

                        this.summary = {
                            fulfilledUsersCount,
                            totalUsersCount: users.length,
                            ipSubnetsCount: allIpSubnets.size,
                            discoveredUsersCount: allDiscoveredUsers.size,
                            sharedIpCount: sharedIpEntries.length,
                            sharedIpHtml,
                        };
                        this.resultCards = builtCards;
                        this.hasResults = true;

                        if (document.hidden && window.Notification?.permission === "granted") {
                            notification = new Notification("批量查核已完成", {
                                body: `共完成 ${users.length} 个用户的查核，发现 ${allDiscoveredUsers.size} 个关联账户`,
                                icon: "https://storage.moegirl.org.cn/moegirl/commons/d/d1/%E5%A4%A7%E8%90%8C%E5%AD%97.png",
                                tag: "BatchCheckUserNotification",
                            });
                            notification.addEventListener("click", () => window.focus());
                        }
                    } finally {
                        this.isRunning = false;
                        $legacyLoading.removeAttr("class").addClass("bcu-legacy-hidden").hide();
                        $legacyProgress.hide();
                        if (consoleMessageCount > consoleMessageCountAtStart) {
                            mw.notify(
                                uls("本次批量查核过程中输出了控制台日志（如排除了内网/保留 IP），可按 F12 打开控制台查看详情。", "本次批量查核過程中輸出了控制台日誌（如排除了內網/保留 IP），可按 F12 打開控制台查看詳情。"),
                                { title: toolName, type: "warn" },
                            );
                        }
                    }
                },
            },
            template: `
                <div class="bcu-app" id="bcuAppRoot">
                    <nav class="bcu-nav">
                        <span class="bcu-nav-label">{{ uls("快捷导航：", "快捷導航：") }}</span>
                        <a
                            v-for="item in navigationLinks"
                            :key="item.title"
                            class="bcu-nav-link"
                            target="_blank"
                            :href="item.href"
                            :title="item.title"
                        >{{ item.text }}</a>
                    </nav>

                    <div class="bcu-card">
                        <div class="bcu-form-grid">
                            <cdx-field>
                                <template #label>
                                    <div class="bcu-field-top">
                                        <span>
                                            {{ uls("待查核用户名", "待查核使用者名稱", null, null, "待查核用戶名") }}
                                            <span class="bcu-hint">（{{ uls("一行一个，自动去除 User: 等前缀与重复项", "一行一個，自動去除 User: 等前綴與重複項") }}）</span>
                                        </span>
                                        <div class="bcu-field-controls">
                                            <cdx-info-chip status="notice">{{ userCountText }}</cdx-info-chip>
                                            <cdx-button size="small" type="button" :disabled="isRunning" @click="cleanUsers">
                                                {{ uls("去重整理", "去重整理") }}
                                            </cdx-button>
                                        </div>
                                    </div>
                                </template>
                                <cdx-text-area
                                    v-model="rawUsers"
                                    :rows="5"
                                    :disabled="isRunning"
                                    :placeholder="uls('请输入用户名，每行一个（支持直接粘贴带 User: 前缀的列表）', '請輸入使用者名稱，每行一個')"
                                ></cdx-text-area>
                            </cdx-field>

                            <cdx-field>
                                <template #label>{{ uls("查核理由（必选）及补充说明（选填）", "查核理由（必選）及補充說明（選填）") }}</template>
                                <template #description>{{ uls("下拉选择预设分类，右侧可补充具体说明", "下拉選擇預設分類，右側可補充具體說明") }}</template>
                                <div class="bcu-reason-combo">
                                    <div class="bcu-reason-select-wrap">
                                        <cdx-select
                                            v-model:selected="selectedReason"
                                            :menu-items="reasonMenuItems"
                                            :default-label="uls('请选择查核理由（必填）…', '請選擇查核理由（必填）…')"
                                            :disabled="isRunning"
                                            @keydown="handleEnterSubmit"
                                        ></cdx-select>
                                    </div>
                                    <span class="bcu-reason-sep">：</span>
                                    <div class="bcu-reason-extra-wrap">
                                        <cdx-text-input
                                            v-model="extraReason"
                                            input-type="search"
                                            maxlength="150"
                                            :disabled="isRunning"
                                            :placeholder="uls('补充填写文字说明（选填）…', '補充填寫文字說明（選填）…')"
                                            @keydown="handleEnterSubmit"
                                        ></cdx-text-input>
                                    </div>
                                </div>
                                <template #help-text>
                                    <div class="bcu-reason-preview">{{ reasonPreviewText }}</div>
                                </template>
                            </cdx-field>

                            <div class="bcu-options-row">
                                <cdx-field>
                                    <template #label>{{ uls("数据时间范围", "數據時間範圍") }}</template>
                                    <cdx-select
                                        v-model:selected="timeCond"
                                        :menu-items="timeMenuItems"
                                        :disabled="isRunning"
                                    ></cdx-select>
                                </cdx-field>

                                <cdx-field>
                                    <template #label>{{ uls("日志范围", "日誌範圍") }}</template>
                                    <div class="bcu-checkbox-row" :title="uls('默认勾选：合并检查防滥用过滤器日志中的 IP 记录', '預設勾選：合併檢查防濫用過濾器日誌中的 IP 記錄')">
                                        <cdx-checkbox v-model="usingAbuselog" :inline="true" :disabled="isRunning">
                                            {{ uls("是否检查滥用日志（AbuseLog IP）", "是否檢查濫用日誌（AbuseLog IP）") }}
                                        </cdx-checkbox>
                                    </div>
                                </cdx-field>
                            </div>
                        </div>

                        <div class="bcu-actions-bar">
                            <div class="bcu-btn-group">
                                <cdx-button action="progressive" weight="primary" type="button" :disabled="isRunning" @click="submitCheck">
                                    {{ isRunning ? uls("查核中…", "查核中…") : uls("开始批量查核", "開始批量查核") }}
                                </cdx-button>
                                <cdx-button type="button" :disabled="isRunning" @click="clearCache" :title="uls('清空本页已缓存的查核结果与 IP 地理信息', '清空本頁已快取的查核結果與 IP 地理資訊')">
                                    {{ uls("清空缓存", "清空快取") }}
                                </cdx-button>
                            </div>

                            <div v-if="hasResults" class="bcu-btn-group">
                                <cdx-button size="small" type="button" @click="expandAll">{{ uls("全部展开", "全部展開") }}</cdx-button>
                                <cdx-button size="small" type="button" @click="collapseAll">{{ uls("全部折叠", "全部折疊") }}</cdx-button>
                                <cdx-button size="small" type="button" @click="copyAllUsers">{{ uls("复制所有关联用户名", "複製所有關聯用戶名") }}</cdx-button>
                                <cdx-button size="small" type="button" @click="copyWikitext">{{ uls("复制 Wikitext 报告", "複製 Wikitext 報告") }}</cdx-button>
                            </div>
                        </div>
                    </div>

                    <div v-if="isRunning" class="bcu-progress-card">
                        <div class="bcu-progress-top">
                            <span>{{ uls("正在执行批量查核…", "正在執行批量查核…") }}</span>
                            <span>{{ stepCount }} / {{ totalCount }}（{{ uls("子任务：", "子任務：") }}{{ subStepCount }}）</span>
                        </div>
                        <div class="bcu-progress-track">
                            <div class="bcu-progress-fill" :style="{ width: progressPercent + '%' }"></div>
                        </div>
                        <cdx-progress-bar :inline="true" aria-label="Batch checkuser progress"></cdx-progress-bar>
                    </div>

                    <div v-if="hasResults" class="bcu-summary-card" @click="handleSummaryClick">
                        <div class="bcu-kpi-grid">
                            <div class="bcu-kpi">
                                <div class="bcu-kpi-label">{{ uls("查核目标用户", "查核目標用戶") }}</div>
                                <div class="bcu-kpi-val">{{ summary.fulfilledUsersCount }} / {{ summary.totalUsersCount }}</div>
                            </div>
                            <div class="bcu-kpi">
                                <div class="bcu-kpi-label">{{ uls("涉及公网 IP / /64 段", "涉及公網 IP / /64 段") }}</div>
                                <div class="bcu-kpi-val">{{ summary.ipSubnetsCount }}</div>
                            </div>
                            <div class="bcu-kpi">
                                <div class="bcu-kpi-label">{{ uls("发现总关联账户数", "發現總關聯帳戶數") }}</div>
                                <div class="bcu-kpi-val">{{ summary.discoveredUsersCount }}</div>
                            </div>
                            <div class="bcu-kpi">
                                <div class="bcu-kpi-label">{{ uls("多人共用 IP 段数", "多人共用 IP 段數") }}</div>
                                <div class="bcu-kpi-val" :style="{ color: summary.sharedIpCount > 0 ? 'var(--bcu-warn)' : 'var(--bcu-success)' }">
                                    {{ summary.sharedIpCount }}
                                </div>
                            </div>
                        </div>
                        <div v-html="summary.sharedIpHtml"></div>
                    </div>

                    <ul class="bcu-results-list" id="bcuResultsList">
                        <li
                            v-for="(card, index) in resultCards"
                            :key="card.user + '-' + index"
                            class="bcu-user-card"
                            :class="{ 'is-collapsed': card.collapsed }"
                            :data-card-index="index"
                        >
                            <div class="bcu-user-card-header" @click="toggleCard(card, $event)">
                                <div class="bcu-user-card-title">
                                    <span v-html="userHeaderHtml(card.user)"></span>
                                    <template v-if="card.rejected">
                                        <cdx-info-chip status="error">{{ uls("无结果 / 异常", "無結果 / 異常") }}</cdx-info-chip>
                                    </template>
                                    <template v-else>
                                        <cdx-info-chip status="notice">{{ card.resultLength }} 个 IP / 段</cdx-info-chip>
                                        <cdx-info-chip :status="card.otherAccountsCount > 0 ? 'warning' : 'success'">
                                            {{ card.otherAccountsCount > 0
                                                ? uls("发现 " + card.otherAccountsCount + " 个其他关联账号", "發現 " + card.otherAccountsCount + " 個其他關聯帳號")
                                                : uls("无其他同段账号", "無其他同段帳號") }}
                                        </cdx-info-chip>
                                    </template>
                                </div>
                                <span v-if="!card.rejected" class="bcu-hint">{{ uls("点击折叠/展开", "點擊折疊/展開") }}</span>
                            </div>

                            <div class="bcu-user-card-body">
                                <pre v-if="card.rejected" class="bcu-error-pre">{{ card.errorText }}</pre>
                                <div v-else v-html="card.ipCardsHtml" style="display:flex;flex-direction:column;gap:14px;"></div>
                            </div>
                        </li>
                    </ul>

                    <cdx-dialog
                        :open="dialog.open"
                        :title="dialog.title"
                        :use-close-button="true"
                        :primary-action="{ label: uls('确定', '確定'), actionType: 'progressive' }"
                        @primary="onDialogPrimary"
                        @update:open="onDialogOpenChange"
                    >
                        <p class="bcu-dialog-text">{{ dialog.text }}</p>
                    </cdx-dialog>
                </div>
            `,
        });

        app.component("cdx-button", Codex.CdxButton);
        app.component("cdx-checkbox", Codex.CdxCheckbox);
        app.component("cdx-dialog", Codex.CdxDialog);
        app.component("cdx-field", Codex.CdxField);
        app.component("cdx-info-chip", Codex.CdxInfoChip || FallbackInfoChip);
        app.component("cdx-progress-bar", Codex.CdxProgressBar || FallbackProgressBar);
        app.component("cdx-select", Codex.CdxSelect);
        app.component("cdx-text-area", Codex.CdxTextArea);
        app.component("cdx-text-input", Codex.CdxTextInput);

        app.mount(mountEl);
    },
]);
