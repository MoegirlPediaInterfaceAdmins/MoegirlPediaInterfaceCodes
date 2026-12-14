import { exportVariable } from "@actions/core";
import console from "../modules/console.js";
import exitIf from "../modules/exitIf.js";
import git from "../modules/git.js";
import { isInGithubActions } from "../modules/octokit.js";
console.info("Initialization done.");

exitIf(!isInGithubActions, "Not running in github actions, exit.");
console.info("Running in github actions, preparing git...");
const name = "github-actions[bot]";
const email = "41898282+github-actions[bot]@users.noreply.github.com";
console.info("name:", name);
console.info("email:", email);
await git
    .add(".")
    .addConfig("user.name", name)
    .addConfig("user.email", email)
    .addConfig("author.name", name)
    .addConfig("author.email", email)
    .addConfig("committer.name", name)
    .addConfig("committer.email", email)
    .addConfig("push.autoSetupRemote", "true");

exportVariable("GENERATION_BASE", await git.revparse(["HEAD"]));
