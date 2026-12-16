"use strict";
$(() => (async () => {
    /**
     * 等待正文就位。
     * MoeSkin 会把正文预置在 `<template id="MOE_SKIN_TEMPLATE_BODYCONTENT">` 里，
     * 等皮肤脚本启动后才克隆进 `#app`；因此在 jQuery ready 时 `#mw-content-text`
     * 可能尚不存在，此时依赖正文的选择器会全部落空，小工具表现为静默不加载。
     * 正文就位后皮肤会触发 `wikipage.content` 钩子，已在文档中时直接返回。
     * 若皮肤始终不触发该钩子，则在超时后放弃等待，交由后续逻辑按原有方式处理。
     * @returns {Promise<void>}
     */
    const waitForContent = async () => {
        /**
         * @returns {Element | null}
         */
        const isContentReady = () => document.querySelector("#mw-content-text > fieldset > p");
        if (isContentReady()) {
            return;
        }
        await new Promise((resolve) => {
            const state = { timer: null };
            /**
             * 正文就位后结束等待，并清理监听与定时器。
             * @returns {void}
             */
            const handler = () => {
                if (!isContentReady()) {
                    return;
                }
                mw.hook("wikipage.content").remove(handler);
                clearTimeout(state.timer);
                resolve();
            };
            // 皮肤始终不触发钩子时，超时后放弃等待，交由后续逻辑按原有方式处理
            state.timer = setTimeout(() => {
                mw.hook("wikipage.content").remove(handler);
                resolve();
            }, 10000);
            mw.hook("wikipage.content").add(handler);
            // 注册后立刻补查一次：若钩子恰在“检查”与“注册”之间触发，不至于白等
            handler();
        });
    };
    const {
        wgUserGroups,
        wgCanonicalSpecialPageName,
        wgUserName,
        wgAbuseFilterVariables,
    } = mw.config.get([
        "wgUserGroups",
        "wgCanonicalSpecialPageName",
        "wgUserName",
        "wgAbuseFilterVariables",
    ]);
    if (!wgUserGroups.includes("sysop") && !wgUserGroups.includes("staff")) {
        return;
    }
    if (wgCanonicalSpecialPageName !== "AbuseLog") {
        return;
    }
    // 日志列表页同样是 AbuseLog，但没有具体条目，也就没有该变量
    if (!wgAbuseFilterVariables) {
        return;
    }
    await waitForContent();
    const timestampVar = wgAbuseFilterVariables.timestamp;
    const userName = wgAbuseFilterVariables.user_name;
    const pagePrefixedtitle = wgAbuseFilterVariables.page_prefixedtitle;
    const filter = +[...document.querySelectorAll('a[href*="/Special:%E6%BB%A5%E7%94%A8%E8%BF%87%E6%BB%A4%E5%99%A8/"]')].filter(({ href }) => /%E6%BB%A5%E7%94%A8%E8%BF%87%E6%BB%A4%E5%99%A8\/[1-9]\d*$/.test(href))?.[0]?.href?.match?.(/[1-9]\d*$/)?.[0];
    if (timestampVar.length === 0 || userName.length === 0 || pagePrefixedtitle.length === 0 || !filter) {
        return;
    }
    const symbolEnter = (str) => typeof str === "string" ? str.replace(/\n/g, "↵") : str;
    const resultLimit = 100;
    const whitespace = /[\s\u0085\u180E]/gu;
    const horizontal = /[\t\u0020\u00A0\u1680\u180E\u2000-\u200A\u202F\u205F\u3000]+/gu;
    /**
     * Split complete wikitext comment spans for matching only, never for rendering HTML.
     * @param {string} text Raw wikitext
     * @param {(content: string) => void} [onComment] Receives each complete comment body
     * @returns {string} Text outside complete comment spans
     */
    const stripComments = (text, onComment) => {
        const open = "<!--";
        const close = "-->";
        const visible = [];
        let offset = 0;
        while (true) {
            const start = text.indexOf(open, offset);
            if (start === -1) {
                break;
            }
            const contentStart = start + open.length;
            const end = text.indexOf(close, contentStart);
            if (end === -1) {
                break;
            }
            visible.push(text.slice(offset, start));
            onComment?.(text.slice(contentStart, end));
            offset = end + close.length;
        }
        visible.push(text.slice(offset));
        return visible.join("");
    };
    /**
     * @param {string} text Recorded source
     * @param {boolean} lowercase Whether the rule lowercases input
     * @returns {string[]} Visible text followed by each complete comment
     */
    const normalizeCountSources = (text, lowercase) => {
        const comments = [];
        /**
         * @param {string} value Raw fragment
         * @returns {string} Normalized fragment
         */
        const normalize = (value) => {
            const clean = value.replace(whitespace, "");
            return lowercase ? clean.toLowerCase() : clean;
        };
        const visible = stripComments(text, (content) => comments.push(normalize(content)));
        return [normalize(visible), ...comments];
    };
    /**
     * @param {string} pattern AbuseFilter regular expression
     * @param {boolean} insensitive Whether the source uses irlike
     * @returns {RegExp|null} Global JavaScript matcher, or null if unsupported
     */
    const compileRule = (pattern, insensitive) => {
        const flags = /^\(\?([is]+)\)/.exec(pattern);
        const horizontalChars = "\\u0009\\u0020\\u00A0\\u1680\\u180E\\u2000-\\u200A\\u202F\\u205F\\u3000";
        const compatible = pattern.slice(flags?.[0].length ?? 0)
            .replace(/\[(?:\\.|[^\]\\])*\]|\\./g, (token) => {
                if (token === "\\h") {
                    return `[${horizontalChars}]`;
                }
                return token.startsWith("[")
                    ? token.replace(/\\./g, (escape) => escape === "\\h" ? horizontalChars : escape)
                    : token;
            });
        try {
            return new RegExp(compatible, `gu${insensitive || flags?.[1].includes("i") ? "i" : ""}${flags?.[1].includes("s") ? "s" : ""}`);
        } catch {
            return null;
        }
    };
    /**
     * @param {string} rules Full versioned rule definition
     * @returns {object[]} Tagged expression blocks and their subjects
     */
    const readMarkedRules = (rules) => [...rules.matchAll(/\/\* regex rule start \*\/([\s\S]+?)\/\* regex rule end \*\//g)].flatMap((block) => {
        const context = /(\w+)\s+(i?rlike)\s*\(*\s*$/.exec(rules.slice(0, block.index));
        const patterns = block[1].split("\n").map((line) => /^\s*"(.+)"\s*,?\s*$/.exec(line)?.[1]).filter(Boolean);
        return patterns.map((pattern) => ({ pattern, subject: context?.[1], insensitive: context?.[2] === "irlike" }));
    });
    /**
     * @param {RegExp} regex Browser-compatible regular expression
     * @param {string[]} before Previous source parts
     * @param {string[]} after Current source parts
     * @param {string} label Source name
     * @param {number} limit Maximum rows to allocate, not maximum occurrences to count
     * @returns {{rows: object[], truncated: boolean}} Matching rows and display state
     */
    const compareCount = (regex, before, after, label, limit) => {
        let oldCount = 0;
        for (const part of before) {
            for (const match of part.matchAll(regex)) {
                if (match[0] !== undefined) {
                    oldCount++;
                }
            }
        }
        const rows = [];
        let newCount = 0;
        for (const [partIndex, part] of after.entries()) {
            for (const match of part.matchAll(regex)) {
                newCount++;
                if (rows.length >= limit) {
                    continue;
                }
                const start = match.index;
                rows.push({
                    isRegex: true,
                    source: partIndex === 0 ? label : `${label}（注释）`,
                    rule: regex.source,
                    matchStart: start,
                    before: part.slice(Math.max(0, start - 20), start),
                    string: match[0],
                    after: part.slice(start + match[0].length, start + match[0].length + 20),
                    start,
                });
            }
        }
        // Only normalized evidence is displayed; this is not a revision diff.
        return newCount > oldCount ? { rows, truncated: newCount > limit } : { rows: [], truncated: false };
    };
    /**
     * @param {{label: string, text: string}[]} sources Log sources in display order
     * @param {Set<string>} stringRules Legacy literal rules
     * @param {Set<string>} regexRules Legacy regex rules
     * @param {number} limit Maximum evidence rows
     * @returns {{rows: object[], truncated: boolean}} Legacy matching result
     */
    const collectLegacyMatches = (sources, stringRules, regexRules, limit) => {
        const rows = [];
        const state = { truncated: false };
        for (const { label: source, text } of sources) {
            const sourceRows = [];
            const remaining = limit - rows.length;
            /**
             * Keep the earliest evidence for this source, including the original rule order for ties.
             * @param {object} row Match row
             * @returns {void}
             */
            const record = (row) => {
                const last = sourceRows.at(-1);
                if (sourceRows.length >= remaining && (!last || last.matchStart <= row.matchStart)) {
                    state.truncated = true;
                    return;
                }
                const next = sourceRows.findIndex(({ matchStart }) => matchStart > row.matchStart);
                if (next === -1) {
                    sourceRows.push(row);
                } else {
                    sourceRows.splice(next, 0, row);
                }
                if (sourceRows.length > remaining) {
                    sourceRows.pop();
                    state.truncated = true;
                }
            };
            for (const rule of stringRules) {
                let previousEnd = 0;
                let matchStart = text.indexOf(rule);
                while (matchStart !== -1) {
                    const matchEnd = matchStart + rule.length;
                    const next = text.indexOf(rule, matchEnd);
                    const start = Math.max(0, matchStart - previousEnd - 20);
                    record({
                        isRegex: false,
                        source,
                        rule,
                        matchStart,
                        before: text.slice(previousEnd + start, matchStart),
                        string: rule,
                        after: text.slice(matchEnd, next === -1 ? matchEnd + 20 : Math.min(next, matchEnd + 20)),
                        start,
                    });
                    previousEnd = matchEnd;
                    matchStart = next;
                }
            }
            for (const rule of regexRules) {
                const regex = new RegExp(`.{0,20}${rule}.{0,20}`, "ig");
                const findString = new RegExp(rule, "ig");
                let lastFromIndex = 0;
                for (const [context] of text.matchAll(regex)) {
                    const string = context.match(findString)?.[0];
                    if (string === undefined) {
                        continue;
                    }
                    const split = context.split(string);
                    const start = text.indexOf(string, lastFromIndex);
                    lastFromIndex = start + string.length;
                    record({
                        isRegex: true,
                        source,
                        rule,
                        matchStart: start,
                        before: split[0],
                        string,
                        after: split.slice(1).join(string),
                        start,
                    });
                }
            }
            rows.push(...sourceRows);
        }
        return { rows, truncated: state.truncated };
    };
    /**
     * @param {{regex: RegExp, before: string[], after: string[], source: string}[]} jobs Match inputs
     * @param {{sources: {label: string, text: string}[], stringRules: Set<string>, regexRules: Set<string>}} [legacy] Legacy match inputs
     * @returns {Promise<{rows: object[], truncated: boolean}|null>} Results, or null if matching cannot finish
     */
    const runMatchJobs = async (jobs, legacy) => {
        if (jobs.length === 0 && !legacy) {
            return { rows: [], truncated: false };
        }
        // Keep filter patterns and log data out of the worker source; send them as structured data.
        const source = `const compareCount = ${compareCount};\n`
            + `const collectLegacyMatches = ${collectLegacyMatches};\n`
            + `self.onmessage = ({ data: { jobs, legacy, limit } }) => {
                if (legacy) {
                    self.postMessage(collectLegacyMatches(legacy.sources, legacy.stringRules, legacy.regexRules, limit));
                    return;
                }
                const rows = [];
                let truncated = false;
                for (const job of jobs) {
                    const matched = compareCount(job.regex, job.before, job.after, job.source, limit - rows.length);
                    for (const row of matched.rows) {
                        rows.push(row);
                    }
                    truncated ||= matched.truncated;
                }
                self.postMessage({ rows, truncated });
            };`;
        let url;
        try {
            url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
            const worker = new Worker(url);
            return await new Promise((resolve) => {
                const state = { timer: null };
                /**
                 * @param {{rows: object[], truncated: boolean}|null} output Match result
                 * @returns {void}
                 */
                const finish = (output) => {
                    clearTimeout(state.timer);
                    worker.terminate();
                    resolve(output);
                };
                state.timer = setTimeout(() => finish(null), 5000);
                worker.onmessage = ({ data }) => finish(data);
                worker.onerror = (event) => {
                    event.preventDefault();
                    finish(null);
                };
                worker.onmessageerror = () => finish(null);
                try {
                    worker.postMessage({ jobs, legacy, limit: resultLimit });
                } catch {
                    finish(null);
                }
            });
        } catch {
            return null;
        } finally {
            if (url) {
                URL.revokeObjectURL(url);
            }
        }
    };
    const api = new mw.Api();
    const pTable = $("<table/>");
    $("#mw-content-text > fieldset > p:first").after(pTable.css("width", "100%").addClass("wikitable"));
    pTable.empty().append("<tbody><tr><td style=\"text-align: center;\">加载中(<span id=\"abusefiltertest-progress\">0</span>/2)……</td></tr></tbody>");
    const progress = $("#abusefiltertest-progress");
    try {
        const __details = (await api.post({
            action: "query",
            assertuser: wgUserName,
            list: "abuselog",
            afluser: userName,
            afltitle: pagePrefixedtitle,
            aflprop: "details",
            aflfilter: filter,
        })).query.abuselog;
        if (__details.length === 0) {
            throw "无法找到对应用户名和页面标题的滥用过滤器日志";
        }
        progress.text(1);
        const _details = Array.from(new Map(__details.filter(({ details: { timestamp } }) => timestampVar === timestamp).map((n) => [JSON.stringify(n.details), n])).values());
        if (_details.length === 0) {
            throw "无法找到对应时间戳的滥用过滤器日志";
        }
        progress.text(2);
        const _rules = (await api.post({
            action: "query",
            assertuser: wgUserName,
            list: "abusefilters",
            abfstartid: filter,
            abfendid: filter,
            abfprop: "pattern",
        })).query.abusefilters[0].pattern.replace(/\r/g, "");
        const _stringRules = Array.from(_rules.match(/\/\* string rule start \*\/[\s\S]+?(?=\/\* string rule end \*\/)/g) || []).map((r) => r.replace(/\/\* regex rule start \*\//g, "").split("\n")).flat().map((r) => r.replace(/^ *"?/, "").replace(/"?,? *$/, "")).filter((r) => r !== "");
        const totalCount = filter === 27 && _rules.includes("/* v27 */");
        const markedRules = readMarkedRules(_rules);
        const normalizedRules = [18, 33, 70, 86].includes(filter) && /\bmatch_text\s*:=/.test(_rules)
            && markedRules.some(({ subject }) => /^match_text(?:_lc)?$/.test(subject ?? ""));
        const namedCount = filter === 141 && /\bold_wikitext\b/.test(_rules) && /\bnew_wikitext\b/.test(_rules)
            && /\bname_\w+\s*:=\s*\/\* regex rule start \*\//.test(_rules)
            && markedRules.length > 0;
        const useStructured = totalCount || namedCount || normalizedRules;
        const stringRules = new Set(_stringRules);
        const _regexRules = Array.from(_rules.match(/\/\* regex rule start \*\/[\s\S]+?(?=\/\* regex rule end \*\/)/g) || []).map((r) => r.replace(/\/\* regex rule start \*\//g, "").split("\n") || []).flat().map((r) => r.replace(/^ *"?/, "").replace(/"?,? *$/, "")).filter((r) => r !== "");
        const regexRules = new Set(_regexRules);
        if (!totalCount && stringRules.size + regexRules.size === 0) {
            throw "无法找到符合格式的规则";
        }
        for (const { details } of _details) {
            const sources = [];
            // added_lines 为空数组代表本次编辑没有新增内容，此时不应回落到整篇 new_wikitext，
            // 否则未改动的正文里命中规则也会被当成新增内容命中。
            let body;
            if (Array.isArray(details.added_lines)) {
                body = details.added_lines.join("\n");
            } else if (typeof details.added_lines === "string") {
                body = details.added_lines;
            } else {
                body = details.new_wikitext;
            }
            if (typeof body === "string" && body !== "") {
                sources.push({ label: "正文", text: body });
            }
            if (typeof details.summary === "string" && details.summary !== "") {
                sources.push({ label: "编辑摘要", text: details.summary });
            }
            const result = [];
            const jobs = [];
            let unavailable = false;
            let truncated = false;
            const addedText = Array.isArray(details.added_lines) ? details.added_lines.join("\n") : details.added_lines;
            if (useStructured) {
                /**
                 * @param {RegExp|null} regex Matcher
                 * @param {string[]} before Old parts
                 * @param {string[]} after New parts
                 * @param {string} source Evidence source
                 * @returns {void}
                 */
                const appendMatches = (regex, before, after, source) => {
                    if (!regex) {
                        unavailable = true;
                        return;
                    }
                    jobs.push({ regex, before, after, source });
                };
                if (normalizedRules) {
                    const summary = typeof details.summary === "string" ? details.summary : "";
                    const raw = (typeof addedText === "string" ? addedText : "") + summary;
                    const clean = stripComments(raw);
                    const lineSeparator = filter === 86 ? " " : "";
                    const subjects = new Map([
                        ["match_text", [raw.replace(whitespace, ""), clean.replace(whitespace, "")]],
                        ["line_text", [raw.replace(horizontal, lineSeparator), clean.replace(horizontal, lineSeparator)]],
                        ["match_text_lc", [raw.toLowerCase(), clean.toLowerCase()]],
                    ]);
                    unavailable = typeof addedText !== "string" || typeof details.summary !== "string";
                    if (typeof addedText === "string") {
                        subjects.set("added_text", [addedText, stripComments(addedText)]);
                    }
                    for (const { pattern, subject, insensitive } of markedRules) {
                        if (subjects.has(subject)) {
                            const label = subject === "added_text" ? "正文新增行" : "正文新增行及编辑摘要";
                            const values = [...new Set(subjects.get(subject))];
                            appendMatches(compileRule(pattern, insensitive), [], [values.join("\n")], label);
                        } else {
                            unavailable = true;
                        }
                    }
                } else {
                    const matchers = totalCount
                        ? [regexRules.size > 0 ? compileRule([...regexRules].join("|"), false) : null]
                        : markedRules.map(({ pattern, insensitive }) => compileRule(pattern, insensitive));
                    for (const regex of matchers) {
                        if (details.action === "edit") {
                            const { old_wikitext: oldText, new_wikitext: newText } = details;
                            if (typeof oldText === "string" && typeof newText === "string") {
                                appendMatches(regex, normalizeCountSources(oldText, totalCount), normalizeCountSources(newText, totalCount), "正文");
                            } else {
                                unavailable = true;
                            }
                        } else if (totalCount && details.action === "upload" && typeof addedText === "string") {
                            appendMatches(regex, [], normalizeCountSources(addedText, true), "上传说明");
                        } else {
                            unavailable = true;
                        }
                        if (typeof details.summary === "string") {
                            appendMatches(regex, [], normalizeCountSources(details.summary, totalCount), "编辑摘要");
                        } else {
                            unavailable = true;
                        }
                    }
                }
            }

            const matched = await runMatchJobs(jobs, useStructured ? undefined : { sources, stringRules, regexRules });
            if (matched) {
                result.push(...matched.rows);
                truncated = matched.truncated;
            } else {
                unavailable = true;
            }
            // The structured contracts do not specify how additional string rules are combined.
            unavailable ||= useStructured && stringRules.size > 0;
            const table = $("<table/>").css("width", "100%").addClass("wikitable abusefiltertest").hide();
            pTable.after(table);
            table.empty();
            if ((totalCount || namedCount) && result.length > 0) {
                table.before($("<p/>").text("命中次数增加时，列出新文本中的匹配，不区分哪些是这次新增。位置与上下文按规范化后的文本显示。"));
            }
            if (truncated || result.length > resultLimit) {
                table.before($("<p/>").text(`匹配较多，仅显示前 ${resultLimit} 项。`));
            }
            if (unavailable) {
                table.before($("<p/>").text("日志缺少所需数据、规则不受支持或匹配未能完成，部分命中无法核对。"));
            }
            if (result.length > 0) {
                table.append(`<caption style="font-weight: 700;">命中滥用过滤器${filter}的内容</caption><tr><th style="text-align: right;">规则（请勿泄漏！！！）</th><th style="text-align: center;">命中位置</th><th style="text-align: left;">命中字符串上下文</th></tr>`);
                if (useStructured) {
                    const labels = ["正文", "正文（注释）", "正文新增行", "正文新增行及编辑摘要", "上传说明", "上传说明（注释）", "编辑摘要", "编辑摘要（注释）"];
                    result.sort((a, b) => labels.indexOf(a.source) - labels.indexOf(b.source));
                } else {
                    const sourceOrder = new Map(sources.map(({ label }, i) => [label, i]));
                    result.sort((a, b) => sourceOrder.get(a.source) - sourceOrder.get(b.source) || a.matchStart - b.matchStart);
                }
                const results = [];
                result.forEach((r) => {
                    if (useStructured || results.filter(({ source: s, isRegex, rule, matchStart }) => s === r.source && isRegex === r.isRegex && rule === r.rule && matchStart === r.matchStart).length === 0) {
                        results.push(r);
                    }
                });
                results.slice(0, resultLimit).forEach(({ isRegex, source, rule, before, string, after, start }) => {
                    const tr = $("<tr/>");
                    const ruleCell = $("<td/>");
                    const ruleCode = $("<code/>");
                    ruleCode.text(rule);
                    ruleCell.addClass("mw-label");
                    ruleCell.text(isRegex ? "正则表达式" : "字符串");
                    ruleCell.append(symbolEnter(ruleCode)).append("：");
                    tr.append(ruleCell);
                    const sourceCell = $("<td/>");
                    sourceCell.addClass("mw-label").text(source);
                    tr.append(sourceCell);
                    const input = $("<td/>");
                    input.addClass("mw-input");
                    const beforeSpan = $("<span/>");
                    beforeSpan.text(symbolEnter(before)).css({
                        padding: "0 .25em",
                    });
                    const strSpan = $("<span/>");
                    strSpan.text(symbolEnter(string)).css({
                        "font-weight": "700",
                        "text-decoration": "underline",
                        // "border-left": "1px solid #a2a9b1",
                        padding: "0 .25em",
                    });
                    const afterSpan = $("<span/>");
                    afterSpan.text(symbolEnter(after)).css({
                        // "border-left": "1px solid #a2a9b1",
                        padding: "0 .25em",
                    });
                    if (before.length >= 20) {
                        const beforeDot = $("<span/>");
                        beforeDot.text(`[${start}] ……`).css({
                            // "border-right": "1px solid #a2a9b1",
                            "padding-right": ".25em",
                        });
                        input.append(beforeDot);
                    }
                    input.append(beforeSpan).append(strSpan).append(afterSpan);
                    if (after.length >= 20) {
                        const afterDot = $("<span/>");
                        afterDot.text("……").css({
                            // "border-left": "1px solid #a2a9b1",
                            "padding-left": ".25em",
                        });
                        input.append(afterDot);
                    }
                    tr.append(input);
                    table.append(tr);
                });
            } else if (!unavailable) {
                table.empty().append("<tbody><tr><td style=\"text-align: center;\">现有规则没有匹配项……</td></tr></tbody>");
            }
        }
        pTable.hide();
        $(".abusefiltertest").show();
    } catch (e) {
        $(".abusefiltertest").remove();
        pTable.empty();
        const message = typeof e === "string" ? e : "无法核对日志：规则格式不受支持或数据读取失败。";
        const cell = $("<td/>").css("text-align", "center").text(message);
        pTable.append($("<tbody/>").append($("<tr/>").append(cell)));
    }
})());
