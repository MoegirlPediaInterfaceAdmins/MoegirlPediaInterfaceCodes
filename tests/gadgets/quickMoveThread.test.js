import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { test } from "vitest";

const gadget = await readFile(new URL("../../src/gadgets/quickMoveThread/Gadget-quickMoveThread.js", import.meta.url), "utf8");
const success = { edit: { result: "Success" } };

const setup = (edit, get = () => ({ parse: { wikitext: { "*": "== Thread ==\nText" }, revid: 42 } })) => {
    let dialog;
    const writes = [];
    runInNewContext(gadget, {
        $: (arg) => typeof arg === "function" ? arg() : { appendTo: () => {}, append: () => {}, each: () => {} },
        OO: {
            ui: {
                ProcessDialog: class {},
                WindowManager: class {
                    addWindows = (windows) => {
                        [dialog] = windows;
                    };
                },
            },
        },
        LocalObjectStorage: class {},
        mw: {
            config: {
                get: () => ({ wgRevisionId: 42, wgNamespaceNumber: 1, wgPageName: "Talk:Source", wgRestrictionEdit: [], wgUserName: "Tester" }),
            },
            Title: { newFromText: (title) => ({ getPrefixedDb: () => title.replaceAll(" ", "_") }) },
            Api: class {
                get = (params) => Promise.resolve(get(params));
                postWithToken = (_, params) => {
                    writes.push(params);
                    return new Promise((resolve) => resolve(edit(params)));
                };
            },
        },
        window: { libDiscussionUtil: { onContentChange: () => {} } },
        wgULS: (zh) => zh,
        console: { log: () => {}, error: () => {} },
    });
    assert.ok(dialog);
    Object.assign(dialog, { section: 2, anchor: "Thread", target: "Talk:Target" });
    return { dialog, writes };
};

test("a source edit conflict reports the saved copy and blocks a second destination write", async () => {
    const { dialog, writes } = setup(({ section }) => {
        if (section === "new") {
            return success;
        }
        throw "editconflict";
    });

    await assert.rejects(dialog.doMove(), /已复制到「Talk:Target」.*编辑冲突/);
    dialog.target = "Talk:Other";
    await assert.rejects(dialog.doMove(), /已复制到「Talk:Target」.*编辑冲突/);
    assert.deepEqual(writes.map(({ title, section, baserevid }) => [title, section, baserevid]), [
        ["Talk:Target", "new", undefined],
        ["Talk:Source", 2, 42],
    ]);
});

test("an ambiguous destination failure blocks retry and never edits the source", async () => {
    const { dialog, writes } = setup(() => {
        throw "http";
    });

    await assert.rejects(dialog.doMove(), /无法确认「Talk:Target」是否已保存/);
    await assert.rejects(dialog.doMove(), /无法确认「Talk:Target」是否已保存/);
    assert.equal(writes.length, 1);
});

test("an explicit destination rejection allows selecting a new destination", async () => {
    const { dialog, writes } = setup(({ title }) => {
        if (title === "Talk:Target") {
            throw "protectedpage";
        }
        return success;
    });

    await assert.rejects(dialog.doMove(), (error) => error === "protectedpage");
    dialog.target = "Talk:Other";
    await dialog.doMove();
    assert.deepEqual(writes.map(({ title }) => title), ["Talk:Target", "Talk:Other", "Talk:Source"]);
});

test("an explicit edit Failure does not update the source and permits a manual retry", async () => {
    const { dialog, writes } = setup(({ title }) => title === "Talk:Target" ? { edit: { result: "Failure" } } : success);

    await assert.rejects(dialog.doMove(), /目标页拒绝保存讨论串，原页面未更改/);
    assert.deepEqual(writes.map(({ title }) => title), ["Talk:Target"]);
    dialog.target = "Talk:Other";
    await dialog.doMove();
    assert.deepEqual(writes.map(({ title }) => title), ["Talk:Target", "Talk:Other", "Talk:Source"]);
});

test("permission to create a target can be denied without blocking another destination", async () => {
    const { dialog, writes } = setup(({ title }) => {
        if (title === "Talk:Target") {
            throw "cantcreate";
        }
        return success;
    });

    await assert.rejects(dialog.doMove(), (error) => error === "cantcreate");
    dialog.target = "Talk:Other";
    await dialog.doMove();
    assert.deepEqual(writes.map(({ title }) => title), ["Talk:Target", "Talk:Other", "Talk:Source"]);
});

test("an unrecognized edit response still blocks a retry", async () => {
    const { dialog, writes } = setup(() => ({ edit: {} }));

    await assert.rejects(dialog.doMove(), /无法确认「Talk:Target」是否已保存/);
    await assert.rejects(dialog.doMove(), /无法确认「Talk:Target」是否已保存/);
    assert.equal(writes.length, 1);
});

test("overlapping moves in the same dialog append only one copy", async () => {
    const { dialog, writes } = setup(() => success);

    const first = dialog.doMove();
    const second = dialog.doMove();
    await assert.rejects(second, /无法确认「Talk:Target」是否已保存/);
    await first;
    assert.deepEqual(writes.map(({ title }) => title), ["Talk:Target", "Talk:Source"]);
});

const returnMove = (placeholder, sections = [{ index: "7", anchor: "Thread" }]) => setup(() => success, ({ page, prop }) => {
    if (page === "Talk:Source") {
        return { parse: { wikitext: { "*": "== Thread ==\n{{movedfrom|1=Talk:Target#Thread}}\n\n{{movedfrom|1=Talk:Other#Thread}}\n\nText" }, revid: 42 } };
    }
    if (prop === "sections|revid") {
        return { parse: { sections, revid: 41 } };
    }
    return { parse: { wikitext: { "*": placeholder }, revid: 41 } };
});

test("moving back replaces the original movedto section, discarding all old movedfrom notices", async () => {
    const { dialog, writes } = returnMove("== Thread ==\n{{movedto|1=Talk:Source#Thread}}");
    await dialog.doMove();
    assert.deepEqual(writes.map(({ title, section, baserevid, text }) => [title, section, baserevid, text]), [
        ["Talk:Target", "7", 41, "== Thread ==\n{{movedfrom|1=Talk:Source#Thread}}\n\nText"],
        ["Talk:Source", 2, 42, "== Thread ==\n{{movedto|1=Talk:Target#Thread}}"],
    ]);
});

test("moving back does not replace an occupied section", async () => {
    const { dialog, writes } = returnMove("== Thread ==\n{{movedto|1=Talk:Source#Thread}}\nA reply");
    await assert.rejects(dialog.doMove(), /原页面的移动提示已变化/);
    assert.equal(writes.length, 0);
});

test("moving back after the original placeholder was archived appends without a self-reference", async () => {
    const { dialog, writes } = returnMove("", []);
    await dialog.doMove();
    assert.equal(writes[0].section, "new");
    assert.equal(writes[0].text, "{{movedfrom|1=Talk:Source#Thread}}\n\nText");
});

test("moving to a third page also discards all old movedfrom notices", async () => {
    const { dialog, writes } = returnMove("");
    dialog.target = "Talk:New";
    await dialog.doMove();
    assert.equal(writes[0].section, "new");
    assert.equal(writes[0].text, "{{movedfrom|1=Talk:Source#Thread}}\n\nText");
});
