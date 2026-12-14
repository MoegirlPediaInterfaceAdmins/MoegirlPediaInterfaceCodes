import assert from "node:assert/strict";
import { mkdir, mkdtempDisposable, readFile, rmdir, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import { assembleWidget, isWidgetAsset } from "./assemble.js";
import { buildWidgets } from "./index.js";

const css = ".example { color: red; }";
const getScript = (markup, selector = "script") => {
    const script = JSDOM.fragment(markup).querySelector(selector);
    assert.ok(script, `Expected ${selector} in Widget output`);
    return script.textContent;
};
const assemble = (sources, overrides = {}) => assembleWidget({
    name: "NintendoFont",
    readme: "本页面是为模板{{tl|NintendoIcon}}编写的CSS。\n",
    sources,
    directory: process.cwd(),
    ...overrides,
});

test("keeps documentation separate from guarded asset tags", async () => {
    const result = await assemble([["script.js", "globalThis.result = '$&';"], ["style.css", css]]);
    assert.match(result, /^<noinclude>本页面是为模板\{\{tl\|NintendoIcon\}\}编写的CSS。<\/noinclude><includeonly><!--\{if !isset\(\$wgNintendoFont\) \|\| !\$wgNintendoFont\}--><!--\{assign var="wgNintendoFont" value=true scope="global"\}--><style>\.example \{ color: red; \}<\/style><script>/);
    assert.match(result, /<\/script><!--\{\/if\}--><\/includeonly>\n$/);
    const context = {};
    runInNewContext(getScript(result), context);
    assert.equal(context.result, "$&");
    await assert.rejects(assemble([], { readme: "<includeonly>body</includeonly>" }), /inclusion tags are generated/);
    await assert.rejects(assemble([], { readme: "<!--{ documentation marker" }), /documentation cannot contain Smarty or inline assets/);
    await assert.rejects(assemble([], { readme: "<style>.example { color: red; }</style>" }), /documentation cannot contain Smarty or inline assets/);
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
    assert.doesNotMatch(compiled, /<\/?(?:span|a|strong|b)\b/);
    const context = { target: "/example", left: 1, right: 2 };
    runInNewContext(compiled, context);
    assert.equal(context.fixed, "<span>标签</span>");
    assert.equal(context.dynamic, '<a href="/example">链</a>');
    assert.equal(context.escape, "\\<strong>");
    assert.equal(context.raw, "<b>\\n");
    assert.equal(context.comparison, true);
    await assert.rejects(
        assemble([["script.js", "globalThis.result = externalTag`<b>`;"]]),
        /raw tagged-template segments/,
    );
});

test("bundles ES modules at the production JavaScript target", async (context) => {
    const fixture = await mkdtempDisposable(join(tmpdir(), "widget-bundle-"));
    context.after(fixture.remove);
    await writeFile(join(fixture.path, "helper.js"), "export const read = () => { let value; return value ||= 3; };");
    const result = await assemble([["script.mjs", 'import { read } from "./helper.js"; globalThis.result = read();']], { directory: fixture.path });
    assert.match(result, /<script type="module">/);
    assert.doesNotMatch(result, /\bimport\b/);
    const browser = {};
    runInNewContext(getScript(result, 'script[type="module"]'), browser);
    assert.equal(browser.result, 3);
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
    assert.deepEqual(received, [css, injected]);
    assert.equal(JSDOM.fragment(result).querySelector("style"), null);
    await assert.rejects(assemble([["script.js", namedCall]]), /script\.dialog\.css requires/);
    await assert.rejects(assemble([["script.js", defaultCall + defaultCall], ["script.css", css]]), /exactly one matching/);
    await assert.rejects(assemble([["script.dialog.css", css]]), /Missing CSS string or template literal for script\.dialog\.css/);
});

test("discovers only one page style and one alternative script entry", async () => {
    assert.equal(isWidgetAsset("style.print.css"), false);
    assert.equal(isWidgetAsset("script.init.js"), false);
    assert.equal(isWidgetAsset("script.dialog.css"), true);
    await assert.rejects(assemble([["script.js", ""], ["script.mjs", ""]]), /either script\.js or script\.mjs/);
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
    assert.equal(context.result, injected);
    const esmResult = await assemble([
        ["script.mjs", "globalThis.result = globalThis.String.raw\u0060/* WIDGET:JS-CSS */\u0060;"],
        ["script.css", injected],
    ]);
    const esmContext = {};
    runInNewContext(getScript(esmResult, 'script[type="module"]'), esmContext);
    assert.equal(esmContext.result, injected);
    await assert.rejects(
        assemble([["script.js", "const tag = (s) => s[0]; globalThis.result = tag\u0060/* WIDGET:JS-CSS */\u0060;"], ["script.css", css]]),
        /Unsupported template tag/,
    );
});

test("rejects invalid CSS and nested inclusion tags", async () => {
    await assert.rejects(assemble([["style.css", ".bad {"]]), /Unclosed block/);
    await assert.rejects(assemble([["style.css", '.bad { content: "<includeonly>"; }']]), /Unexpected markup boundary/);
    await assert.rejects(assemble([["script.js", "/*! <!--{ */"]]), /Unexpected markup boundary/);
});

test("builds the same page through a directory link and Git for Windows' text checkout", async (context) => {
    const fixture = await mkdtempDisposable(join(tmpdir(), "widget-links-"));
    context.after(fixture.remove);
    const zh = join(fixture.path, "zh", "Shared");
    const commons = join(fixture.path, "commons");
    const output = join(fixture.path, "dist");
    await mkdir(zh, { recursive: true });
    await mkdir(join(commons, "Local"), { recursive: true });
    await writeFile(join(commons, "Local", "readme.wiki"), "Commons documentation\n");
    await writeFile(join(zh, "readme.wiki"), "Shared documentation\n");
    await writeFile(join(zh, "style.css"), css);
    await mkdir(join(fixture.path, "zh", "Custom"));
    await mkdir(join(commons, "Custom"));
    await writeFile(join(fixture.path, "zh", "Custom", "readme.wiki"), "zh documentation\n");
    await writeFile(join(fixture.path, "zh", "Custom", "style.css"), css);
    await writeFile(join(commons, "Custom", "readme.wiki"), "Custom documentation\n");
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
    await assert.rejects(readFile(join(output, "zh", "Shared.wikitext")), { code: "ENOENT" });
    const zhOutput = await readFile(join(output, "zh", "Shared.wiki"), "utf8");
    assert.equal(await readFile(join(output, "commons", "Shared.wiki"), "utf8"), zhOutput);
    assert.equal(await readFile(join(output, "commons", "GitCheckout.wiki"), "utf8"), zhOutput.replaceAll("wgShared", "wgGitCheckout"));
    assert.match(await readFile(join(output, "commons", "Custom.wiki"), "utf8"), /<noinclude>Custom documentation<\/noinclude><includeonly><!--\{if !isset\(\$wgCustom\).*<style>\.example/);
    assert.equal(await readFile(join(output, "commons", "Local.wiki"), "utf8"), "<noinclude>Commons documentation</noinclude><includeonly></includeonly>\n");

    await unlink(join(commons, "GitCheckout"));
    await buildWidgets(fixture.path, output);
    await assert.rejects(readFile(join(output, "commons", "GitCheckout.wiki")), { code: "ENOENT" });

    const invalidName = join(commons, "Invalid Widget");
    await mkdir(invalidName);
    await assert.rejects(buildWidgets(fixture.path, output), /Invalid Widget: invalid Widget name/);
    await rmdir(invalidName);

    await writeFile(join(commons, "Broken"), "../zh/DoesNotExist");
    await assert.rejects(buildWidgets(fixture.path, output), /Broken: expected a directory link/);
});
