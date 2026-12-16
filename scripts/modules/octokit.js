import { endGroup, startGroup } from "@actions/core";
import { createActionAuth } from "@octokit/auth-action";
import { createAppAuth } from "@octokit/auth-app";
import { createUnauthenticatedAuth } from "@octokit/auth-unauthenticated";
import { retry } from "@octokit/plugin-retry";
import { Octokit } from "@octokit/rest";
import console from "#modules/console.js";
import { debugConsole, debugLoggingEnabled } from "#modules/debugLog.js";
import yamlModule from "#modules/yamlModule.js";
const { assignees } = await yamlModule.readFile(".github/auto_assign.yaml");
const isInGithubActions = process.env.GITHUB_ACTIONS === "true";
const isInMasterBranch = process.env.GITHUB_REF === "refs/heads/master";
const isPush = ["push"].includes(process.env.GITHUB_EVENT_NAME);
const isPullRequest = ["pull_request"].includes(process.env.GITHUB_EVENT_NAME);
const octokitBaseOptions = {
    owner: isInGithubActions ? process.env.GITHUB_REPOSITORY_OWNER : null,
    repo: isInGithubActions ? process.env.GITHUB_REPOSITORY.split("/")[1] : null,
};
const isInMoegirlPediaInterfaceCodes = octokitBaseOptions.owner === "MoegirlPediaInterfaceAdmins" && octokitBaseOptions.repo === "MoegirlPediaInterfaceCodes";
const workflowLink = isInGithubActions ? `https://github.com/${octokitBaseOptions.owner}/${octokitBaseOptions.repo}/actions/runs/${process.env.GITHUB_RUN_ID}` : null;
let defaultAuthStrategy;
const defaultAuthStrategyParameter = {};
const authParameter = {};
if (!isInGithubActions) {
    defaultAuthStrategy = createUnauthenticatedAuth;
    defaultAuthStrategyParameter.reason = "Not running in github actions, unable to get any auth.";
} else {
    const GITHUB_TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    const appId = process.env.APP_ID;
    const privateKey = process.env.PRIVATE_KEY;
    const clientId = process.env.CLIENT_ID;
    const clientSecret = process.env.CLIENT_SECRET;
    const installationId = process.env.INSTALLATION_ID;
    if (GITHUB_TOKEN) {
        defaultAuthStrategy = createActionAuth;
    } else if (appId && privateKey && clientId && clientSecret && installationId) {
        defaultAuthStrategy = createAppAuth;
        defaultAuthStrategyParameter.appId = appId;
        defaultAuthStrategyParameter.privateKey = privateKey;
        defaultAuthStrategyParameter.clientId = clientId;
        defaultAuthStrategyParameter.clientSecret = clientSecret;
        defaultAuthStrategyParameter.installationId = installationId;
        authParameter.type = "installation";
    } else {
        defaultAuthStrategy = createUnauthenticatedAuth;
        defaultAuthStrategyParameter.reason = "Running in github actions, but no auth env variable found, unable to get any auth.";
    }
}
class OctokitWithRetry extends Octokit.plugin(retry) {
    constructor(authStrategy, auth) {
        if (authStrategy && auth) {
            super({ authStrategy, auth });
        } else {
            super({
                authStrategy: defaultAuthStrategy,
                auth: defaultAuthStrategyParameter,
            });
        }
        // 非常神必，直接给 request 传入 { ...octokitBaseOptions, ...options } 没有任何作用，只能修改地址了
        this.hook.wrap("request", (request, options) => {
            const url = options.url.split("/");
            options.url = url.map((part) => part === "{owner}" ? options.owner || octokitBaseOptions.owner || part : part === "{repo}" ? options.repo || octokitBaseOptions.repo || part : part).join("/");
            return request(options);
        });
    }
}
const octokit = new OctokitWithRetry();
const auth = await octokit.auth(authParameter);
startGroup("octokit initialization:");
console.log("isInGithubActions:", isInGithubActions);
console.log("isInMasterBranch:", isInMasterBranch);
console.log("isPush:", isPush);
console.log("isPullRequest:", isPullRequest);
console.log("debugLoggingEnabled:", debugLoggingEnabled);
console.info("workflowLink:", workflowLink);
console.log("octokitBaseOptions:", octokitBaseOptions);
console.log("isInMoegirlPediaInterfaceCodes:", isInMoegirlPediaInterfaceCodes);
console.log("authType:", auth?.type);
endGroup();
/**
 * @param {string} issueTitle
 * @param {string} issueBody
 * @param {string[]} labels
 * @param {string} [replyBody]
 * @returns {Promise<number>}
 */
