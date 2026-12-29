import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { test } from "vitest";

const gadget = await readFile(new URL("../../src/gadgets/quickMoveThread/Gadget-quickMoveThread.js", import.meta.url), "utf8");
const success = { edit: { result: "Success" } };

const setup = (edit, wikitext = "== Thread ==\nText") => {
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
            Api: class {
                get = () => Promise.resolve({ parse: { wikitext: { "*": wikitext }, revid: 42 } });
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

test("only the latest source notice is retained, regardless of destination", async () => {
    const { dialog, writes } = setup(() => success, "== Thread ==\n{{movedfrom|1=Talk:Target#Thread}}\n\n{{Movedfrom|Talk:Other#Thread}}\n\nText");
    await dialog.doMove();
    assert.equal(writes[0].section, "new");
    assert.equal(writes[0].text, "{{movedfrom|1=Talk:Source#Thread}}\n\nText");
    assert.equal(writes[1].text, "== Thread ==\n{{movedto|1=Talk:Target#Thread}}");
});
