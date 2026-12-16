import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/site-js/Gadget-site-js.js", import.meta.url), "utf8");
const tick = () => new Promise((resolve) => setImmediate(resolve));
const setup = (markup) => {
    const { window } = new JSDOM(markup, { url: "https://example.test/", runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const hooks = new Map();
    Object.assign(window, {
        $,
        mw: {
            config: { get: (key) => ({ wgUserGroups: [], wgAction: "view", wgNamespaceNumber: 0 })[key] },
            hook: (name) => {
                if (!hooks.has(name)) {
                    hooks.set(name, $.Callbacks("memory"));
                }
                return hooks.get(name);
            },
        },
        libRequestAnimationFrame: { LibRequestAnimationFrame: class { request = () => {}; } },
    });
    return window;
};

test("fixes initial images and lists without periodically querying the document", async () => {
    const window = setup(`
        <ul id="outside"><li>Outside</li></ul>
        <img id="legacy" src="//img.moegirl.org/a.png?q=1#anchor">
        <img id="unchanged" src="https://example.test/?ref=//img.moegirl.org/a.png">
        <main id="mw-content-text">
            <div class="mw-parser-output">
                <ol id="numbered" start="9"><li value="100">One</li><li>Two</li></ol>
                <ul class="gallery"><li>Gallery</li></ul>
            </div>
            <pre class="prettyprint"><ul id="code"><li>Example</li></ul></pre>
        </main>
    `);
    try {
        const { document } = window;
        const intervals = vi.spyOn(window, "setInterval");
        const scans = vi.spyOn(window.Element.prototype, "querySelectorAll");
        await window.eval(source);
        expect(document.getElementById("legacy").src).toBe("https://img.moegirl.org.cn/a.png?q=1#anchor");
        expect(document.getElementById("unchanged").src).toBe("https://example.test/?ref=//img.moegirl.org/a.png");
        expect(document.getElementById("numbered").dataset.lastMarginLeftMaxLength).toBe("101");
        expect(document.querySelector(".gallery").style.marginLeft).toBe("0.2em");
        expect(document.getElementById("code").style.marginLeft).toBe("1.2em");
        expect(document.getElementById("outside").style.marginLeft).toBe("");
        const contentScans = () => scans.mock.calls.filter(([selector]) => selector.startsWith("img[src*="));
        expect(contentScans()).toHaveLength(1);
        await tick();
        expect(intervals).not.toHaveBeenCalled();
        expect(contentScans()).toHaveLength(1);
        await window.eval(source);
        expect(contentScans()).toHaveLength(1);
        document.body.append(document.createElement("div"));
        await tick();
        expect(contentScans()).toHaveLength(2);
    } finally {
        window.close();
    }
});

test("processes changed sources, newly eligible markup and replacement content in scope", async () => {
    const window = setup('<main id="mw-content-text"><div class="mw-parser-output"></div></main>');
    try {
        const { document } = window;
        await window.eval(source);
        const scans = vi.spyOn(window.Element.prototype, "querySelectorAll");
        const fullScans = vi.spyOn(document, "querySelectorAll");
        const output = document.querySelector(".mw-parser-output");
        const list = document.createElement("ul");
        output.append(list);
        const image = document.createElement("img");
        document.body.prepend(image);
        image.src = "https://commons.moegirl.org/a.svg";
        await tick();
        expect(image.src).toBe("https://commons.moegirl.org.cn/a.svg");
        expect(list.style.marginLeft).toBe("1.2em");
        image.src = "https://img.moegirl.org/b.png";
        await tick();
        expect(image.src).toBe("https://img.moegirl.org.cn/b.png");

        const replacement = document.createElement("main");
        replacement.innerHTML = "<section><ul><li>Replacement</li></ul></section>";
        output.parentElement.replaceWith(replacement);
        await tick();
        const replacementList = replacement.querySelector("ul");
        expect(replacementList.style.marginLeft).toBe("");
        replacement.firstElementChild.className = "mw-parser-output";
        await tick();
        expect(replacementList.style.marginLeft).toBe("1.2em");

        const scoped = scans.mock.contexts.filter((_, index) => scans.mock.calls[index][0].startsWith("img[src*="));
        expect(scoped).toEqual([list, image, replacement, replacement.firstElementChild]);
        expect(fullScans).not.toHaveBeenCalled();
    } finally {
        window.close();
    }
});

test("updates only the affected ordered list when its numbering changes", async () => {
    const window = setup('<div class="mw-parser-output"><ol id="numbered" start="8"><li>One</li></ol><ol id="other"><li>Other</li></ol></div>');
    try {
        const { document } = window;
        await window.eval(source);
        const list = document.getElementById("numbered");
        const other = document.getElementById("other");
        const otherWrites = vi.spyOn(other, "setAttribute");
        const scans = vi.spyOn(document, "querySelectorAll");
        const item = document.createElement("li");
        expect(list.dataset.lastMarginLeftMaxLength).toBe("9");
        list.append(item);
        await tick();
        expect(list.dataset.lastMarginLeftMaxLength).toBe("10");
        expect(list.style.marginLeft).toBe("2.2em");
        item.value = 100;
        await tick();
        expect(list.dataset.lastMarginLeftMaxLength).toBe("100");
        item.remove();
        list.start = 1000;
        await tick();
        expect(list.dataset.lastMarginLeftMaxLength).toBe("1001");
        expect(list.style.marginLeft).toBe("3.2em");
        expect(otherWrites).not.toHaveBeenCalled();
        expect(scans).not.toHaveBeenCalled();
    } finally {
        window.close();
    }
});
