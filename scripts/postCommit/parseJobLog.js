import { stripVTControlCharacters } from "node:util";

/**
 * 从失败 job 的完整日志中提取每个失败步骤的报错详情。
 *
 * 作业 API 返回的步骤名不能直接在日志里查找：设了 `name:` 的步骤在日志里
 * 只体现为 `##[group]Run <命令>`，名字本身不出现。因此按步骤的
 * started_at / completed_at（秒级）划分日志区间，再在区间内识别报错；
 * 缺少起止时间的步骤无法划分区间，不返回详情。
 *
 * 识别三类报错；都没有时回退为该步骤的原始输出末尾，保证评论里仍有可读的内容：
 * - 工作流命令 `##[error]` / `##[warning]`（ESLint 等 lint 工具靠它输出逐条错误；
 *   `--max-warnings 0` 下 warning 同样导致失败，故一并收录）
 * - Node 未捕获异常块（源码位置行 + `Error:` 行 + 调用栈 + `Node.js v` 行）：
 *   postCommit 作业里真正的原因在这里，`##[error]` 只有 exit code
 * - `npm error` 行（依赖安装失败）
 *
 * @param {string} logText job 完整日志
 * @param {{ number: number, name: string, started_at?: string, completed_at?: string }[]} failedSteps
 * 失败步骤（来自 listJobsForWorkflowRun）
 * @returns {{ number: number, name: string, text: string, isFallback: boolean, isTruncated: boolean }[]}
 * 每个有内容且起止时间齐全的失败步骤一条，顺序同传入顺序
 */
export default (logText, failedSteps) => {
    // GitHub Actions 日志每行形如 `2026-12-16T11:47:40.9653773Z <内容>`；
    // 不带时间戳的行是上一行消息的续行（多行 ::error 消息、npm error 多行文本）；
    // 空行因此成为上一条的续行，去掉续行末尾的换行，以免拼接出的内容里出现多余空行
    const TIMESTAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\.\d+Z (.*)$/;
    const entries = [];
    for (const rawLine of stripVTControlCharacters(logText).split("\n")) {
        const match = TIMESTAMP.exec(rawLine);
        if (match) {
            entries.push({ time: Date.parse(`${match[1]}Z`), text: match[2] });
        } else if (entries.length > 0) {
            entries.at(-1).text = `${entries.at(-1).text}\n${rawLine}`.replace(/\n+$/, "");
        }
    }

    const MAX_DETAIL_CHARS = 8e3;
    // 回退输出与旧实现保持一致，展示末尾 200 行
    const MAX_FALLBACK_LINES = 200;

    const COMMAND = /^##\[(error|warning)\]/;
    // 「Process completed with exit code N.」只是步骤失败的通用标记，不含原因
    const EXIT_CODE_NOTICE = /^##\[error\]Process completed with exit code -?\d+\.$/;
    const NPM_ERROR = /^npm (?:error|ERR!) /;
    // `Error: …`、`TypeError: …`、`Uncaught Error: …`，避免命中正文里小写的 "error" 字样
    const NODE_ERROR = /^(?:Uncaught\s+)?(?:[\w$]+\s+)*[\w$]*Error\b(?::|\s*\[|$)/;
    const MAX_SOURCE_LINES_ABOVE = 10;
    // 异常块中 Error 行之前的源码位置行、`throw` 语句行与 `^` 指示行
    const NODE_SOURCE = /^(?:file:\/\/\S|\s+(?:throw\b|at\s)|\s*\^+\s*$)/;
    // 异常块中 Error 行之后的调用栈帧、code 帧与 cause 链
    const NODE_STACK = /^\s*(?:at\s|code: '|cause:)/;
    const NODE_VERSION = /^Node\.js v/;

    const firstLine = (entry) => entry.text.split("\n")[0];

    const extract = (windowEntries) => {
        const findings = [];
        for (const [index, entry] of windowEntries.entries()) {
            const line = firstLine(entry);
            if (EXIT_CODE_NOTICE.test(line)) {
                continue;
            }
            if (COMMAND.test(line) || NPM_ERROR.test(line)) {
                findings.push(entry.text);
            } else if (NODE_ERROR.test(line)) {
                // 向上收集源码位置行（跳过其间带时间戳的空行），直到第一行无关输出；
                // 源码位置行到 Error 行之间不会超过几行；设置上限，避免把大段日志错误地归入异常块
                let start = index;
                while (start > 0 && index - start < MAX_SOURCE_LINES_ABOVE) {
                    const previousLine = firstLine(windowEntries[start - 1]);
                    if (previousLine !== "" && !NODE_SOURCE.test(previousLine)) {
                        break;
                    }
                    start -= 1;
                }
                let end = index;
                for (let cursor = index + 1; cursor < windowEntries.length; cursor += 1) {
                    const cursorLine = firstLine(windowEntries[cursor]);
                    if (NODE_VERSION.test(cursorLine)) {
                        end = cursor;
                        break;
                    }
                    if (NODE_STACK.test(cursorLine)) {
                        end = cursor;
                    } else if (cursorLine !== "") {
                        break;
                    }
                }
                // 去掉收集到的空行，保持块紧凑
                findings.push(windowEntries.slice(start, end + 1).filter(({ text }) => text !== "").map(({ text }) => text).join("\n"));
            }
        }
        return findings.join("\n");
    };

    const details = [];
    for (const { number, name, started_at: startedAt, completed_at: completedAt } of failedSteps) {
        const start = Date.parse(startedAt);
        const end = Date.parse(completedAt);
        // 缺少起止时间就无法划分区间：不把整份日志归到该步骤，评论里只保留步骤名和作业链接
        if (Number.isNaN(start) || Number.isNaN(end)) {
            continue;
        }
        // 步骤时间戳是秒级精度且向下取整，步骤的日志行不会早于 started_at 所在的秒、
        // 也不会晚于 completed_at 所在的秒。不放宽边界：相邻步骤的输出可能落在边界秒内
        const windowEntries = entries.filter(({ time }) => time >= start && time <= end);
        if (windowEntries.length === 0) {
            continue;
        }

        let text = extract(windowEntries);
        const isFallback = text.length === 0;
        if (isFallback) {
            text = windowEntries.map(({ text: entryText }) => entryText).slice(-MAX_FALLBACK_LINES).join("\n");
        }
        let isTruncated = false;
        if (text.length > MAX_DETAIL_CHARS) {
            text = `${text.slice(0, MAX_DETAIL_CHARS)}\n…（已截断，完整内容请查看作业日志）`;
            isTruncated = true;
        }
        details.push({ number, name, text, isFallback, isTruncated });
    }
    return details;
};
