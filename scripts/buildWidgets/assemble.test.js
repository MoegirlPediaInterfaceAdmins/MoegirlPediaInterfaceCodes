import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { assembleWidget } from "./assemble.js";

const jsSlot = "<script><!-- WIDGET:JS --></script>";
const cssSlot = "<style><!-- WIDGET:CSS --></style>";
const js = "\nconst text = '$&';\n";
const css = "\n.example { color: red; }\n";
const scriptedCss = "mw.util.addCSS(`/* WIDGET:JS-CSS */`);";

test("assembles optional CSS and JS without changing wrapper, Smarty or whitespace", () => {
    const prefix = "<noinclude>说明</noinclude><includeonly><!--{if true}-->";
    const suffix = "<!--{/if}--></includeonly>\n";
    assert.equal(
        assembleWidget(prefix + cssSlot + jsSlot + suffix, js, css),
        `${prefix}<style>${css}</style><script>${js}</script>${suffix}`,
    );
    assert.equal(assembleWidget(jsSlot, js, null), `<script>${js}</script>`);
});

test("rejects missing, duplicate and misplaced assets", () => {
    assert.throws(() => assembleWidget("", js, null), /Missing marker for script.js/);
    assert.throws(() => assembleWidget(jsSlot + jsSlot, js, null), /exactly one JS/);
    assert.throws(() => assembleWidget("<!-- WIDGET:JS -->", js, null), /inside a <script>/);
    assert.throws(() => assembleWidget(cssSlot + jsSlot, js, null), /Missing CSS/);
    assert.throws(() => assembleWidget(jsSlot, js, css), /Missing marker for style.css/);
});

test("rejects invalid syntax or markup that closes an asset block", () => {
    assert.throws(() => assembleWidget(jsSlot, "const =", null), SyntaxError);
    assert.throws(() => assembleWidget(cssSlot + jsSlot, js, ".bad {"), /Unclosed block/);
    assert.throws(() => assembleWidget(jsSlot, "const text = '</SCRIPT>';", null), /markup boundary/);
    assert.throws(() => assembleWidget(cssSlot + jsSlot, js, "/* </style> */"), /markup boundary/);
});

test("preserves the existing CSS injection call and the exact CSS string", () => {
    const specialCss = `${css}.example::before { content: '\` \${text} \\2192'; }\n`;
    const result = assembleWidget(jsSlot, scriptedCss, specialCss);
    const received = [];
    runInNewContext(result.slice("<script>".length, -"</script>".length), {
        mw: { util: { addCSS: (value) => received.push(value) } },
    });
    assert.deepEqual(received, [specialCss]);
    assert.ok(!result.includes("<style>"));
});

test("rejects incomplete or conflicting CSS injection slots", () => {
    assert.throws(() => assembleWidget(jsSlot, scriptedCss, null), /Missing CSS asset/);
    assert.throws(() => assembleWidget(jsSlot, scriptedCss + scriptedCss, css), /exactly one CSS slot/);
    assert.throws(() => assembleWidget(cssSlot + jsSlot, scriptedCss, css), /exactly one CSS slot/);
    assert.throws(() => assembleWidget(jsSlot, "/* WIDGET:JS-CSS */", css), /exactly one CSS slot/);
    assert.throws(() => assembleWidget(jsSlot, scriptedCss, "/* </script> */"), /markup boundary/);
});

test("assembles a style-only widget without requiring JavaScript", () => {
    assert.equal(assembleWidget(cssSlot, null, css), `<style>${css}</style>`);
    assert.throws(() => assembleWidget(cssSlot + jsSlot, null, css), /Missing JS/);
});

test("reinserts iframe markup verbatim alongside JS and CSS", () => {
    const iframe = '<iframe src="https://example.invalid/embed" title="Example" sandbox loading="lazy">fallback</iframe>';
    const marker = "<!-- WIDGET:IFRAME -->";
    const template = `<includeonly>${cssSlot}${marker}${jsSlot}</includeonly>`;
    const baseline = assembleWidget(template.replace(marker, () => iframe), js, css);
    assert.equal(assembleWidget(template, js, css, iframe), baseline);
    assert.equal(assembleWidget(marker, null, null, iframe), iframe);
});

test("rejects missing, duplicate or malformed iframe slots", () => {
    const marker = "<!-- WIDGET:IFRAME -->";
    const iframe = "<iframe sandbox></iframe>";
    assert.throws(() => assembleWidget(marker, null, null), /exactly one IFRAME marker/);
    assert.throws(() => assembleWidget("", null, null, iframe), /Missing marker for iframe.html/);
    assert.throws(() => assembleWidget(marker + marker, null, null, iframe), /exactly one IFRAME marker/);
    assert.throws(() => assembleWidget(marker, null, null, "<iframe>"), /complete iframe markup/);
});

test("preserves named script positions, module mode, and style attributes", () => {
    const init = "<script><!-- WIDGET:JS:init --></script>";
    const module = '<script type="module"><!-- WIDGET:JS:module --></script>';
    const print = '<style media="print" title="x > y"><!-- WIDGET:CSS:print --></style>';
    const base = '<style media="screen"><!-- WIDGET:CSS --></style>';
    const template = `<includeonly>${init}<p>正文</p>${base}${module}${print}</includeonly>`;
    const files = new Map([
        ["script.init.js", "const init = true;"],
        ["script.module.js", "export const value = 1;"],
        ["style.print.css", "p { color: black; }"],
    ]);
    assert.equal(
        assembleWidget(template, null, css, null, files),
        `<includeonly><script>const init = true;</script><p>正文</p><style media="screen">${
            css}</style><script type="module">export const value = 1;</script>`
            + "<style media=\"print\" title=\"x > y\">p { color: black; }</style></includeonly>",
    );
});

test("rejects unbound slots and accidental asset relocation into attributes", () => {
    const slot = "<!-- WIDGET:JS:init -->";
    const files = new Map([["script.init.js", "const init = true;"]]);
    const body = `<script>${slot}</script>`;
    assert.throws(() => assembleWidget(body + body, null, null, null, files), /exactly one JS:init/);
    assert.throws(() => assembleWidget(body, null, null), /Missing JS:init asset/);
    assert.throws(() => assembleWidget(`<script src="app.js">${slot}</script>`, null, null, null, files), /external scripts/);
    assert.throws(() => assembleWidget(`<script type="application/json">${slot}</script>`, null, null, null, files), /data blocks/);
    assert.throws(() => assembleWidget('<style media="<!-- WIDGET:CSS -->"></style>', null, css), /inside a <style>/);
    assert.throws(() => assembleWidget('<div title="<!-- WIDGET:IFRAME -->"></div>', null, null, "<iframe></iframe>"), /standalone HTML comment/);
});
