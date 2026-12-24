/* eslint-disable camelcase -- GitHub API 字段使用 snake_case */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { graphql, requestReviewers, event, config } = vi.hoisted(() => ({
    graphql: vi.fn(),
    requestReviewers: vi.fn(),
    event: {},
    config: {},
}));
vi.mock("#modules/octokit.js", () => ({
    isInGithubActions: true,
    octokitBaseOptions: { owner: "Example", repo: "wiki" },
    octokit: { graphql, rest: { pulls: { requestReviewers } } },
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
    Object.assign(event, { action: "opened", number: 42, pull_request: { draft: false, user: { login: "author" } } });
    Object.assign(config, { addReviewers: true, fallbackReviewers: ["AnnAngela", "lovelyCARDINAL"] });
    graphql.mockResolvedValue(response());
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
        graphql.mockResolvedValue(response(["alice", "bob", "carol"]));
        await run();
        expect(requestReviewers).toHaveBeenCalledTimes(2);
        expect(requestReviewers).toHaveBeenNthCalledWith(1, { ...request, reviewers: ["alice"] });
        expect(requestReviewers).toHaveBeenNthCalledWith(2, { ...request, reviewers: ["bob"] });
    });
    it("推荐被拒绝时尝试下一位", async () => {
        requestReviewers.mockRejectedValueOnce(Object.assign(new Error("422"), { status: 422 }));
        await run();
        expect(requestReviewers).toHaveBeenNthCalledWith(2, { ...request, reviewers: ["bob"] });
    });
    it("无推荐时请求两名兜底 reviewer", async () => {
        graphql.mockResolvedValue(response([]));
        await run();
        expect(requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: config.fallbackReviewers });
    });
    it("兜底时不请求作者本人", async () => {
        graphql.mockResolvedValue(response([]));
        event.pull_request.user.login = "AnnAngela";
        await run();
        expect(requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["lovelyCARDINAL"] });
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
