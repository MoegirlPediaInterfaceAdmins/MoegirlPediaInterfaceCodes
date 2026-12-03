import assert from "node:assert/strict";
import { mkdir, mkdtempDisposable, readFile, symlink, unlink, writeFile } from "node:fs/promises";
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
    body: "",
    sources,
    directory: process.cwd(),
    ...overrides,
});

test("generates the inclusion tags, Smarty guard, and asset tags around separate docs and body", async () => {
    const body = '<iframe src="about:blank"></iframe>\n';
    const result = await assemble([["script.js", "globalThis.result = '$&';"], ["style.css", css]], { body });
    assert.match(result, /^<noinclude>本页面是为模板\{\{tl\|NintendoIcon\}\}编写的CSS。<\/noinclude><includeonly><iframe src="about:blank"><\/iframe>/);
    assert.match(result, /<\/iframe><!--\{if !isset\(\$wgNintendoFont\) \|\| !\$wgNintendoFont\}--><!--\{assign var="wgNintendoFont" value=true scope="global"\}--><style>\.example \{ color: red; \}<\/style><script>/);
    assert.match(result, /<\/script><!--\{\/if\}--><\/includeonly>\n$/);
    const context = {};
    runInNewContext(getScript(result), context);
    assert.equal(context.result, "$&");
    await assert.rejects(assemble([], { readme: "<includeonly>body</includeonly>" }), /inclusion tags are generated/);
});

test("bundles ES modules and lowers JavaScript to ES2020", async (context) => {
    const fixture = await mkdtempDisposable(join(tmpdir(), "widget-bundle-"));
    context.after(fixture.remove);
    await writeFile(join(fixture.path, "helper.js"), "export const read = () => { let value; return value ||= 3; };");
    const result = await assemble([["script.mjs", 'import { read } from "./helper.js"; globalThis.result = read();']], { directory: fixture.path });
    assert.match(result, /<script type="module">/);
    assert.doesNotMatch(result, /import|\|\|=/);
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
    await writeFile(join(commons, "Local", "readme.wikitext"), "Commons documentation\n");
    await writeFile(join(commons, "Local", "body.html"), "<p>Commons</p>\n");
    await writeFile(join(zh, "readme.wikitext"), "Shared documentation\n");
    await writeFile(join(zh, "style.css"), css);
    await mkdir(join(fixture.path, "zh", "Custom"));
    await mkdir(join(commons, "Custom"));
    await writeFile(join(fixture.path, "zh", "Custom", "readme.wikitext"), "zh documentation\n");
    await writeFile(join(fixture.path, "zh", "Custom", "style.css"), css);
    await writeFile(join(commons, "Custom", "readme.wikitext"), "Custom documentation\n");
    await writeFile(join(commons, "Custom", "body.html"), "<p>Custom</p>\n");
    await writeFile(join(commons, "GitCheckout"), "../zh/Shared");
    await symlink("../zh/Shared", join(commons, "Shared"), "dir").catch(async (error) => {
        if (process.platform !== "win32" || error.code !== "EPERM") {
            throw error;
        }
        await symlink(zh, join(commons, "Shared"), "junction");
    });

    await buildWidgets(fixture.path, output);
    const zhOutput = await readFile(join(output, "zh", "Shared.wikitext"), "utf8");
    assert.equal(await readFile(join(output, "commons", "Shared.wikitext"), "utf8"), zhOutput);
    assert.equal(await readFile(join(output, "commons", "GitCheckout.wikitext"), "utf8"), zhOutput.replaceAll("wgShared", "wgGitCheckout"));
    assert.match(await readFile(join(output, "commons", "Custom.wikitext"), "utf8"), /<p>Custom<\/p><!--\{if !isset\(\$wgCustom\).*<style>\.example/);
    assert.equal(await readFile(join(output, "commons", "Local.wikitext"), "utf8"), "<noinclude>Commons documentation</noinclude><includeonly><p>Commons</p></includeonly>\n");

    await unlink(join(commons, "GitCheckout"));
    await buildWidgets(fixture.path, output);
    await assert.rejects(readFile(join(output, "commons", "GitCheckout.wikitext")), { code: "ENOENT" });

    await writeFile(join(commons, "Broken"), "../zh/DoesNotExist");
    await assert.rejects(buildWidgets(fixture.path, output), /Broken: expected a directory link/);
});
