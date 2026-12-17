import { mkdir, mkdtempDisposable, readFile, readdir, rmdir, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test } from "vitest";
import { assembleWidget, isWidgetAsset } from "#scripts/buildWidgets/assemble.js";
import { buildWidgets } from "#scripts/buildWidgets/index.js";

const documentation = (purpose) => `Purpose:\n${purpose}\n\nFor:\n* [[Template:Widget]]\n`;

const css = ".example { color: red; }";
const getScript = (markup, selector = "script") => {
    const script = JSDOM.fragment(markup).querySelector(selector);
    expect(script, `Expected ${selector} in Widget output`).toBeTruthy();
    return script.textContent;
};
const assemble = (sources, overrides = {}) => assembleWidget({
    name: "NintendoFont",
    readme: documentation("本页面是为模板{{tl|NintendoIcon}}编写的CSS。"),
    sources,
    directory: process.cwd(),
    ...overrides,
});

test("keeps documentation separate from guarded asset tags", async () => {
    const result = await assemble([["script.js", "globalThis.result = '$&';"], ["style.css", css]]);
    expect(result).toMatch(/^<noinclude>Purpose:\n本页面是为模板\{\{tl\|NintendoIcon\}\}编写的CSS。\n\nFor:\n\* \[\[Template:Widget\]\]<\/noinclude><includeonly><!--\{if !isset\(\$wgNintendoFont\) \|\| !\$wgNintendoFont\}--><!--\{assign var="wgNintendoFont" value=true scope="global"\}--><style>\.example \{ color: red; \}<\/style><script>/);
    expect(result).toMatch(/<\/script><!--\{\/if\}--><\/includeonly>\n$/);
    const context = {};
    runInNewContext(getScript(result), context);
    expect(context.result).toBe("$&");
    await expect(assemble([], { readme: "<includeonly>body</includeonly>" })).rejects.toThrow(/inclusion tags are generated/);
    await expect(assemble([], { readme: "<!--{ documentation marker" })).rejects.toThrow(/documentation cannot contain Smarty or inline assets/);
    await expect(assemble([], { readme: "<style>.example { color: red; }</style>" })).rejects.toThrow(/documentation cannot contain Smarty or inline assets/);
});

test("protects HTML-like strings from the Widget parser after minification", async () => {
    const dollar = "$";
    const code = [
        `globalThis.fixed = \`<${dollar}{"span"}>标签</${dollar}{"span"}>\`;`,
        `globalThis.dynamic = \`<a href="${dollar}{target}">链</a>\`;`,
        'globalThis.escape = "\\\\<strong>";',
        `globalThis.raw = String.raw\`${dollar}{"<b>"}\\n\`;`,
        "globalThis.comparison = left < right;",
    ].join("\n");
    const result = await assemble([["script.js", code]]);
    const compiled = getScript(result);
    expect(compiled).not.toMatch(/<\/?(?:span|a|strong|b)\b/);
    const context = { target: "/example", left: 1, right: 2 };
    runInNewContext(compiled, context);
    expect(context.fixed).toBe("<span>标签</span>");
    expect(context.dynamic).toBe('<a href="/example">链</a>');
    expect(context.escape).toBe("\\<strong>");
    expect(context.raw).toBe("<b>\\n");
    expect(context.comparison).toBe(true);
    await expect(
        assemble([["script.js", "globalThis.result = externalTag`<b>`;"]]),
    ).rejects.toThrow(/raw tagged-template segments/);
});

test("bundles ES modules at the production JavaScript target", async () => {
    const fixture = await mkdtempDisposable(join(tmpdir(), "widget-bundle-"));
    onTestFinished(() => fixture.remove());
    await writeFile(join(fixture.path, "helper.js"), "export const read = () => { let value; return value ||= 3; };");
    const result = await assemble([["script.mjs", 'import { read } from "./helper.js"; globalThis.result = read();']], { directory: fixture.path });
    expect(result).toMatch(/<script type="module">/);
    expect(result).not.toMatch(/\bimport\b/);
    const browser = {};
    runInNewContext(getScript(result, 'script[type="module"]'), browser);
    expect(browser.result).toBe(3);
});

