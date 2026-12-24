/* eslint-disable camelcase -- GitHub 事件 payload 的字段是 snake_case */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ assignReviewers: vi.fn(), event: {}, config: { addReviewers: true } }));
vi.mock("#modules/octokit.js", () => ({ isInGithubActions: true, octokit: {}, octokitBaseOptions: {} }));
vi.mock("#modules/workflowEvent.js", () => ({ "default": () => mocks.event }));
vi.mock("#modules/yamlModule.js", () => ({ "default": { readFile: () => mocks.config } }));
vi.mock("#scripts/autoAssign/reviewer.js", () => ({ assignReviewers: mocks.assignReviewers }));

class ExitSentinel extends Error {
    constructor(code) {
        super(`process.exit(${code})`);
        this.exitCode = code;
    }
}

let exitSpy;
beforeEach(() => {
    vi.resetModules();
    mocks.assignReviewers.mockClear();
    mocks.config = { addReviewers: true };
    exitSpy = vi.spyOn(process, "exit").mockImplementation((code) => {
        throw new ExitSentinel(code);
    });
});
afterEach(() => exitSpy.mockRestore());

describe("autoAssign entry", () => {
    it.each(["opened", "ready_for_review"])("%s 非草稿调用分派流程", async (action) => {
        mocks.event = { action, number: 42, pull_request: { draft: false } };
        await expect(import("#scripts/autoAssign/index.js")).rejects.toMatchObject({ exitCode: 0 });
        expect(mocks.assignReviewers).toHaveBeenCalledExactlyOnceWith({}, {}, mocks.config, 42);
    });
    it.each([{ action: "opened", number: 42, pull_request: { draft: true } }, { action: "synchronize", number: 42 }, { action: "opened" }])("无效事件跳过", async (event) => {
        mocks.event = event;
        await expect(import("#scripts/autoAssign/index.js")).rejects.toMatchObject({ exitCode: 0 });
        expect(mocks.assignReviewers).not.toHaveBeenCalled();
    });
    it("关闭 reviewer 开关不执行", async () => {
        mocks.event = { action: "opened", number: 42 };
        mocks.config = { addReviewers: false };
        await expect(import("#scripts/autoAssign/index.js")).rejects.toMatchObject({ exitCode: 0 });
        expect(mocks.assignReviewers).not.toHaveBeenCalled();
    });
});
