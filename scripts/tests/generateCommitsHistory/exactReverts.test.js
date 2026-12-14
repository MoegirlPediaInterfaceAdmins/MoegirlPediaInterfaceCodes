import { describe, expect, it, vi } from "vitest";
import { findExactRevertPairs } from "../../generateCommitsHistory/exactReverts.js";

const base = "0".repeat(40);
const original = "a".repeat(40);
const undo = "b".repeat(40);
const redo = "c".repeat(40);
const subject = "docs(Widget): update Purpose (#1306)";
const source = { hash: original, parents: [base], subject, body: "" };
const revert = { hash: undo, parents: [original], subject: `Revert "${subject}" (#1308)`, body: `This reverts commit ${original}.` };
const changed = new Map([["widgets/zh/Test/readme.wiki", ["100644", "100644", "abc", "def"]]]);

describe("exact revert matching", () => {
    it("matches a verified full reversal by SHA or exact quoted PR subject", async () => {
        const read = vi.fn(async () => changed);
        const ancestor = vi.fn(async () => true);
        expect(await findExactRevertPairs([revert, source], read, ancestor)).toEqual([[original, undo]]);
        expect(read).toHaveBeenNthCalledWith(1, base, original);
        expect(read).toHaveBeenNthCalledWith(2, original, undo, true);
        expect(await findExactRevertPairs([{ ...revert, body: "" }, source], read, ancestor)).toEqual([[original, undo]]);
    });

    it("keeps both contributions when the revert also modifies a different file", async () => {
        const extra = new Map([...changed, ["README.md", ["100644", "100644", "old", "new"]]]);
        const read = async (_parent, _hash, inverse) => inverse ? extra : changed;
        expect(await findExactRevertPairs([revert, source], read, async () => true)).toEqual([]);
    });

    it("keeps an ambiguous title, missing target, or a target outside the ancestry", async () => {
        const read = vi.fn(async () => changed);
        const ancestor = async () => true;
        expect(await findExactRevertPairs([{ ...revert, body: "" }, source, { ...source, hash: redo }], read, ancestor)).toEqual([]);
        expect(await findExactRevertPairs([revert], read, ancestor)).toEqual([]);
        expect(await findExactRevertPairs([revert, source], read, async () => false)).toEqual([]);
        expect(read).not.toHaveBeenCalled();
    });

    it("leaves overlapping pairs and merge commits counted", async () => {
        const restate = { hash: redo, parents: [undo], subject: "Revert the revert", body: `This reverts commit ${undo}.` };
        const read = async () => changed;
        const ancestor = async () => true;
        expect(await findExactRevertPairs([restate, revert, source], read, ancestor)).toEqual([]);
        expect(await findExactRevertPairs([revert, { ...source, parents: [base, redo] }], read, ancestor)).toEqual([]);
    });
});