test("injects the default and named CSS through their own JS calls", async () => {
    const defaultCall = "mw.util.addCSS(\u0060/* WIDGET:JS-CSS */\u0060);";
    const namedCall = 'mw.util.addCSS("/* WIDGET:JS-CSS:dialog */");';
    const script = `${namedCall}${defaultCall}`;
    const dollar = "$";
    const injected = `.example::before { content: '\` ${dollar}{text} \\2192'; }`;
    const result = await assemble([["script.js", script], ["script.css", injected], ["script.dialog.css", css]]);
    const received = [];
    runInNewContext(getScript(result), {
        mw: { util: { addCSS: (value) => received.push(value) } },
    });
    expect(received).toEqual([css, injected]);
    expect(JSDOM.fragment(result).querySelector("style")).toBeNull();
    await expect(assemble([["script.js", namedCall]])).rejects.toThrow(/script\.dialog\.css requires/);
    await expect(assemble([["script.js", defaultCall + defaultCall], ["script.css", css]])).rejects.toThrow(/exactly one matching/);
    await expect(assemble([["script.dialog.css", css]])).rejects.toThrow(/Missing CSS string or template literal for script\.dialog\.css/);
});

test("discovers only one page style and one alternative script entry", async () => {
    expect(isWidgetAsset("style.print.css")).toBe(false);
    expect(isWidgetAsset("script.init.js")).toBe(false);
    expect(isWidgetAsset("script.dialog.css")).toBe(true);
    await expect(assemble([["script.js", ""], ["script.mjs", ""]])).rejects.toThrow(/either script\.js or script\.mjs/);
});

test("builds native and legacy resources into one page with mutually exclusive modes and independent guards", async () => {
    const fixture = await mkdtempDisposable(join(tmpdir(), "widget-mode-"));
    onTestFinished(() => fixture.remove());
    const directory = join(fixture.path, "zh", "TextToggleDisplay");
    const output = join(fixture.path, "dist");
    const legacy = [["script.js", 'globalThis.started = "legacy";'], ["style.css", css]];
    const nativeCss = ".native { color: blue; }";
    const native = [["mode.native.js", 'globalThis.started = "native";'], ["mode.native.css", nativeCss]];
    await mkdir(directory, { recursive: true });
    await mkdir(join(fixture.path, "commons"));
    await writeFile(join(directory, "readme.wiki"), documentation("Two modes"));
    for (const [name, source] of [...legacy, ...native]) {
        await writeFile(join(directory, name), source);
    }
    await buildWidgets(fixture.path, output);
    expect(await readdir(join(output, "zh"))).toEqual(["TextToggleDisplay.wiki"]);
    const result = await readFile(join(output, "zh", "TextToggleDisplay.wiki"), "utf8");
    const start = "<includeonly><!--{if isset($mode) && $mode == 'native'}-->";
    expect(result.startsWith(`<noinclude>${documentation("Two modes").trimEnd()}</noinclude>${start}`)).toBe(true);
    expect(JSDOM.fragment(result).querySelectorAll("script,style")).toHaveLength(4);
    const [nativeBranch, legacyBranch] = result.split(start)[1].split("<!--{else}-->");
    expect(nativeBranch).toContain('<!--{if !isset($wgTextToggleDisplay_mNative) || !$wgTextToggleDisplay_mNative}--><!--{assign var="wgTextToggleDisplay_mNative" value=true scope="global"}-->');
    expect(legacyBranch).toContain('<!--{if !isset($wgTextToggleDisplay) || !$wgTextToggleDisplay}--><!--{assign var="wgTextToggleDisplay" value=true scope="global"}-->');
    expect(legacyBranch).toMatch(/<\/script><!--\{\/if\}--><!--\{\/if\}--><\/includeonly>\n$/);
    for (const [branch, mode, style] of [[nativeBranch, "native", nativeCss], [legacyBranch, "legacy", css]]) {
        const parsed = JSDOM.fragment(branch);
        expect(parsed.querySelectorAll("script,style")).toHaveLength(2);
        expect(parsed.querySelector("style").textContent).toBe(style);
        const context = {};
        runInNewContext(getScript(branch), context);
        expect(context.started).toBe(mode);
    }
    expect(isWidgetAsset("mode.other.js")).toBe(false);
    expect(isWidgetAsset("mode.native.mjs")).toBe(false);
    await expect(assemble([...legacy, native[0]])).rejects.toThrow(/together with a legacy script/);
    await expect(assemble(native)).rejects.toThrow(/together with a legacy script/);
    await expect(assemble([...legacy, ...native], { readme: "Purpose:\n模式。\n\nOnly for:\n* [[Example]]" })).rejects.toThrow(/cannot be combined/);
    await expect(assemble([...legacy, native[0], ["mode.native.css", '.bad { content: "<includeonly>"; }']])).rejects.toThrow(/Unexpected markup boundary in mode.native.css/);
});

