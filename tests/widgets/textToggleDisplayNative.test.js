import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

const source = await readFile(new URL("../../widgets/zh/TextToggleDisplay/mode.native.js", import.meta.url), "utf8");
const choice = (key, text) => `<div class="native-choice-option" data-choice-key="${key}"><span class="native-choice-caption">${text}</span></div>`;
const panel = (key, text) => `<div class="native-choice-panel" data-choice-key="${key}">${text}</div>`;
const group = `<section class="native-choice">${choice("0-0", "A")}${choice("0-1", "B")}
    ${panel("0-0", `A reply ${choice("1-0", "inner A")}${choice("1-1", "inner B")}
        ${panel("1-0", "inner A reply")}${panel("1-1", "inner B reply")}`)}
    ${panel("0-1", "B reply")}<p>Continuing the story</p></section>`;

let window;
afterEach(() => window?.close());

const hasSelectorQuery = "selector(:has(*))";
const initialize = (html, supportsHas = true) => {
    ({ window } = new JSDOM(html, { runScripts: "outside-only" }));
    window.CSS = { supports: vi.fn((query) => query === hasSelectorQuery ? supportsHas : query === "(display: grid)") };
    let onContent;
    window.mw = {
        hook: () => ({
            // MediaWiki hook is synchronous and exposes add(callback).
            // eslint-disable-next-line promise/prefer-await-to-callbacks
            add: (callback) => {
                onContent = callback;
            },
        }),
    };
    window.eval(source);
    const [[, load]] = window.RLQ;
    load();
    onContent?.([window.document.body]);
    return onContent;
};

it("initializes independent native radio groups in identical instances and preserves nested state", () => {
    const onContent = initialize(group + group);
    const { document } = window;
    const [first, second] = document.querySelectorAll(".native-choice");
    const [outerA, outerB, innerA, innerB] = first.querySelectorAll("input");
    const [secondA, secondB] = second.querySelectorAll("input");
    expect(new Set(Array.from(document.querySelectorAll("input"), (input) => input.id)).size).toBe(8);
    expect(outerA.name).toBe(outerB.name);
    expect(outerA.name).not.toBe(secondA.name);
    expect(outerA.name).not.toBe(innerA.name);
    expect(outerA.checked).toBe(true);
    expect(secondA.checked).toBe(true);
    expect(document.getElementById(outerB.getAttribute("aria-labelledby")).textContent).toBe("B");

    innerB.click();
    outerB.click();
    expect(innerB.checked).toBe(true);
    expect(innerA.checked).toBe(false);
    expect(outerB.checked).toBe(true);
    expect(secondA.checked).toBe(true);
    expect(secondB.checked).toBe(false);
    outerA.click();
    expect(innerB.checked).toBe(true);
    expect(first.querySelector("p").textContent).toBe("Continuing the story");
    onContent([first, document.body]);
    expect(document.querySelectorAll("input")).toHaveLength(8);
    expect(document.querySelectorAll("style")).toHaveLength(2);
});

it("applies each generated hide rule to exactly its registered panels as radios change", () => {
    const multipleTargets = group.replace("<p>Continuing", `${panel("0-1", "Second B reply")}<p>Continuing`);
    initialize(multipleTargets + group);
    const { document } = window;
    const [root, otherRoot] = document.querySelectorAll(".native-choice");
    const panels = Array.from(root.querySelectorAll(".native-choice-panel"));
    const options = Array.from(root.querySelectorAll(".native-choice-option"));
    const rules = Array.from(root.querySelector("style").sheet.cssRules);
    expect(rules).toHaveLength(options.length);

    const assertPanelMatches = () => {
        for (const [index, rule] of rules.entries()) {
            const option = options[index];
            const radio = option.querySelector("input");
            const targets = panels.filter((target) => target.dataset.choiceKey === option.dataset.choiceKey);
            expect(targets.length).toBeGreaterThan(0);
            expect(rule.style.getPropertyValue("display")).toBe("none");
            const matching = Array.from(document.querySelectorAll(rule.selectorText));
            expect(matching).toEqual(radio.checked ? [] : targets);
        }
    };
    assertPanelMatches();
    expect(panels.filter((target) => target.dataset.choiceKey === "0-1")).toHaveLength(2);
    root.querySelector('.native-choice-option[data-choice-key="0-1"] input').click();
    root.querySelector('.native-choice-option[data-choice-key="1-1"] input').click();
    assertPanelMatches();
    expect(otherRoot.querySelector('.native-choice-option[data-choice-key="0-0"] input').checked).toBe(true);
});

it("keeps all replies readable for malformed or unsupported markup", () => {
    initialize(group.replace('data-choice-key="1-1">inner B reply', 'data-choice-key="2-1">inner B reply'));
    expect(window.document.querySelectorAll("input,style,[data-native-choice-target]")).toHaveLength(0);
    expect(window.document.querySelector(".native-choice-panel").textContent).toContain("A reply");
    window.close();
    initialize(group, false);
    expect(window.CSS.supports).toHaveBeenCalledExactlyOnceWith(hasSelectorQuery);
    expect(window.CSS.supports("(display: grid)")).toBe(true);
    expect(window.document.querySelectorAll("input,style,[data-native-choice-target]")).toHaveLength(0);
    expect(window.document.body.textContent).toContain("inner B reply");
    expect(window.document.body.textContent).toContain("B reply");
});

it("uses one explicit default and leaves malformed or unlabelled regions untouched", () => {
    const explicit = group.replace('data-choice-key="0-1"><span', 'data-choice-key="0-1" data-choice-default="1"><span');
    const conflicting = explicit.replace('data-choice-key="0-0"><span', 'data-choice-key="0-0" data-choice-default="1"><span');
    const unlabelled = group.replace(">inner A</span>", "> </span>");
    const nonstandardDefault = explicit.replace('data-choice-default="1"', 'data-choice-default="true"');
    const withIcon = group.replace(">inner A</span>", '><img alt="Inner A" src="badge.png"></span>');
    initialize(explicit + conflicting + unlabelled + nonstandardDefault + withIcon);
    const [good, duplicate, missing, invalid, icon] = window.document.querySelectorAll(".native-choice");

    const checked = good.querySelector(".native-choice-option[data-choice-key='0-1'] input");
    expect(checked?.checked).toBe(true);
    for (const root of [duplicate, missing, invalid]) {
        expect(root.querySelectorAll("input,style,[data-native-choice-target]")).toHaveLength(0);
    }
    const iconInput = icon.querySelector(".native-choice-option[data-choice-key='1-0'] input");
    expect(iconInput?.checked).toBe(true);
    expect(window.document.getElementById(iconInput.getAttribute("aria-labelledby")).querySelector("img").alt).toBe("Inner A");
});

it("does not consume choices belonging to a nested invocation", () => {
    initialize(group.replace("<p>Continuing the story</p>", group));
    const [outer, nested] = window.document.querySelectorAll(".native-choice");
    expect(outer.querySelectorAll("input")).toHaveLength(8);
    expect(nested.querySelectorAll("input")).toHaveLength(4);
    const outerInput = outer.querySelector("input");
    const nestedInput = nested.querySelector("input");
    expect(outerInput.name).not.toBe(nestedInput.name);
    expect(outerInput.checked).toBe(true);
    expect(nestedInput.checked).toBe(true);
});
