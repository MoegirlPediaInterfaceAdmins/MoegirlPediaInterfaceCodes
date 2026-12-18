import console, { dump } from "#modules/console.js";
console.info("Initialization done.");
import exitIf from "#modules/exitIf.js";
import { startGroup, endGroup } from "@actions/core";
import { isInGithubActions, octokit, octokitBaseOptions, workflowLink } from "#modules/octokit.js";
import readWorkflowEvent from "#modules/workflowEvent.js";
import buildSection from "./buildSection.js";
import parseJobLog from "./parseJobLog.js";

exitIf(!isInGithubActions, "Not running in github actions, exit.");

const owner = octokitBaseOptions.owner;
const repo = octokitBaseOptions.repo;
const runId = process.env.GITHUB_RUN_ID;
const runNumber = process.env.GITHUB_RUN_NUMBER;
const runLink = workflowLink;
const needs = JSON.parse(process.env.NEEDS || "{}") ?? {};
const didFail = (jobName) => needs[jobName]?.result === "failure";
const failedChecks = ["lint_static", "test_unit", "validate_artifacts"].filter(didFail);
const failedJobNames = [
    ...["postCommit"].filter(didFail),
    ...failedChecks,
    // 三路没有明确失败时保留汇总，如某一路被取消、意外跳过或汇总自身失败。
    ...(failedChecks.length === 0 && didFail("linter_test") ? ["linter_test"] : []),
];

exitIf(failedJobNames.length === 0, "No failed jobs found in needs, exit.");
dump("Failed jobs:", failedJobNames);

const event = await readWorkflowEvent();
let pullNumber = typeof event?.pull_request?.number === "number" ? event.pull_request.number : null;
if (typeof pullNumber !== "number" && process.env.GITHUB_EVENT_NAME === "push") {
    startGroup("Find the associated pull request:");
    const { data: associatedPullRequests } = await octokit.rest.repos.listPullRequestsAssociatedWithCommit({
        owner,
        repo,
        commit_sha: process.env.GITHUB_SHA,
    });
    console.info("associatedPullRequests:", associatedPullRequests);
    endGroup();
    pullNumber = associatedPullRequests.find((pullRequest) => pullRequest.head.sha === process.env.GITHUB_SHA)?.number
        ?? associatedPullRequests[0]?.number
        ?? null;
}
exitIf(typeof pullNumber !== "number", "No associated pull request found, skip commenting.");
console.info("Associated pull request number:", pullNumber);

// 拿到的作业日志是带时间戳前缀的纯文本；日志过期、被删除或无权读取时返回空字符串，评论里只是少了错误详情
const getJobLog = async (jobId) => {
    try {
        const { data } = await octokit.rest.actions.downloadJobLogsForWorkflowRun({
            owner,
            repo,
            job_id: jobId,
        });
        return typeof data === "string" ? data : "";
    } catch (error) {
        console.warn("[getJobLog]", "Failed to get the job log:", error);
        return "";
    }
};

startGroup("Collecting failure details:");
let jobs = [];
try {
    jobs = await octokit.paginate(octokit.rest.actions.listJobsForWorkflowRun, {
        owner,
        repo,
        run_id: runId,
        per_page: 100,
    });
} catch (error) {
    console.warn("[listJobsForWorkflowRun]", "Failed to get workflow jobs:", error);
}

const sections = [];
for (const jobName of failedJobNames) {
    const job = jobs.find(({ name, conclusion }) => name === jobName && conclusion === "failure");
    const failedSteps = (job?.steps ?? [])
        .filter(({ conclusion }) => conclusion === "failure")
        .map((step) => `- \`#${step.number}\` ${step.name}`);
    const jobId = job?.id;
    const jobLink = Number.isSafeInteger(jobId) && jobId > 0 ? `${runLink}/job/${jobId}` : null;
    const failedStepDetails = (job?.steps ?? []).filter(({ conclusion }) => conclusion === "failure");
    const stepDetails = jobLink ? parseJobLog(await getJobLog(jobId), failedStepDetails) : [];
    sections.push({ jobName, failedSteps, stepDetails, jobLink });
}
endGroup();

const renderBody = (withDetails) => [
    "## ❌ CI 检查失败",
    "",
    `工作流运行 [post commit CI #${runNumber}](${runLink}) 失败，与 PR [#${pullNumber}](https://github.com/${owner}/${repo}/pull/${pullNumber}) 相关联。`,
    "",
    ...sections.map(({ jobName, failedSteps, stepDetails, jobLink }) => buildSection(jobName, failedSteps, withDetails ? stepDetails : [], jobLink)),
    "> 本评论由 GitHub Actions 自动生成。请修复上述报错后重新推送。",
].join("\n\n");

// GitHub 评论上限 65536 字符，超出时 createComment 整条失败，评论就无法发布；
// 所以详情总长超限时去掉详情，评论里只保留步骤名和作业链接，并为固定文案与链接留出余量
const MAX_COMMENT_CHARS = 6e4;
const bodyWithDetails = renderBody(true);
const body = bodyWithDetails.length <= MAX_COMMENT_CHARS
    ? bodyWithDetails
    : `${renderBody(false)}\n\n> 错误详情过长，已省略，请通过上方链接查看作业日志。`;

startGroup("Comment to the pull request:");
try {
    await octokit.rest.issues.createComment({
        owner,
        repo,
        issue_number: pullNumber,
        body,
    });
    console.info(`Successfully commented to the pull request #${pullNumber}.`);
} catch (error) {
    console.error("[createComment]", "Failed to comment to the pull request:", error);
}
endGroup();
console.info("Done.");
process.exit(0);