test("preserves raw CSS escapes in String.raw templates and rejects unsupported tags", async () => {
    const dollar = "$";
    const injected = `.example::before { content: '\` ${dollar}{text} \\2192'; }`;
    const result = await assemble([
        ["script.js", "globalThis.result = String.raw\u0060/* WIDGET:JS-CSS */\u0060;"],
        ["script.css", injected],
    ]);
    const context = {};
    runInNewContext(getScript(result), context);
    expect(context.result).toBe(injected);
    const esmResult = await assemble([
        ["script.mjs", "globalThis.result = globalThis.String.raw\u0060/* WIDGET:JS-CSS */\u0060;"],
        ["script.css", injected],
    ]);
    const esmContext = {};
    runInNewContext(getScript(esmResult, 'script[type="module"]'), esmContext);
    expect(esmContext.result).toBe(injected);
    await expect(
        assemble([["script.js", "const tag = (s) => s[0]; globalThis.result = tag\u0060/* WIDGET:JS-CSS */\u0060;"], ["script.css", css]]),
    ).rejects.toThrow(/Unsupported template tag/);
});

test("rejects invalid CSS and nested inclusion tags", async () => {
    await expect(assemble([["style.css", ".bad {"]])).rejects.toThrow(/Unclosed block/);
    await expect(assemble([["style.css", '.bad { content: "<includeonly>"; }']])).rejects.toThrow(/Unexpected markup boundary/);
    await expect(assemble([["script.js", "/*! <!--{ */"]])).rejects.toThrow(/Unexpected markup boundary/);
});

