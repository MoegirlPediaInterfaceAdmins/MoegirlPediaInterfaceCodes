/* eslint-disable camelcase -- GitHub Actions payload and environment fields */
import { Octokit } from "@octokit/rest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createComment, downloadJobLogsForWorkflowRun, listJobsForWorkflowRun, paginate } = vi.hoisted(() => ({
    createComment: vi.fn(),
    downloadJobLogsForWorkflowRun: vi.fn(),
    listJobsForWorkflowRun: vi.fn(),
    paginate: vi.fn(),
}));
const runLink = "https://github.com/test/repo/actions/runs/123";

vi.mock("@actions/core", () => ({ startGroup: vi.fn(), endGroup: vi.fn() }));
vi.mock("#modules/octokit.js", () => ({
    isInGithubActions: true,
    octokit: {
        paginate,
        rest: { actions: { downloadJobLogsForWorkflowRun, listJobsForWorkflowRun }, issues: { createComment } },
    },
    octokitBaseOptions: { owner: "test", repo: "repo" },
    workflowLink: "https://github.com/test/repo/actions/runs/123",
}));
vi.mock("#modules/workflowEvent.js", () => ({ "default": () => Promise.resolve({ pull_request: { number: 42 } }) }));

// 作业日志行样例取自真实失败运行的脱敏片段
const at = (second, text) => `2026-12-16T11:47:${String(second).padStart(2, "0")}.${String(second * 11111111 % 1e9).padStart(9, "0")}Z ${text}`;
const failedJob = (id, name, steps) => ({ id, name, conclusion: "failure", steps });

