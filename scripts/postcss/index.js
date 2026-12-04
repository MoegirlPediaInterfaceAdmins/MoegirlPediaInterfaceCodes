import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { warning, startGroup, endGroup } from "@actions/core";
import console from "../modules/console.js";
import parseOutput from "./parseOutput.js";

console.info("Start to run postcss...");
startGroup("postcss output:");
const execFileAsync = promisify(execFile);
const postcssBin = path.resolve("node_modules", "postcss-cli", "index.js");
/**
 * 两段输入与 npm run build:css 一致：手写 CSS 来自 src/，构建产物 CSS 来自
 * dist/_generated（需先 npm run build:artifacts 生成），base 均使输出落入 dist/ 对应路径
 * @param {string} globPattern 输入文件 glob
 * @param {string} baseDir `--base` 基准目录
 * @returns {Promise<string>} postcss 的 stderr 输出（warning 所在，收集后交 parseOutput 解析）
 */
const runPostcss = async (globPattern, baseDir) => {
    const { stdout, stderr } = await execFileAsync(
        process.execPath,
        [postcssBin, globPattern, "--base", baseDir, "-d", "dist/", "--verbose"],
        {
            env: {
                ...process.env,
                NO_COLOR: "true",
            },
        },
    );
    // --verbose 的处理文件清单在 stdout，原样透传到终端（CI 日志）
    process.stdout.write(stdout);
    return stderr;
};
const output = [
    await runPostcss("src/{gadgets,global,groups}/**/*.css", "src/"),
    await runPostcss("dist/_generated/**/*.css", "dist/_generated/"),
].join("\n");
endGroup();

const annotations = parseOutput(output, process.env.GITHUB_REPOSITORY, process.env.GITHUB_SHA);

if (annotations.length > 0) {
    console.warn("PostCSS has some warnings:");
    for (const [msg, annotationProperties] of annotations) {
        warning(msg, annotationProperties);
    }
} else {
    console.info("PostCSS has no warnings.");
}