const createIssue = async (issueTitle, issueBody, labels, replyBody) => {
    if (!isInMasterBranch) {
        console.info("[createIssue]", "Not running in the master branch, exit.");
        return;
    }
    console.info("[createIssue]", "Running in the master branch, searching current opened issue with labels:", labels);
    // paginate 拉全量 open issue：只取第一页（默认 30 条）时，旧 issue 超出一页后查重
    // 看不到，会重复创建。owner/repo 必须显式传入：paginate 内部先经 endpoint 归一化，
    // {owner}/{repo} 占位符在那一步就被替换成空值，构造器里补全占位符的 request 钩子
    // 收到的是已展开的 URL、无事可补（普通 rest 调用进钩子时占位符还在，可被补全），
    // 不传则请求打到 /repos///issues 直接 404，与 getWorkflowCommits 的处理一致
    const issues = await octokit.paginate(octokit.rest.issues.listForRepo, {
        ...octokitBaseOptions,
        labels: labels.join(","),
        per_page: 100,
    });
    startGroup("[createIssue]", "Current opened issue:");
    console.info(issues);
    endGroup();
    let issue_number;
    let body = `${assignees.map((assignee) => `@${assignee}`).join(" ")} Occured at ${workflowLink}`;
    if (replyBody?.length > 0) {
        body += `\n\n<hr>\n\n${replyBody}`;
    }
    for (const { number, title, body } of issues) {
        console.info("[createIssue]", "Checking issue:", { number, title, body });
        if (title !== issueTitle || body !== issueBody) {
            console.info("[createIssue]", "Issue is not relative, ignore.");
            continue;
        }
        if (typeof issue_number !== "number") {
            console.info("[createIssue]", "Issue is relative, reuse it:", number);
            issue_number = number;
            continue;
        }
        console.info("[createIssue]", "Issue is duplicated, start to close issue...");
        const result = await octokit.rest.issues.update({
            issue_number: number,
            state: "closed",
            state_reason: "not_planned",
        });
        startGroup("[createIssue]", "Successfully closed the issue:");
        console.info(result);
        endGroup();
    }
    if (typeof issue_number !== "number") {
        const options = {
            title: issueTitle,
            body: issueBody,
            labels,
            assignees,
        };
        console.info("[createIssue]", "No relative issue found, start to create issue:", options);
        const result = await octokit.rest.issues.create(options);
        startGroup("[createIssue]", "Successfully created the issue:");
        console.info(result);
        endGroup();
        issue_number = result.data.number;
    }
    const options = {
        issue_number,
        body,
    };
    console.info("[createIssue]", "Start to reply the relative issue:", options);
    const result = await octokit.rest.issues.createComment(options);
    startGroup("[createIssue]", "Successfully replied the relative the issue:");
    console.info(result);
    endGroup();
    return issue_number;
};
export { createIssue, debugConsole, debugLoggingEnabled, isInGithubActions, isInMasterBranch, isInMoegirlPediaInterfaceCodes, isPullRequest, isPush, octokit, octokitBaseOptions, OctokitWithRetry, workflowLink };
export default { octokit, isInMasterBranch, isInMoegirlPediaInterfaceCodes, octokitBaseOptions, createIssue, isInGithubActions, isPush, isPullRequest, OctokitWithRetry, workflowLink, debugLoggingEnabled, debugConsole };
