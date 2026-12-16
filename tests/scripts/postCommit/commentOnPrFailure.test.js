/* eslint-disable camelcase -- GitHub Actions payload and environment fields */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createComment, getJobLogsForWorkflowRun, listJobsForWorkflowRun, paginate } = vi.hoisted(() => ({
    createComment: vi.fn(),
    getJobLogsForWorkflowRun: vi.fn(),
    listJobsForWorkflowRun: vi.fn(),
    paginate: vi.fn(),
}));
const runLink = "https://github.com/test/repo/actions/runs/123";

vi.mock("@actions/core", () => ({ startGroup: vi.fn(), endGroup: vi.fn() }));
vi.mock("#modules/octokit.js", () => ({
    isInGithubActions: true,
    octokit: {
        paginate,
        rest: { actions: { getJobLogsForWorkflowRun, listJobsForWorkflowRun }, issues: { createComment } },
    },
    octokitBaseOptions: { owner: "test", repo: "repo" },
    workflowLink: "https://github.com/test/repo/actions/runs/123",
}));
vi.mock("#modules/workflowEvent.js", () => ({ "default": () => Promise.resolve({ pull_request: { number: 42 } }) }));

describe("commentOnPrFailure", () => {
    beforeEach(() => {
        vi.resetModules();
        vi.stubEnv("GITHUB_RUN_ID", "123");
        vi.stubEnv("GITHUB_RUN_NUMBER", "9");
        vi.stubEnv("NEEDS", JSON.stringify({ postCommit: { result: "failure" }, linter_test: { result: "failure" } }));
        vi.spyOn(process, "exit").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
    });

    it("uses the paginated jobs, lists failed steps, and links to the job even without logs", async () => {
        paginate.mockResolvedValueOnce([
            { id: 4, name: "linter_test", conclusion: "success" },
            {
                id: 5,
                name: "linter_test",
                conclusion: "failure",
                html_url: "https://example.test/not-the-job",
                steps: [
                    { number: 1, name: "Install", conclusion: "success" },
                    { number: 2, name: "Run eslint", conclusion: "failure" },
                    { number: 3, name: "Run tsc", conclusion: "failure" },
                ],
            },
        ]);
        getJobLogsForWorkflowRun.mockRejectedValueOnce(new Error("logs unavailable"));

        await import("#scripts/postCommit/commentOnPrFailure.js");

        expect(paginate).toHaveBeenCalledWith(listJobsForWorkflowRun, { owner: "test", repo: "repo", run_id: "123", per_page: 100 });
        expect(getJobLogsForWorkflowRun).toHaveBeenCalledExactlyOnceWith({ owner: "test", repo: "repo", job_id: 5 });
        expect(createComment).toHaveBeenCalledTimes(1);
        const [{ issue_number, body }] = createComment.mock.calls[0];
        expect(issue_number).toBe(42);
        expect(body).toContain(`[查看失败作业](${runLink}/job/5)`);
        expect(body).toContain("- `#2` Run eslint\n- `#3` Run tsc");
        expect(body).not.toMatch(/Install|example\.test|<details>/);
        expect(body).toContain("### postCommit 失败\n\n失败步骤：\n\n- （无法获取失败步骤）");
    });

    it("still comments with the run link and failed job names if listing jobs fails", async () => {
        paginate.mockRejectedValueOnce(new Error("jobs unavailable"));

        await import("#scripts/postCommit/commentOnPrFailure.js");

        expect(createComment).toHaveBeenCalledTimes(1);
        const [{ body }] = createComment.mock.calls[0];
        expect(body).toContain(`[post commit CI #9](${runLink})`);
        expect(body).toContain("### postCommit 失败");
        expect(body).toContain("### linter_test 失败");
        expect(getJobLogsForWorkflowRun).not.toHaveBeenCalled();
    });
});
