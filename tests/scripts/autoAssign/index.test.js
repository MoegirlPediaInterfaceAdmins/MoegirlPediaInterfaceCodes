/* eslint-disable camelcase -- GitHub REST payload 的字段是 snake_case */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ api: {}, event: {}, config: {} }));
vi.mock("#modules/octokit.js", () => ({ isInGithubActions: true, octokit: { graphql: (...args) => mocks.api.graphql(...args), rest: { pulls: { requestReviewers: (...args) => mocks.api.rest.pulls.requestReviewers(...args) } } }, octokitBaseOptions: { owner: "Example", repo: "wiki" } }));
vi.mock("#modules/workflowEvent.js", () => ({ "default": () => mocks.event }));
vi.mock("#modules/yamlModule.js", () => ({ "default": { readFile: () => mocks.config } }));

class ExitSentinel extends Error {
    constructor(code) {
        super(`process.exit(${code})`);
        this.exitCode = code;
    }
}

let exitSpy;
beforeEach(() => {
    vi.resetModules();
    mocks.event = { action: "opened", number: 42, pull_request: { draft: false } };
    mocks.config = { addReviewers: true, fallbackTeam: "interface-admin" };
    exitSpy = vi.spyOn(process, "exit").mockImplementation((code) => {
        throw new ExitSentinel(code);
    });
});
afterEach(() => exitSpy.mockRestore());

const repo = { owner: "Example", repo: "wiki" };
const request = { ...repo, pull_number: 42 };
const mockApi = ({ suggestions = ["alice", "bob"], codeOwner = false, manual = false, pr = {} } = {}) => {
    const pullRequest = {
        isDraft: false,
        state: "OPEN",
        reviewRequests: { nodes: [...codeOwner ? [{ asCodeOwner: true }] : [], ...manual ? [{ asCodeOwner: false }] : []] },
        suggestedReviewers: suggestions.map((login) => ({ reviewer: { login } })),
        ...pr,
    };
    const graphql = vi.fn(() => ({ repository: { pullRequest } }));
    const requestReviewers = vi.fn();
    return { octokit: { graphql, rest: { pulls: { requestReviewers } } }, graphql, requestReviewers };
};
const run = async (api) => {
    mocks.api = api.octokit;
    await expect(import("#scripts/autoAssign/index.js")).rejects.toMatchObject({ exitCode: 0 });
};

describe("GitHub 原生评审分配", () => {
    it("已由 CODEOWNERS 请求评审时不补派", async () => {
        const api = mockApi({ codeOwner: true, manual: true });
        await run(api);
        expect(api.graphql).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("asCodeOwner"), { ...repo, number: 42 });
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
    it("没有 CODEOWNERS 请求时直接采用推荐名单的第一位", async () => {
        const api = mockApi();
        await run(api);
        expect(api.graphql).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("suggestedReviewers"), { ...repo, number: 42 });
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["alice"] });
    });
    it("已有普通人工 reviewer 仍走推荐流程", async () => {
        const api = mockApi({ manual: true, suggestions: ["bob"] });
        await run(api);
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["bob"] });
    });
    it("没有推荐时由 Team 兜底", async () => {
        const api = mockApi({ suggestions: [] });
        await run(api);
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, team_reviewers: ["interface-admin"] });
    });
    it("推荐请求被拒绝时尝试下一位", async () => {
        const api = mockApi();
        api.requestReviewers.mockRejectedValueOnce(Object.assign(new Error("422"), { status: 422 }));
        await run(api);
        expect(api.requestReviewers).toHaveBeenNthCalledWith(1, { ...request, reviewers: ["alice"] });
        expect(api.requestReviewers).toHaveBeenNthCalledWith(2, { ...request, reviewers: ["bob"] });
    });
    it("所有推荐被拒绝时由 Team 兜底", async () => {
        const api = mockApi();
        api.requestReviewers.mockRejectedValueOnce(Object.assign(new Error("422"), { status: 422 }))
            .mockRejectedValueOnce(Object.assign(new Error("403"), { status: 403 }));
        await run(api);
        expect(api.requestReviewers).toHaveBeenNthCalledWith(3, { ...request, team_reviewers: ["interface-admin"] });
    });
    it("GraphQL 查询失败时由 Team 兜底", async () => {
        const api = mockApi();
        api.graphql.mockRejectedValue(new Error("GraphQL unavailable"));
        await run(api);
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, team_reviewers: ["interface-admin"] });
    });
    it.each([{ isDraft: true }, { state: "MERGED" }, { state: "CLOSED" }])("跳过不再待审的 PR: %j", async (pr) => {
        const api = mockApi({ pr });
        await run(api);
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
});

describe("autoAssign entry", () => {
    it.each(["opened", "ready_for_review"])("%s 非草稿调用分派流程", async (action) => {
        const api = mockApi();
        mocks.event.action = action;
        await run(api);
        expect(api.graphql).toHaveBeenCalledTimes(1);
    });
    it.each([{ action: "opened", number: 42, pull_request: { draft: true } }, { action: "synchronize", number: 42 }, { action: "opened" }])("无效事件跳过", async (event) => {
        const api = mockApi();
        mocks.event = event;
        await run(api);
        expect(api.graphql).not.toHaveBeenCalled();
    });
    it("关闭 reviewer 开关不执行", async () => {
        const api = mockApi();
        mocks.config.addReviewers = false;
        await run(api);
        expect(api.graphql).not.toHaveBeenCalled();
    });
});
