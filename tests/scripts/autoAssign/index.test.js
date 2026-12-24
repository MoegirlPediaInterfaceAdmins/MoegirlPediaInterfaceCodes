/* eslint-disable camelcase -- GitHub REST payload 的字段是 snake_case */
import { describe, expect, it, vi } from "vitest";
import { assignReviewers } from "#scripts/autoAssign/reviewer.js";

const repo = { owner: "Example", repo: "wiki" };
const config = { addReviewers: true, fallbackTeam: "interface-admin" };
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
const run = (api) => assignReviewers(api.octokit, repo, config, 42);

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
