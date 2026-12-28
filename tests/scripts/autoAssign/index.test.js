/* eslint-disable camelcase -- GitHub API 字段使用 snake_case */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { graphql, requestReviewers, workflowEvent, config } = vi.hoisted(() => ({
    graphql: vi.fn(),
    requestReviewers: vi.fn(),
    workflowEvent: vi.fn(),
    config: { writers: ["alice", "bob", "carol"], admins: ["AnnAngela", "lovelyCARDINAL"] },
}));
vi.mock("#modules/octokit.js", () => ({
    isInGithubActions: true,
    octokitBaseOptions: { owner: "Example", repo: "wiki" },
    octokit: { graphql, rest: { pulls: { requestReviewers } } },
}));
vi.mock("#modules/workflowEvent.js", () => ({ "default": workflowEvent }));
vi.mock("#modules/yamlModule.js", () => ({ "default": { readFile: () => config } }));

const request = { owner: "Example", repo: "wiki", pull_number: 42 };
const response = (suggestions = ["alice", "bob"], codeOwner = false, requested = []) => ({
    repository: { pullRequest: {
        isDraft: false,
        state: "OPEN",
        reviewRequests: { nodes: [{ asCodeOwner: codeOwner }, ...requested.map((login) => ({ asCodeOwner: false, requestedReviewer: { login } }))] },
        suggestedReviewers: suggestions.map((login) => ({ reviewer: { login } })),
    } },
});
const run = () => expect(import("#scripts/autoAssign/index.js")).rejects.toThrow("exit 0");

beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    workflowEvent.mockReturnValue({ action: "opened", number: 42, pull_request: { draft: false, user: { login: "lovelyCARDINAL" } } });
    graphql.mockResolvedValue(response());
    vi.spyOn(process, "exit").mockImplementation((code) => {
        throw new Error(`exit ${code}`);
    });
});
afterEach(() => vi.restoreAllMocks());

describe("autoAssign", () => {
    it.each([["opened", true], ["synchronize", false]])("跳过非评审事件（%s，draft=%s）", async (action, draft) => {
        workflowEvent.mockReturnValue({ action, number: 42, pull_request: { draft } });
        await run();
        expect(graphql).not.toHaveBeenCalled();
        expect(requestReviewers).not.toHaveBeenCalled();
    });
    it("CODEOWNERS 已请求评审时不补派", async () => {
        graphql.mockResolvedValue(response(["alice"], true));
        await run();
        expect(requestReviewers).not.toHaveBeenCalled();
    });
    it("没有 CODEOWNERS 时请求全部符合名单的用户", async () => {
        const data = response(["external", "bob", "AnnAngela", "alice", "carol", "lovelyCARDINAL"]);
        data.repository.pullRequest.reviewRequests.nodes.unshift(null);
        data.repository.pullRequest.suggestedReviewers.unshift(null, { reviewer: null });
        graphql.mockResolvedValue(data);
        await run();
        expect(requestReviewers).toHaveBeenCalledTimes(1);
        const [options] = requestReviewers.mock.calls[0];
        expect(options).toMatchObject(request);
        expect([...options.reviewers].sort()).toEqual(["AnnAngela", "alice", "bob", "carol"]);
    });
    it("推荐名单里已被请求的人不再重复请求", async () => {
        graphql.mockResolvedValue(response(["alice", "bob"], false, ["alice"]));
        await run();
        expect(requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["bob"] });
    });
    it("推荐名单里的人都被请求过时不走兜底", async () => {
        workflowEvent.mockReturnValue({ action: "opened", number: 42, pull_request: { draft: false, user: { login: "dave" } } });
        graphql.mockResolvedValue(response(["alice"], false, ["alice"]));
        await run();
        expect(requestReviewers).not.toHaveBeenCalled();
    });
    it("兜底名单里已被请求的人不再重复请求", async () => {
        workflowEvent.mockReturnValue({ action: "opened", number: 42, pull_request: { draft: false, user: { login: "dave" } } });
        graphql.mockResolvedValue(response(["external"], false, ["AnnAngela"]));
        await run();
        expect(requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["lovelyCARDINAL"] });
    });
    it("符合条件的人都已被请求时不发请求", async () => {
        graphql.mockResolvedValue(response([], false, ["AnnAngela"]));
        await run();
        expect(requestReviewers).not.toHaveBeenCalled();
    });
    it("无有效推荐时请求兜底 reviewer，排除 PR 作者", async () => {
        graphql.mockResolvedValue(response(["external", "lovelyCARDINAL"]));
        await run();
        expect(requestReviewers).toHaveBeenCalledWith({ ...request, reviewers: ["AnnAngela"] });
    });
    it("查询失败时同样兜底", async () => {
        graphql.mockRejectedValue(new Error("GraphQL unavailable"));
        await run();
        expect(requestReviewers).toHaveBeenCalledWith({ ...request, reviewers: ["AnnAngela"] });
    });
});
