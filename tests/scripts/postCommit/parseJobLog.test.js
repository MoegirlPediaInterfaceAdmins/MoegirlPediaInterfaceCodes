/* eslint-disable camelcase -- GitHub Actions job step fields */
import { describe, expect, it } from "vitest";
import parseJobLog from "#scripts/postCommit/parseJobLog.js";

// 作业日志每行带纳秒时间戳前缀；行样例取自真实失败运行的脱敏片段
const at = (second, text) => `2026-12-16T11:47:${String(second).padStart(2, "0")}.${String(second * 11111111 % 1e9).padStart(9, "0")}Z ${text}`;
const step = (number, name, startedAt, completedAt) => ({ number, name, conclusion: "failure", started_at: startedAt, completed_at: completedAt });

const eslintStep = step(8, "Run eslint for scripts and config files", "2026-12-16T11:47:37Z", "2026-12-16T11:47:41Z");
const eslintLog = [
    at(37, "##[group]Run npm run lint:scripts -- --format @annangela/eslint-formatter-gha"),
    at(37, "\u001b[36;1mnpm run lint:scripts\u001b[0m"),
    at(40, "\u001b[41m##[error]\u001b[0mUnexpected sync method: 'readFileSync'. (n/no-sync) @ https://example.test/blob/abc/tests/a.test.js#L6"),
    at(40, "##[error]Prefer using arrow functions (prefer-arrow-functions) @ https://example.test/blob/abc/tests/a.test.js#L13"),
    at(41, "##[warning]Unused variable (no-unused-vars) @ https://example.test/blob/abc/tests/a.test.js#L20"),
    at(41, "##[error]Process completed with exit code 1."),
    at(41, "Post job cleanup."),
    "",
].join("\n");

const nodeErrorStep = step(12, "Show git status & push", "2026-12-16T11:47:05Z", "2026-12-16T11:47:06Z");
const nodeErrorLog = [
    at(5, "[2026-12-16T11:47:05.791+00:00] Generated commit push result: stale"),
    at(5, "file:///home/runner/work/repo/repo/scripts/postCommit/push.js:17"),
    at(5, "    throw new Error(\"Upstream changed during generation; regenerate from the new branch tip.\");"),
    at(5, "          ^"),
    // 真实日志里的空行同样带时间戳
    at(5, ""),
    at(5, "Error: Upstream changed during generation; regenerate from the new branch tip."),
    at(5, "    at file:///home/runner/work/repo/repo/scripts/postCommit/push.js:17:11"),
    at(5, "    at async Promise.all (index 0)"),
    at(5, "    at process.processTicksAndRejections (node:internal/process/task_queues:104)"),
    at(5, ""),
    at(5, "Node.js v26.15.0"),
    at(5, "##[error]Process completed with exit code 1."),
    at(6, "Post job cleanup."),
    "",
].join("\n");

const npmErrorStep = step(4, "Installing the dependencies", "2026-12-16T11:47:06Z", "2026-12-16T11:47:09Z");
const npmErrorLog = [
    at(6, "npm warn deprecated package@1.0.0"),
    at(8, "npm error code E404"),
    at(8, "npm error 404 Not Found - GET https://registry.npmjs.org/does-not-exist"),
    "npm error A complete log of this run can be found in: npm-cache/_logs/debug.log",
    at(9, "##[error]Process completed with exit code 1."),
    "",
].join("\n");

