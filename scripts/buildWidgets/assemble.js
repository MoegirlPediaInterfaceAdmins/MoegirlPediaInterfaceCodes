import { parse } from "acorn";
import JSON5 from "json5";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import loadPostcssConfig from "postcss-load-config";
import { minify } from "terser";
import terserOptions from "#scripts/minification/options.js";
import { browserBundleOptions, bundleWithRolldown } from "#modules/bundleWithRolldown.js";

import { guardWidgetAssets, readWidgetScope } from "./readme.js";

const scriptCssPattern = /^script(?:\.[A-Za-z][A-Za-z0-9_-]*)?\.css$/;
const jsCssMarkerPattern = /\/\* WIDGET:JS-CSS(?::([A-Za-z][A-Za-z0-9_-]*))? \*\//;
const singleJsCssMarkerPattern = /^\/\* WIDGET:JS-CSS(?::([A-Za-z][A-Za-z0-9_-]*))? \*\/$/;
const includeTagPattern = /<\/?(?:noinclude|includeonly|onlyinclude)\b/i;
const nativeAssets = ["mode.native.css", "mode.native.js"];
export const isWidgetAsset = (name) => ["style.css", "script.js", "script.mjs", ...nativeAssets].includes(name) || scriptCssPattern.test(name);

const { plugins, options } = await loadPostcssConfig({}, fileURLToPath(new URL("../../", import.meta.url)));
const cssProcessor = postcss(plugins);
const compileCss = async (source, path) => {
    const result = await cssProcessor.process(source, { ...options, from: path });
    for (const warning of result.warnings()) {
        console.warn(warning.toString());
    }
    return result.css;
};

// Widget 不走普通 JS 的 tsc 发布链，但三步都沿用同一个生产语法目标。
const { compilerOptions } = JSON5.parse(await readFile(new URL("../../tsconfig.production.json", import.meta.url), "utf8"));
const target = compilerOptions?.target;
const edition = typeof target === "string" && /^es(5|6|20\d{2})$/i.exec(target);
if (!edition) {
    throw new Error("tsconfig.production.json must set an explicit ECMAScript target for Widget builds");
}
const ecmaVersion = edition[1] === "6" ? 2015 : Number(edition[1]);

// JavaScript is embedded in Widget wikitext after minification. Keep tags in
// ordinary string literals invisible to the wiki parser without changing their value.
const markupOpener = /\\*<(?=\/?[a-z][a-z0-9:-]*(?:[\s/>]|$)|!--)/gi;
const escapeLiteralMarkup = (source) => source.replace(markupOpener, (match) => {
    // An odd number of backslashes means the '<' already uses an identity escape.
    const slashes = match.length - 1;
    return `${match.slice(0, slashes - slashes % 2)}\\x3c`;
});

const protectScriptMarkup = (code, ast) => {
    const edits = [];
    const visit = (node, parent) => {
        if (!node || typeof node !== "object") {
            return;
        }
        if (Array.isArray(node)) {
            for (const child of node) {
                visit(child, parent);
            }
            return;
        }
        const replace = ({ start, end }, tagged = false) => {
            const raw = code.slice(start, end);
            const escaped = escapeLiteralMarkup(raw);
            if (raw !== escaped) {
                if (tagged) {
                    throw new Error("Widget tags cannot appear in raw tagged-template segments; use a substitution");
                }
                edits.push({ start, end, escaped });
            }
        };
        if (node.type === "Literal" && typeof node.value === "string") {
            replace(node);
        } else if (node.type === "TemplateLiteral") {
            const tagged = parent?.type === "TaggedTemplateExpression" && parent.quasi === node;
            for (const quasi of node.quasis) {
                replace(quasi, tagged);
            }
            visit(node.expressions, node);
            return;
        }
        for (const [key, child] of Object.entries(node)) {
            if (key !== "type" && key !== "start" && key !== "end") {
                visit(child, node);
            }
        }
    };
    visit(ast, null);
    let result = code;
    for (const { start, end, escaped } of edits.sort((a, b) => b.start - a.start)) {
        result = result.slice(0, start) + escaped + result.slice(end);
    }
    return result;
};