const eslintSteps = (startedAt, completedAt) => [
    { number: 7, name: "Run eslint", conclusion: "success", started_at: startedAt, completed_at: completedAt },
    { number: 8, name: "Run eslint for scripts and config files", conclusion: "failure", started_at: startedAt, completed_at: completedAt },
];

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

    // 取日志的方法曾被写成不存在的 getJobLogsForWorkflowRun：TypeError 被捕获并忽略后，评论里一直没有日志，
    // 而 mock 掉了同名方法的单测照样通过。这里确认脚本用到的方法在真实 octokit 上存在
    it("only calls octokit methods that exist on the real Octokit client", () => {
        const { actions } = new Octokit().rest;

        expect(typeof actions.downloadJobLogsForWorkflowRun).toBe("function");
        expect(typeof actions.listJobsForWorkflowRun).toBe("function");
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
        downloadJobLogsForWorkflowRun.mockRejectedValueOnce(new Error("logs unavailable"));

        await import("#scripts/postCommit/commentOnPrFailure.js");

        expect(paginate).toHaveBeenCalledWith(listJobsForWorkflowRun, { owner: "test", repo: "repo", run_id: "123", per_page: 100 });
        expect(downloadJobLogsForWorkflowRun).toHaveBeenCalledExactlyOnceWith({ owner: "test", repo: "repo", job_id: 5 });
        expect(createComment).toHaveBeenCalledTimes(1);
        const [{ issue_number, body }] = createComment.mock.calls[0];
        expect(issue_number).toBe(42);
        expect(body).toContain(`[查看失败作业](${runLink}/job/5)`);
        expect(body).toContain("- `#2` Run eslint\n- `#3` Run tsc");
        expect(body).not.toMatch(/Install|example\.test|<details>/);
        expect(body).toContain("### postCommit 失败\n\n失败步骤：\n\n- （无法获取失败步骤）");
    });

    it("discloses the failed step's errors parsed from the downloaded job log", async () => {
        paginate.mockResolvedValueOnce([failedJob(5, "linter_test", eslintSteps("2026-12-16T11:47:37Z", "2026-12-16T11:47:41Z"))]);
        downloadJobLogsForWorkflowRun.mockResolvedValueOnce({
            data: [
                at(20, "##[error]Belongs to an earlier step, must not be disclosed"),
                at(37, "##[group]Run npm run lint:scripts"),
                at(40, "\u001b[41m##[error]\u001b[0mUnexpected sync method: 'readFileSync'. (n/no-sync) @ https://example.test/a.test.js#L6"),
                at(41, "##[error]Process completed with exit code 1."),
                "",
            ].join("\n"),
        });

        await import("#scripts/postCommit/commentOnPrFailure.js");

        const [{ body }] = createComment.mock.calls[0];
        expect(body).toContain("**`#8` Run eslint for scripts and config files**\n\n````text\n##[error]Unexpected sync method: 'readFileSync'. (n/no-sync) @ https://example.test/a.test.js#L6\n````");
        expect(body).not.toMatch(/Belongs to an earlier step|Process completed/);
        expect(body.includes("\u001b")).toBe(false);
        // 返回的作业列表里没有 postCommit 作业时拿不到 jobId，不应该去下载它的日志
        expect(downloadJobLogsForWorkflowRun).toHaveBeenCalledTimes(1);
    });

    it("omits the error details and keeps the notification when they would exceed the comment size limit", async () => {
        const steps = Array.from({ length: 12 }, (_, index) => ({ number: index + 1, name: `Step ${index + 1}`, conclusion: "failure", started_at: "2026-12-16T11:47:37Z", completed_at: "2026-12-16T11:47:41Z" }));
        paginate.mockResolvedValueOnce([failedJob(5, "linter_test", steps)]);
        downloadJobLogsForWorkflowRun.mockResolvedValueOnce({
            data: steps.map(({ number }, index) => at(37 + index % 5, `##[error]Step ${number}: ${"x".repeat(9e3)}`)).join("\n"),
        });

        await import("#scripts/postCommit/commentOnPrFailure.js");

        const [{ body }] = createComment.mock.calls[0];
        expect(body.length).toBeLessThan(65536);
        expect(body).toContain("### linter_test 失败");
        expect(body).toContain("- `#12` Step 12");
        expect(body).toContain(`[查看失败作业](${runLink}/job/5)`);
        expect(body).toContain("错误详情过长，已省略");
        expect(body).not.toContain("<details>");
    });

    it("still comments with the run link and failed job names if listing jobs fails", async () => {
        paginate.mockRejectedValueOnce(new Error("jobs unavailable"));

        await import("#scripts/postCommit/commentOnPrFailure.js");

        expect(createComment).toHaveBeenCalledTimes(1);
        const [{ body }] = createComment.mock.calls[0];
        expect(body).toContain(`[post commit CI #9](${runLink})`);
        expect(body).toContain("### postCommit 失败");
        expect(body).toContain("### linter_test 失败");
        expect(downloadJobLogsForWorkflowRun).not.toHaveBeenCalled();
    });

    it("reports each real failed job and its diagnostics instead of the aggregate", async () => {
        vi.stubEnv("NEEDS", JSON.stringify({
            postCommit: { result: "failure" },
            lint_static: { result: "failure" },
            test_unit: { result: "success" },
            validate_artifacts: { result: "failure" },
            linter_test: { result: "failure" },
        }));
        paginate.mockResolvedValueOnce([
            failedJob(4, "postCommit", []),
            failedJob(5, "lint_static", eslintSteps("2026-12-16T11:47:37Z", "2026-12-16T11:47:41Z")),
            failedJob(6, "validate_artifacts", [{ number: 8, name: "Run postcss test", conclusion: "failure" }]),
            failedJob(7, "linter_test", [{ number: 1, name: "Require all three checks to pass", conclusion: "failure" }]),
        ]);
        downloadJobLogsForWorkflowRun
            .mockResolvedValueOnce({ data: "" })
            .mockResolvedValueOnce({ data: at(40, "##[error]Real lint error") })
            .mockResolvedValueOnce({ data: "" });

        await import("#scripts/postCommit/commentOnPrFailure.js");

        const [{ body }] = createComment.mock.calls[0];
        expect(body).toContain("### postCommit 失败");
        expect(body).toContain("### lint_static 失败");
        expect(body).toContain("Real lint error");
        expect(body).toContain("### validate_artifacts 失败");
        expect(body).toContain("Run postcss test");
        expect(body).not.toMatch(/linter_test|Require all three checks|### test_unit/);
        expect(downloadJobLogsForWorkflowRun.mock.calls.map(([job]) => job.job_id)).toEqual([4, 5, 6]);
    });

    it("keeps the aggregate when no parallel job failed but one was cancelled", async () => {
        vi.stubEnv("NEEDS", JSON.stringify({
            postCommit: { result: "skipped" },
            lint_static: { result: "success" },
            test_unit: { result: "cancelled" },
            validate_artifacts: { result: "success" },
            linter_test: { result: "failure" },
        }));
        paginate.mockResolvedValueOnce([failedJob(7, "linter_test", [{ number: 1, name: "Require all three checks to pass", conclusion: "failure" }])]);
        downloadJobLogsForWorkflowRun.mockResolvedValueOnce({ data: "" });

        await import("#scripts/postCommit/commentOnPrFailure.js");

        const [{ body }] = createComment.mock.calls[0];
        expect(body).toContain("### linter_test 失败");
        expect(body).toContain("Require all three checks to pass");
        expect(body).not.toContain("### test_unit");
        expect(downloadJobLogsForWorkflowRun).toHaveBeenCalledExactlyOnceWith({ owner: "test", repo: "repo", job_id: 7 });
    });
});
