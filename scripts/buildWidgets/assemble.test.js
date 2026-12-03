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
    assert.throws(() => assembleWidget("", js, null), /exactly one JS/);
    assert.throws(() => assembleWidget(jsSlot + jsSlot, js, null), /exactly one JS/);
    assert.throws(() => assembleWidget("<!-- WIDGET:JS -->", js, null), /plain <script>/);
    assert.throws(() => assembleWidget(cssSlot + jsSlot, js, null), /Missing CSS/);
    assert.throws(() => assembleWidget(jsSlot, js, css), /exactly one CSS/);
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