const compileScript = async (source, path, module) => {
    // 使用实际路径作为内存入口，保留相对导入的解析及 CSS 占位符注入。
    const entry = resolve(path).replaceAll("\\", "/");
    const outputs = await bundleWithRolldown(browserBundleOptions({
        input: { widget: entry },
        target: `es${ecmaVersion}`,
        plugins: [{
            name: "widget-entry",
            resolveId: (id, _importer, { isEntry }) => isEntry && id === entry ? entry : null,
            load: (id) => id === entry ? source : null,
        }],
    }), { format: module ? "esm" : "iife" });
    const script = outputs.get("widget.js");
    if (outputs.size !== 1 || script === undefined) {
        throw new Error(`Expected only Widget JavaScript in ${path}; got ${Array.from(outputs.keys()).join(", ")}`);
    }
    const { code } = await minify(script, {
        ...terserOptions,
        ecma: ecmaVersion,
        compress: { ...terserOptions.compress, ecma: ecmaVersion, module },
        format: { ...terserOptions.format, ecma: ecmaVersion },
        mangle: { ...terserOptions.mangle, module },
        module,
    });
    const ast = parse(code, { ecmaVersion, sourceType: module ? "module" : "script" });
    return protectScriptMarkup(code, ast);
};

const isStringRawTag = (tag) => tag?.type === "MemberExpression"
    && !tag.computed
    && tag.property.type === "Identifier"
    && tag.property.name === "raw"
    && (
        tag.object.type === "Identifier" && tag.object.name === "String"
        || tag.object.type === "MemberExpression"
        && !tag.object.computed
        && tag.object.object.type === "Identifier"
        && ["globalThis", "window", "self"].includes(tag.object.object.name)
        && tag.object.property.type === "Identifier"
        && tag.object.property.name === "String"
    );

const collectInjections = (node, parent, injections) => {
    if (!node || typeof node !== "object") {
        return;
    }
    if (Array.isArray(node)) {
        for (const item of node) {
            collectInjections(item, parent, injections);
        }
        return;
    }
    if (node.type === "Literal" && typeof node.value === "string") {
        const match = singleJsCssMarkerPattern.exec(node.value);
        if (match) {
            injections.push({ start: node.start, end: node.end, name: match[1], tag: null });
            return;
        }
    } else if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
        const match = singleJsCssMarkerPattern.exec(node.quasis[0].value.raw);
        if (match) {
            const tag = parent?.type === "TaggedTemplateExpression" && parent.quasi === node ? parent.tag : null;
            injections.push({ start: node.start, end: node.end, name: match[1], tag });
            return;
        }
    }
    for (const [key, value] of Object.entries(node)) {
        if (key !== "type" && key !== "start" && key !== "end") {
            collectInjections(value, node, injections);
        }
    }
};

const injectScriptCss = async (script, files, directory, module) => {
    const pending = new Map(Array.from(files).filter(([name]) => scriptCssPattern.test(name)));
    if (pending.size === 0 && !jsCssMarkerPattern.test(script)) {
        return script;
    }
    const ast = parse(script, { ecmaVersion: "latest", sourceType: module ? "module" : "script" });
    const matches = [];
    collectInjections(ast, null, matches);
    const injections = [];
    for (const { start, end, name, tag } of matches) {
        const filename = name ? `script.${name}.css` : "script.css";
        const source = pending.get(filename);
        if (source === undefined) {
            throw new Error(`${filename} requires exactly one matching CSS string or template literal in the script entry`);
        }
        if (tag && !isStringRawTag(tag)) {
            throw new Error(`Unsupported template tag for ${filename} in the script entry`);
        }
        injections.push({ start, end, filename, source, rawTag: Boolean(tag) });
        pending.delete(filename);
    }
    if (pending.size) {
        throw new Error(`Missing CSS string or template literal for ${Array.from(pending.keys()).join(", ")}`);
    }
    const replacements = await Promise.all(injections.map(async ({ start, end, filename, source, rawTag }) => {
        const css = await compileCss(source, join(directory, filename));
        const literal = JSON.stringify(css);
        // 通过模板插值传入编译后的 CSS 字符串，避免 String.raw 对 \ 等转义序列二次按 raw 解释。
        return { start, end, replacement: rawTag ? `\`\${${literal}}\`` : literal };
    }));
    let result = script;
    for (const { start, end, replacement } of replacements.sort((a, b) => b.start - a.start)) {
        result = `${result.slice(0, start)}${replacement}${result.slice(end)}`;
    }
    return result;
};

