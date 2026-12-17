import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

const [textToggleSource, stringSearchSource] = await Promise.all(["TextToggleDisplay", "StringSearch"]
    .map((name) => readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8")));

let window;
afterEach(() => window?.close());

it("applies documented TextToggleDisplay styles and synchronizes mirrored radio groups", () => {
    const button = (id) => `<span data-key="${id}"><span class="textToggleDisplayButtonLabelText on">On</span><span class="textToggleDisplayButtonLabelText off">Off</span></span>`;
    const group = `<div class="textToggleDisplayButtons" data-key-0="@radio" data-value-0="1" data-key-1="@default" data-value-1="story1">${button("story1")}${button("story2")}</div>`;
    ({ window } = new JSDOM(`
        ${group}${group}
        <div class="textToggleDisplay" data-id="story1">Story 1</div>
        <div class="textToggleDisplay" data-id="story2">Story 2</div>
        <div class="textToggleDisplayStyle" data-key-0="story1" data-value-0="color: red; font-weight: 700; position: fixed" data-key-1="unused"></div>
        <div class="textToggleDisplayButtonsStyle" data-key-0="story1@on" data-value-0="opacity: 0.6" data-key-1="story1@off" data-value-1="border-left-width: 1px; border-color: red"></div>
    `, { runScripts: "outside-only" }));
    window.$ = jQueryFactory(window);
    window.CSS ??= { escape: (value) => value };
    window.eval(textToggleSource);
    const [[module, initialize]] = window.RLQ;
    expect(module).toBe("jquery");
    initialize();
    const { document } = window;
    const [first, second] = document.querySelectorAll(".textToggleDisplay");
    const labels = document.querySelectorAll('.textToggleDisplayButtonLabel[data-id="story1"]');
    expect(first.classList.contains("hidden")).toBe(false);
    expect(first.style.color).toBe("red");
    expect(first.style.fontWeight).toBe("700");
    expect(first.style.position).toBe("");
    expect(labels[0].style.opacity).toBe("0.6");
    expect(second.classList.contains("hidden")).toBe(true);
    document.querySelector('.textToggleDisplayButtonInput[data-id="story2"]').click();
    expect(first.classList.contains("hidden")).toBe(true);
    expect(second.classList.contains("hidden")).toBe(false);
    expect(document.querySelectorAll('.textToggleDisplayButtonInput[data-id="story2"]:checked')).toHaveLength(2);
    expect(labels[0].style.borderLeftWidth).toBe("1px");
});

it.each([false, true])("preserves shared targets and the selected radio option (reverse: %s)", (reverse) => {
    ({ window } = new JSDOM(`
        <div class="textToggleDisplayButtons" data-key-0="@radio" data-value-0="1"
            data-key-1="@default" data-value-1="a$b" ${reverse ? 'data-key-2="@reverse" data-value-2="1"' : ""}>
            <span data-order="0" data-key="a$b"><span class="on">A and B</span></span>
            <span data-order="1" data-key="b"><span class="on">B</span></span>
            <span data-order="2" data-key="b$c"><span class="on">B and C</span></span>
        </div>
        <div class="textToggleDisplay" data-id="left"></div>
        <div class="textToggleDisplay" data-id="a"></div>
        <div class="textToggleDisplay" data-id="b"></div>
        <div class="textToggleDisplay" data-id="c"></div>
        <div class="textToggleDisplay" data-id="right"></div>
    `, { runScripts: "outside-only" }));
    window.$ = jQueryFactory(window);
    window.CSS ??= { escape: (value) => value };
    window.eval(textToggleSource);
    const [[, initialize]] = window.RLQ;
    initialize();
    const { document } = window;
    const [first, shared, last, cancel] = document.querySelectorAll(".textToggleDisplayButtons input");
    const [left, a, b, c, right] = document.querySelectorAll(".textToggleDisplay");
    const isOn = (target) => target.classList.contains("textToggleDisplay-on");

    expect(first.checked).toBe(true);
    expect(shared.checked).toBe(false);
    expect(isOn(b)).toBe(!reverse);
    last.click();
    expect(last.checked).toBe(true);
    expect(shared.checked).toBe(false);
    expect(isOn(a)).toBe(reverse);
    expect(isOn(b)).toBe(!reverse);
    expect(isOn(c)).toBe(!reverse);
    expect(left.classList.contains("textToggleDisplay-before-on")).toBe(reverse);
    expect(right.classList.contains("textToggleDisplay-after-on")).toBe(!reverse);

    shared.closest("label").querySelector("span").click();
    expect(shared.checked).toBe(true);
    expect(isOn(b)).toBe(!reverse);
    expect(right.classList.contains("textToggleDisplay-after-on")).toBe(reverse);
    cancel.click();
    expect(cancel.checked).toBe(true);
    expect([a, b, c].some(isOn)).toBe(false);
    expect(left.classList.contains("textToggleDisplay-before-on")).toBe(false);
    expect(right.classList.contains("textToggleDisplay-after-on")).toBe(false);
});

it("reruns StringSearch on new parameters and sends regular expressions only to the Worker", async () => {
    ({ window } = new JSDOM(`
        <p id="sample">AAA aa 123</p>
        <span class="stringSearch" data-selector="#sample" data-search="A"> -- </span>
        <span class="stringSearch" data-selector="#sample"> -- </span>
        <span class="stringSearch" data-selector="#sample" data-search="/a/i"> -- </span>
        <span class="stringSearch" data-selector="#sample" data-search="/aa/iy"> -- </span>
    `, { runScripts: "outside-only" }));
    Reflect.defineProperty(window.HTMLElement.prototype, "innerText", {
        get() {
            return this.textContent;
        },
    });
    const interval = vi.spyOn(window, "setInterval").mockReturnValue(0);
    let workerSource;
    window.URL.createObjectURL = () => "blob:test-worker";
    window.URL.revokeObjectURL = vi.fn();
    window.Blob = class {
        constructor(parts) {
            [workerSource] = parts;
        }
    };
    const postMessage = vi.fn();
    const terminate = vi.fn();
    const failure = { search: undefined };
    window.Worker = class {
        constructor() {
            this.scope = {
                postMessage: (data) => queueMicrotask(() => this.onmessage({ data })),
            };
            runInNewContext(workerSource, { self: this.scope });
        }

        postMessage(data) {
            postMessage(data);
            if (failure.search === data.search) {
                throw new Error("Worker unavailable");
            }
            this.scope.onmessage({ data });
        }

        terminate = terminate;
    };
    window.eval(stringSearchSource);
    window.RLQ[0]();
    const [[runAgain]] = interval.mock.calls;
    const [first, second, third, fourth] = window.document.querySelectorAll(".stringSearch");
    await vi.waitFor(() => expect(fourth.textContent).toBe("1"));
    expect(first.textContent).toBe("3");
    expect(third.textContent).toBe("5");
    expect(postMessage.mock.calls.map(([{ search }]) => search)).toEqual(["/a/i", "/aa/iy"]);
    second.dataset.search = "\\d";
    await Promise.resolve();
    await runAgain();
    expect(postMessage).toHaveBeenCalledWith({ search: "\\d", texts: ["AAA aa 123"] });
    expect(second.textContent).toBe("3");
    failure.search = "/a/i";
    window.document.querySelector("#sample").textContent = "AAA aa 1234";
    await Promise.resolve();
    await runAgain();
    expect(second.textContent).toBe("4");
    expect(third.textContent).toBe(" -- ");
    expect(fourth.textContent).toBe("1");
    expect(terminate).toHaveBeenCalled();
    first.remove();
    window.document.querySelector("#sample").textContent = "x 42";
    await Promise.resolve();
    await runAgain();
    expect(second.textContent).toBe("2");
});

it("preserves and updates StringSearch counters nested in an existing counter", async () => {
    ({ window } = new JSDOM(`
        <p id="sample">AAA bb</p>
        <span id="parent" class="stringSearch" data-selector="#sample" data-search="A"> -- </span>
    `, { runScripts: "outside-only" }));
    Reflect.defineProperty(window.HTMLElement.prototype, "innerText", {
        get() {
            return this.textContent;
        },
    });
    const interval = vi.spyOn(window, "setInterval").mockReturnValue(0);
    window.eval(stringSearchSource);
    window.RLQ[0]();
    const [[runAgain]] = interval.mock.calls;
    const parent = window.document.getElementById("parent");
    await vi.waitFor(() => expect(parent.textContent).toBe("3"));
    const child = window.document.createElement("span");
    child.className = "stringSearch";
    child.dataset.selector = "#sample";
    parent.append(child);
    await Promise.resolve();
    await runAgain();
    expect(child.textContent).toBe(" -- ");
    child.dataset.search = "b";
    parent.setAttribute("data-search", "z");
    await Promise.resolve();
    await runAgain();
    expect(parent.firstChild.data).toBe("0");
    expect(child.textContent).toBe("2");
    expect(parent.contains(child)).toBe(true);
});
