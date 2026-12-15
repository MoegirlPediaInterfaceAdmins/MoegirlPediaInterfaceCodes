import { describe, expect, it, vi } from "vitest";
import pushGeneratedCommits from "../../scripts/postCommit/pushGeneratedCommits.js";

const upstream = "origin/master";
const base = "base";
const createGit = (head, remoteTips) => {
    let trackingTip = base;
    return {
        fetch: vi.fn(() => {
            trackingTip = remoteTips.shift();
            return Promise.resolve();
        }),
        push: vi.fn().mockResolvedValue(undefined),
        revparse: vi.fn(([ref]) => Promise.resolve(ref === "HEAD" ? head : trackingTip)),
    };
};

describe("pushGeneratedCommits", () => {
    it("does not push when there are no generated commits", async () => {
        const git = createGit(base, [base]);
        expect(await pushGeneratedCommits(git, upstream, base)).toBe("unchanged");
        expect(git.push).not.toHaveBeenCalled();
    });

    it("pushes without forcing when upstream still matches the generation base", async () => {
        const git = createGit("generated", [base]);
        expect(await pushGeneratedCommits(git, upstream, base)).toBe("pushed");
        expect(git.push).toHaveBeenCalledExactlyOnceWith();
    });

    it("does not replay generated commits onto an advanced upstream", async () => {
        const git = createGit("generated", ["new-tip"]);
        expect(await pushGeneratedCommits(git, upstream, base)).toBe("stale");
        expect(git.fetch).toHaveBeenCalledExactlyOnceWith(["--prune"]);
        expect(git.push).not.toHaveBeenCalled();
    });

    it("detects an advanced upstream even when this job generated no commits", async () => {
        const git = createGit(base, ["new-tip"]);
        expect(await pushGeneratedCommits(git, upstream, base)).toBe("stale");
        expect(git.push).not.toHaveBeenCalled();
    });

    it("requests regeneration if upstream advanced between fetch and push", async () => {
        const git = createGit("generated", [base, "new-tip"]);
        git.push.mockRejectedValueOnce(new Error("non-fast-forward"));
        expect(await pushGeneratedCommits(git, upstream, base)).toBe("stale");
        expect(git.push).toHaveBeenCalledTimes(1);
    });

    it("recognizes a completed push even if the client lost the response", async () => {
        const git = createGit("generated", [base, "generated"]);
        git.push.mockRejectedValueOnce(new Error("connection lost"));
        expect(await pushGeneratedCommits(git, upstream, base)).toBe("pushed");
    });

    it("does not swallow a real push failure when upstream is unchanged", async () => {
        const git = createGit("generated", [base, base]);
        const error = new Error("permission denied");
        git.push.mockRejectedValueOnce(error);
        await expect(pushGeneratedCommits(git, upstream, base)).rejects.toBe(error);
    });
});