export const assembleWidget = async ({ name, readme, sources, directory }) => {
    if (includeTagPattern.test(readme)) {
        throw new Error("Widget inclusion tags are generated by the build");
    }
    if (readme.includes("<!--{") || /<\/?(?:script|style)\b/i.test(readme)) {
        throw new Error("Widget documentation cannot contain Smarty or inline assets");
    }
    const files = new Map(sources);
    if (files.has("script.js") && files.has("script.mjs")) {
        throw new Error("Use either script.js or script.mjs as the Widget script entry");
    }
    const scope = readWidgetScope(readme);
    const hasNative = nativeAssets.some((name) => files.has(name));
    if (hasNative && (!nativeAssets.every((name) => files.has(name)) || !files.has("script.js"))) {
        throw new Error("Use mode.native.js and mode.native.css together with a legacy script.js");
    }
    if (hasNative && scope) {
        throw new Error("Only for: cannot be combined with mode.native.js or mode.native.css");
    }
    if (scope && files.has("script.mjs")) {
        throw new Error("Only for: use a classic script entry so the guard runs before any code");
    }
    const scriptEntry = files.has("script.mjs") ? "script.mjs" : "script.js";
    let script = await injectScriptCss(files.get(scriptEntry) ?? "", files, directory, scriptEntry === "script.mjs");
    if (scope && (files.has("style.css") || files.has(scriptEntry))) {
        const css = files.has("style.css") ? await compileCss(files.get("style.css"), join(directory, "style.css")) : "";
        if (css.toLowerCase().includes("</style") || includeTagPattern.test(css) || css.includes("<!--{")) {
            throw new Error("Unexpected markup boundary in style.css");
        }
        files.delete("style.css");
        files.set(scriptEntry, "");
        script = guardWidgetAssets({ name, scope, css, script });
    }
    const renderAsset = async (filename, code) => {
        const isCss = filename.endsWith(".css");
        const module = filename === "script.mjs";
        const tag = isCss ? "style" : "script";
        const from = join(directory, filename);
        const asset = isCss ? await compileCss(files.get(filename), from) : await compileScript(code, from, module);
        if (asset.toLowerCase().includes(`</${tag}`) || includeTagPattern.test(asset) || asset.includes("<!--{")) {
            throw new Error(`Unexpected markup boundary in ${filename}`);
        }
        return `<${tag}${module ? ' type="module"' : ""}>${asset}</${tag}>`;
    };
    const assets = await Promise.all(["style.css", scriptEntry].filter((filename) => files.has(filename))
        .map((filename) => renderAsset(filename, script)));
    const guard = `wg${name.replace(/[-_]/g, (character) => character === "-" ? "_h" : "_u")}`;
    const withGuard = (branchGuard, branchAssets) => branchAssets.length
        ? `<!--{if !isset($${branchGuard}) || !$${branchGuard}}--><!--{assign var="${branchGuard}" value=true scope="global"}-->${branchAssets.join("")}<!--{/if}-->`
        : "";
    const legacy = withGuard(guard, assets);
    let guardedAssets = legacy;
    if (hasNative) {
        const nativeScript = await injectScriptCss(files.get("mode.native.js"), new Map(), directory, false);
        const native = await Promise.all(nativeAssets.map((filename) => renderAsset(filename, nativeScript)));
        // _m cannot occur in an encoded Widget name (_h and _u are the only escapes).
        guardedAssets = `<!--{if isset($mode) && $mode == 'native'}-->${withGuard(`${guard}_mNative`, native)}<!--{else}-->${legacy}<!--{/if}-->`;
    }
    return `<noinclude>${readme.trimEnd()}</noinclude><includeonly>${guardedAssets}</includeonly>\n`;
};
