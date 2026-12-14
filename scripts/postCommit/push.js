import console from "../modules/console.js";
import exitIf from "../modules/exitIf.js";
import upstream from "../modules/getUpstream.js";
import git from "../modules/git.js";
import { isInGithubActions, isInMasterBranch, octokit } from "../modules/octokit.js";
import pushGeneratedCommits from "./pushGeneratedCommits.js";

exitIf(!isInGithubActions, "Not running in github actions, exit.");
exitIf(!upstream, "Running in github actions, but HEAD does not point to a branch, exit.");
const base = process.env.GENERATION_BASE;
if (!base) {
    throw new Error("Missing the commit from which postCommit generated files.");
}
const result = await pushGeneratedCommits(git, upstream, base);
console.info("Generated commit push result:", result);
if (result === "stale" && !(isInMasterBranch && process.env.REGENERATE_STALE_POSTCOMMIT === "true")) {
    throw new Error("Upstream changed during generation; regenerate from the new branch tip.");
}
const shouldDispatch = result === "pushed" && process.env.DISPATCH_POST_COMMIT_WORKFLOW === "true";
if (result === "stale" || shouldDispatch) {
    const branch = await git.revparse(["--abbrev-ref", "HEAD"]);
    console.info("Dispatching postCommit workflow on the current branch tip:", branch);
    await octokit.rest.actions.createWorkflowDispatch({
        workflow_id: ".github/workflows/postCommit.yaml",
        ref: branch,
    });
}