test("builds the same page through a directory link and Git for Windows' text checkout", async () => {
    const fixture = await mkdtempDisposable(join(tmpdir(), "widget-links-"));
    onTestFinished(() => fixture.remove());
    const zh = join(fixture.path, "zh", "Shared");
    const commons = join(fixture.path, "commons");
    const output = join(fixture.path, "dist");
    await mkdir(zh, { recursive: true });
    await mkdir(join(commons, "Local"), { recursive: true });
    await writeFile(join(commons, "Local", "readme.wiki"), documentation("Commons documentation"));
    await writeFile(join(zh, "readme.wiki"), documentation("Shared documentation"));
    await writeFile(join(zh, "style.css"), css);
    await mkdir(join(fixture.path, "zh", "Custom"));
    await mkdir(join(commons, "Custom"));
    await writeFile(join(fixture.path, "zh", "Custom", "readme.wiki"), documentation("zh documentation"));
    await writeFile(join(fixture.path, "zh", "Custom", "style.css"), css);
    await writeFile(join(commons, "Custom", "readme.wiki"), documentation("Custom documentation"));
    await writeFile(join(commons, "GitCheckout"), "../zh/Shared");
    await symlink("../zh/Shared", join(commons, "Shared"), "dir").catch(async (error) => {
        if (process.platform !== "win32" || error.code !== "EPERM") {
            throw error;
        }
        await symlink(zh, join(commons, "Shared"), "junction");
    });

    await mkdir(join(output, "zh"), { recursive: true });
    await writeFile(join(output, "zh", "Shared.wikitext"), "old output");
    await writeFile(join(fixture.path, "zh", ".DS_Store"), "ignored");
    await buildWidgets(fixture.path, output);
    await expect(readFile(join(output, "zh", "Shared.wikitext"))).rejects.toMatchObject({ code: "ENOENT" });
    const zhOutput = await readFile(join(output, "zh", "Shared.wiki"), "utf8");
    expect(await readFile(join(output, "commons", "Shared.wiki"), "utf8")).toBe(zhOutput);
    expect(await readFile(join(output, "commons", "GitCheckout.wiki"), "utf8")).toBe(zhOutput.replaceAll("wgShared", "wgGitCheckout"));
    expect(await readFile(join(output, "commons", "Custom.wiki"), "utf8")).toMatch(/<noinclude>Purpose:\nCustom documentation\n\nFor:\n\* \[\[Template:Widget\]\]<\/noinclude><includeonly><!--\{if !isset\(\$wgCustom\).*<style>\.example/);
    expect(await readFile(join(output, "commons", "Local.wiki"), "utf8")).toBe(`<noinclude>${documentation("Commons documentation").trimEnd()}</noinclude><includeonly></includeonly>\n`);

    await unlink(join(commons, "GitCheckout"));
    await buildWidgets(fixture.path, output);
    await expect(readFile(join(output, "commons", "GitCheckout.wiki"))).rejects.toMatchObject({ code: "ENOENT" });

    const invalidName = join(commons, "Invalid Widget");
    await mkdir(invalidName);
    await expect(buildWidgets(fixture.path, output)).rejects.toThrow(/Invalid Widget: invalid Widget name/);
    await rmdir(invalidName);

    await writeFile(join(commons, "Broken"), "../zh/DoesNotExist");
    await expect(buildWidgets(fixture.path, output)).rejects.toThrow(/Broken: expected a directory link/);
});

test("validates multiline purpose, caller type, and restricted page titles", async () => {
    const valid = "Purpose:\n第一行\n第二行\n\nFor:\n* [[Template:Example]]\n* [[MediaWiki:Example]]\n";
    expect(await assemble([], { readme: valid })).toMatch(/第一行\n第二行/);
    for (const invalid of [
        "Purpose:\n测试\n\nOnly for:\n* [[Template:首页]] <!-- guard: subpages -->\n",
        valid.replace("Purpose:\n第一行\n第二行", "Purpose:"),
        "Purpose:\n测试\n\nOnly for:\n* [[Example]] <!-- guard: pageid=42 -->\n",
        valid.replace("* [[Template:Example]]", "* [[Example]]"),
        `${valid}\nOnly for:\n* [[Example]] <!-- guard: title -->\n`,
        "Purpose:\n测试\n\nOnly for:\n",
    ]) {
        await expect(assemble([], { readme: invalid })).rejects.toThrow();
    }
});

test("does not emit a guard for a documentation-only Widget", async () => {
    const readme = "Purpose:\n限定页面。\n\nOnly for:\n* [[Example]]\n";
    const result = await assemble([], { readme });
    expect(result).toMatch(/<includeonly><\/includeonly>\n$/);
});

test("scopes scripts and CSS by page before any side effect", async () => {
    const readme = [
        "Purpose:",
        "限定页面的交互与样式。",
        "",
        "Only for:",
        "* [[Example]]",
        "* [[Example page]]",
        "* [[:Category:Example]]",
        "* [[Help:NospzGothicMoe字体小工具]]",
        "* [[Template:首页/示例]]",
    ].join("\n");
    const result = await assemble([["script.js", "globalThis.started = true;"], ["style.css", css]], { readme });
    expect(JSDOM.fragment(result).querySelector("style")).toBeNull();
    const script = getScript(result);
    expect(script).not.toMatch(/wgArticleId|location/);
    for (const [hostname, pageId, pageName, allowed, lateConfig] of [
        ["zh.moegirl.org.cn", 42, "Example", true, false],
        ["zh.moegirl.org.cn", 0, "Category:Example", true, false],
        ["zh.moegirl.org.cn", 42, "Renamed", false, false],
        ["zh.moegirl.org.cn", 365556, "User:Honoka55/NospzGothicMoe", false, false],
        ["zh.moegirl.org.cn", 0, "Help:NospzGothicMoe字体小工具", true, false],
        ["mzh.moegirl.org.cn", 0, "Example_page", true, true],
        ["zh.moegirl.org.cn", 99, "Template:首页/示例", true, false],
        ["zh.moegirl.org.cn", 99, "Template:首页/未列子页", false, false],
        ["zh.moegirl.org.cn", 99, "Unrelated", false, false],
        ["commons.moegirl.org.cn", 42, "Example_page", true, false],
        ["ja.moegirl.org.cn", 42, "Example", true, false],
        ["ja.moegirl.org.cn", 42, "Renamed", false, false],
        ["example.org", 42, "Example", true, false],
    ]) {
        const { window } = new JSDOM("", { url: `https://${hostname}`, runScripts: "outside-only" });
        const mw = { config: { get: (key) => ({ wgArticleId: pageId, wgPageName: pageName })[key] } };
        if (!lateConfig) {
            window.mw = mw;
        }
        window.eval(script);
        if (lateConfig) {
            expect(window.started).toBeUndefined();
            window.mw = mw;
            expect(Array.from(window.RLQ, ([module]) => module)).toEqual(["mediawiki.base"]);
            for (const [module, start] of window.RLQ) {
                if (module === "mediawiki.base") {
                    start();
                }
            }
        }
        expect(window.started).toBe(allowed ? true : undefined);
        expect(window.document.querySelector("style")?.textContent).toBe(allowed ? css : undefined);
        window.close();
    }
});

test("uses the wiki's title normalization for namespace aliases and capitalization", async () => {
    const readme = "Purpose:\n限定页面。\n\nOnly for:\n* [[help:example page]]\n";
    const script = getScript(await assemble([["script.js", "globalThis.started = true;"], ["style.css", css]], { readme }));
    for (const [pageName, allowed] of [
        ["Help:Example_page", true],
        ["Help:Example_page/archive", false],
        ["Example_page", false],
    ]) {
        const { window } = new JSDOM("", { url: "https://zh.moegirl.org.cn", runScripts: "outside-only" });
        const modules = [];
        const parsed = [];
        window.mw = {
            config: { get: () => pageName },
            loader: { using: (module) => {
                modules.push(module);
                window.mw.Title = { newFromText: (title) => {
                    parsed.push(title);
                    return { getPrefixedDb: () => "Help:Example_page" };
                } };
                return Promise.resolve();
            } },
        };
        window.eval(script);
        expect(window.started).toBeUndefined();
        await Promise.resolve();
        expect(modules).toEqual(["mediawiki.Title"]);
        expect(parsed).toEqual(["help:example_page"]);
        expect(window.started).toBe(allowed ? true : undefined);
        expect(window.document.querySelector("style")?.textContent).toBe(allowed ? css : undefined);
        window.close();
    }
});

test("warns and leaves restricted assets unloaded if MediaWiki title loading fails", async () => {
    const readme = "Purpose:\nRestricted page.\n\nOnly for:\n* [[help:example page]]\n";
    const script = getScript(await assemble([["script.js", "globalThis.started = true;"], ["style.css", css]], { readme }));
    const { window } = new JSDOM("", { url: "https://zh.moegirl.org.cn", runScripts: "outside-only" });
    const error = new Error("module unavailable");
    const warnings = [];
    window.console.warn = (...args) => warnings.push(args);
    window.mw = {
        config: { get: () => "Help:Example_page" },
        loader: { using: () => Promise.reject(error) },
    };
    window.eval(script);
    await Promise.resolve();
    expect(warnings).toEqual([["Widget:NintendoFont: unable to load mediawiki.Title for page scope", error]]);
    expect(window.started).toBeUndefined();
    expect(window.document.querySelector("style")).toBeNull();
    window.close();
});