describe("parseJobLog", () => {
    it("提取步骤时间窗内的 ##[error] 与 ##[warning] 行，去掉时间戳与 ANSI 转义", () => {
        const [detail] = parseJobLog(eslintLog, [eslintStep]);

        expect(detail).toMatchObject({ number: 8, isFallback: false });
        expect(detail.text).toBe([
            "##[error]Unexpected sync method: 'readFileSync'. (n/no-sync) @ https://example.test/blob/abc/tests/a.test.js#L6",
            "##[error]Prefer using arrow functions (prefer-arrow-functions) @ https://example.test/blob/abc/tests/a.test.js#L13",
            "##[warning]Unused variable (no-unused-vars) @ https://example.test/blob/abc/tests/a.test.js#L20",
        ].join("\n"));
    });

    it("不收录无信息量的「Process completed with exit code」行", () => {
        expect(parseJobLog(eslintLog, [eslintStep])[0].text).not.toContain("Process completed");
    });

    it("只收录时间窗内的报错：相邻步骤在边界秒内、以及时间窗外的报错都不会被归到当前步骤", () => {
        const boundaryLog = [
            at(36, "##[error]Previous step's last second"),
            at(37, "##[error]First second of this step"),
            at(41, "##[error]Last second of this step"),
            at(42, "##[error]Next second, outside this step"),
        ].join("\n");
        const [detail] = parseJobLog(boundaryLog, [eslintStep]);

        expect(detail.text).toBe("##[error]First second of this step\n##[error]Last second of this step");
    });

    it("提取 Node 未捕获异常：源码位置行、Error 行与调用栈，直到 Node.js 版本行", () => {
        const [detail] = parseJobLog(nodeErrorLog, [nodeErrorStep]);

        expect(detail.isFallback).toBe(false);
        expect(detail.text).toBe([
            "file:///home/runner/work/repo/repo/scripts/postCommit/push.js:17",
            "    throw new Error(\"Upstream changed during generation; regenerate from the new branch tip.\");",
            "          ^",
            "Error: Upstream changed during generation; regenerate from the new branch tip.",
            "    at file:///home/runner/work/repo/repo/scripts/postCommit/push.js:17:11",
            "    at async Promise.all (index 0)",
            "    at process.processTicksAndRejections (node:internal/process/task_queues:104)",
            "Node.js v26.15.0",
        ].join("\n"));
        expect(detail.text).not.toContain("Generated commit push result");
    });

    it("提取 npm error 行，多行消息的续行并入同一行", () => {
        const [detail] = parseJobLog(npmErrorLog, [npmErrorStep]);

        expect(detail.isFallback).toBe(false);
        expect(detail.text).toBe([
            "npm error code E404",
            "npm error 404 Not Found - GET https://registry.npmjs.org/does-not-exist\nnpm error A complete log of this run can be found in: npm-cache/_logs/debug.log",
        ].join("\n"));
        expect(detail.text).not.toContain("npm warn deprecated");
    });

    it("没有可识别的报错时回退为步骤时间窗内的原始输出（不含时间戳）", () => {
        const log = [at(6, "plain line 1"), at(8, "plain line 2"), ""].join("\n");
        const [detail] = parseJobLog(log, [npmErrorStep]);

        expect(detail.isFallback).toBe(true);
        expect(detail.text).toBe("plain line 1\nplain line 2");
    });

    it("回退输出超过上限时只保留末尾若干行", () => {
        const log = Array.from({ length: 250 }, (_, index) => at(6 + index % 3, `line ${index}`)).join("\n");
        const [detail] = parseJobLog(log, [npmErrorStep]);

        expect(detail.isFallback).toBe(true);
        expect(detail.text.split("\n")).toHaveLength(200);
        expect(detail.text.split("\n")[0]).toBe("line 50");
    });

    it("步骤缺少起止时间时无法划分日志区间，不返回条目，也不把整份日志归到该步骤", () => {
        const noTimeStep = { number: 8, name: "Run eslint", conclusion: "failure" };

        expect(parseJobLog(eslintLog, [noTimeStep])).toStrictEqual([]);
        expect(parseJobLog(eslintLog, [{ ...noTimeStep, started_at: "2026-12-16T11:47:37Z" }])).toStrictEqual([]);
        expect(parseJobLog(eslintLog, [{ ...noTimeStep, completed_at: "2026-12-16T11:47:41Z" }])).toStrictEqual([]);
        expect(parseJobLog("", [eslintStep])).toStrictEqual([]);
        expect(parseJobLog("\n\n", [eslintStep])).toStrictEqual([]);
    });

    it("每个失败步骤各产生一条，按传入顺序排列", () => {
        const log = [eslintLog, npmErrorLog].join("\n");
        const details = parseJobLog(log, [eslintStep, npmErrorStep]);

        expect(details.map(({ number }) => number)).toStrictEqual([8, 4]);
        expect(details[1].text).toContain("npm error code E404");
    });

    it("单条详情超过字符上限时截断并标注", () => {
        const line = at(40, `##[error]${"x".repeat(2e4)}`);
        const [detail] = parseJobLog(line, [eslintStep]);

        expect(detail.text.length).toBeLessThan(2e4);
        expect(detail.text).toMatch(/^##\[error\]x+\n…（已截断/);
        expect(detail.isTruncated).toBe(true);
    });
});
