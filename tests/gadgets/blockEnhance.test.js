import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/blockEnhance/Gadget-blockEnhance.js", import.meta.url), "utf8");

const setup = (page, markup) => {
    const { window } = new JSDOM(`<div id="mw-content-text">${markup}</div>`, { runScripts: "outside-only" });
    onTestFinished(() => window.close());
    const post = vi.fn();
    const confirm = vi.fn().mockResolvedValue(false);
    const isIPv4Address = (value) => /^\d+\.\d+\.\d+\.\d+$/.test(value);
    Object.assign(window, {
        wgULS: (zh) => zh,
        oouiDialog: { confirm },
        mw: {
            config: { get: (key) => ({ wgCanonicalSpecialPageName: page, wgUserName: "Tester" })[key] },
            util: { isIPAddress: isIPv4Address, isIPv4Address, isIPv6Address: () => false },
            Title: { newFromText: (name) => ({ getNamespaceId: () => 2, getMainText: () => name }) },
            Api: class {
                post = post;
            },
        },
    });
    window.eval(source);
    return { window, document: window.document, post, confirm };
};

test.each(["Block", "InvestigateBlock"])("mounts accessible Codex CIDR fields on %s and preserves computation", (page) => {
    const target = page === "Block" ? '<input name="wpTarget">' : '<textarea name="wpTargets"></textarea>';
    const { document, window } = setup(page, `<form class="mw-htmlform">${target}</form>`);
    const panel = document.querySelector(".blockEnhance-layout > .blockEnhance-cidr.checkuser-show");
    const ipList = panel.querySelector(".cdx-text-area__textarea");
    const result = panel.querySelector(".cdx-text-input__input");
    expect(panel.querySelector('label[for="mw-checkuser-iplist"]')).not.toBeNull();
    expect(panel.querySelector('label[for="mw-checkuser-cidr-res"]')).not.toBeNull();
    ipList.value = "192.0.2.1\n192.0.2.2";
    ipList.dispatchEvent(new window.Event("input"));
    expect(result.value).toBe("192.0.2.0/30");
    expect(panel.querySelector("#mw-checkuser-ipnote").textContent).toBe("~4");
});

test("displays Codex progress only during permission lookup and preserves cancellation", async () => {
    const { document, window, post, confirm } = setup("Block", '<form class="mw-htmlform"><input name="wpTarget" value="Example"><button type="submit">封禁</button></form>');
    let finish;
    post.mockImplementation(() => new Promise((resolve) => {
        finish = resolve;
    }));
    const form = document.querySelector("form");
    const submit = vi.fn((event) => event.preventDefault());
    form.addEventListener("submit", submit);
    form.dispatchEvent(new window.SubmitEvent("submit", { bubbles: true, cancelable: true }));
    expect(document.querySelector('.blockEnhance-loading[role="status"] .cdx-progress-bar--inline')).not.toBeNull();
    expect(post).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
    finish({ query: { users: [{ name: "Example", rights: ["block", "unblockself"] }] } });
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(document.querySelector(".blockEnhance-loading")).toBeNull();
    expect(submit).not.toHaveBeenCalled();
});
