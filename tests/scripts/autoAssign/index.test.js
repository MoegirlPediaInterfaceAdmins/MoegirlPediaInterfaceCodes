/* eslint-disable camelcase -- GitHub API 字段使用 snake_case */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { graphql, requestReviewers, getCollaboratorPermissionLevel, event, config } = vi.hoisted(() => ({
    graphql: vi.fn(),
    requestReviewers: vi.fn(),
    getCollaboratorPermissionLevel: vi.fn(),
    event: {},
    config: {},
}));
vi.mock("#modules/octokit.js", () => ({
    isInGithubActions: true,
    octokitBaseOptions: { owner: "Example", repo: "wiki" },
    octokit: { graphql, rest: { pulls: { requestReviewers }, repos: { getCollaboratorPermissionLevel } } },
}));
vi.mock("#modules/workflowEvent.js", () => ({ "default": () => event }));
vi.mock("#modules/yamlModule.js", () => ({ "default": { readFile: () => config } }));

const request = { owner: "Example", repo: "wiki", pull_number: 42 };
const response = (suggestions = ["alice", "bob"], codeOwner = false) => ({
    repository: { pullRequest: {
        isDraft: false,
        state: "OPEN",
        reviewRequests: { nodes: [{ asCodeOwner: codeOwner }] },
        suggestedReviewers: suggestions.map((login) => ({ reviewer: { login } })),
    } },
});
const run = () => expect(import("#scripts/autoAssign/index.js")).rejects.toThrow("exit 0");

beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    Object.assign(event, { action: "opened", number: 42, pull_request: { draft: false } });
    Object.assign(config, { addReviewers: true, fallbackReviewers: ["AnnAngela", "lovelyCARDINAL"] });
    graphql.mockResolvedValue(response());
    getCollaboratorPermissionLevel.mockResolvedValue({ data: { permission: "write" } });
    vi.spyOn(process, "exit").mockImplementation((code) => {
        throw new Error(`exit ${code}`);
    });
});
afterEach(() => vi.restoreAllMocks());

describe("autoAssign", () => {
    it("CODEOWNERS 已请求评审时不补派", async () => {
        graphql.mockResolvedValue(response(["alice"], true));
        await run();
        expect(requestReviewers).not.toHaveBeenCalled();
    });
    it("没有 CODEOWNERS 时最多请求两位推荐人", async () => {
        const data = response(["external", "bob", "alice", "carol"]);
        data.repository.pullRequest.reviewRequests.nodes.unshift(null);
        data.repository.pullRequest.suggestedReviewers.unshift(null, { reviewer: null });
        graphql.mockResolvedValue(data);
        getCollaboratorPermissionLevel.mockResolvedValueOnce({ data: { permission: "read" } })
            .mockResolvedValueOnce({ data: { permission: "admin" } });
        await run();
        expect(requestReviewers).toHaveBeenCalledTimes(2);
        expect(requestReviewers).toHaveBeenNthCalledWith(1, { ...request, reviewers: ["bob"] });
        expect(requestReviewers).toHaveBeenNthCalledWith(2, { ...request, reviewers: ["alice"] });
    });
    it("推荐被拒绝时尝试下一位", async () => {
        requestReviewers.mockRejectedValueOnce(Object.assign(new Error("422"), { status: 422 }));
        await run();
        expect(requestReviewers).toHaveBeenNthCalledWith(2, { ...request, reviewers: ["bob"] });
    });
    it.each([{ suggestions: [] }, { suggestions: ["external"] }])("无有效推荐 %j 时请求两名兜底 reviewer", async ({ suggestions }) => {
        graphql.mockResolvedValue(response(suggestions));
        getCollaboratorPermissionLevel.mockResolvedValue({ data: { permission: "read" } });
        await run();
        expect(requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: config.fallbackReviewers });
    });
    it("查询失败时同样兜底", async () => {
        graphql.mockRejectedValue(new Error("GraphQL unavailable"));
        await run();
        expect(requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: config.fallbackReviewers });
    });
    it.each(["draft", "synchronize", "disabled"])("跳过 %s", async (kind) => {
        if (kind === "draft") {
            event.pull_request.draft = true;
        } else if (kind === "synchronize") {
            event.action = kind;
        } else {
            config.addReviewers = false;
        }
        await run();
        expect(graphql).not.toHaveBeenCalled();
    });
});
