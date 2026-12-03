import { spawn } from "node:child_process";

/**
 * Windows 下 npm / npx 等命令的实际文件名带 .cmd 后缀，直接以原名 spawn 会找不到文件。
 * @param {string} name 命令名，如 "npm"、"npx"
 */
export const commandForPlatform = (name) => process.platform === "win32" ? `${name}.cmd` : name;

/**
 * 为 Windows cmd.exe 命令行转义单个参数（CommandLineToArgvW 规则）。
 * @param {string} arg
 * @returns {string}
 */
const quoteCmdArg = (arg) => arg === "" || /[\s"&|<>()^%!]/u.test(arg)
    ? `"${arg.replace(/(\\*)"/gu, '$1$1\\"').replace(/(\\+)$/u, "$1$1")}"`
    : arg;

/**
 * 运行子进程。
 * 默认把标准输出与错误输出直接接到当前进程，保证输出实时可见；
 * capture 为 true 时改用管道收集输出，由调用方决定何时整块打印——包间并行时
 * 多个子进程同时写终端会让日志行交错，调用方需要按包成块输出。
 * 退出码非 0 或被信号终止时 reject，错误对象带 exitCode 属性（信号终止时为 1）；
 * capture 模式下 error 另带 stdout / stderr，便于失败时打印完整现场。
 * @param {string} command
 * @param {string[]} args
 * @param {{ capture?: boolean, env?: NodeJS.ProcessEnv }} [options]
 * @returns {Promise<void | { stdout: string, stderr: string }>}
 */
export default (command, args, { capture = false, env } = {}) => new Promise((resolve, reject) => {
    const isWindowsBatch = process.platform === "win32" && /\.(?:cmd|bat)$/i.test(command);
    const spawnOptions = {
        stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
        ...env === undefined ? {} : { env },
    };
    // Windows Node.js（CVE-2024-27980）禁止直接 spawn .cmd/.bat（会报 EINVAL）；
    // 拼成单行命令并配合 shell: true（不传 args 数组），避免 EINVAL 与 Node 24+ DEP0190 警告
    const child = isWindowsBatch
        ? spawn([command, ...args].map(quoteCmdArg).join(" "), { ...spawnOptions, shell: true })
        : spawn(command, args, spawnOptions);
    let stdout = "";
    let stderr = "";
    if (capture) {
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (chunk) => {
            stdout += chunk;
        });
        child.stderr.on("data", (chunk) => {
            stderr += chunk;
        });
    }
    child.on("error", reject);
    // 用 close 而不是 exit：close 在 stdio 流写完后才触发，输出不会被截断
    child.on("close", (code, signal) => {
        if (code === 0) {
            resolve(capture ? { stdout, stderr } : undefined);
            return;
        }
        const message = typeof code === "number"
            ? `${command} ${args.join(" ")} exited with code ${code}`
            : `${command} ${args.join(" ")} exited unexpectedly${signal ? ` with signal ${signal}` : ""}`;
        reject(Object.assign(new Error(message), { exitCode: code ?? 1, stdout, stderr }));
    });
});
