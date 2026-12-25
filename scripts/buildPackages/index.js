import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import console from "#modules/console.js";
import spawnAsync from "#modules/spawnAsync.js";
import { runPool } from "#modules/runPool.js";
import { assertGeneratedArtifactsDeclared } from "#modules/artifactManifest.js";
console.info("Initialization done.");

/**
 * @param {string} filePath - 要检查的路径
 * @returns {Promise<boolean>} 路径存在时为 true
 */
const fileExists = async (filePath) => {
    try {
        await fs.promises.access(filePath);
        return true;
    } catch {
        return false;
    }
};

/**
 * 递归统计 tests/ 下的测试文件数，用于决定启动顺序：测试最多的包先启动，
 * 它的 vitest 是整条链的关键路径（4 核 CI 上 Navigation_popups 一个包占六成用时）。
 * @param {string} dir
 * @returns {Promise<number>}
 */
const countTestFiles = async (dir) => {
    let count = 0;
    for (const dirent of await fs.promises.readdir(dir, { withFileTypes: true })) {
        const entryPath = path.join(dir, dirent.name);
        if (dirent.isDirectory()) {
            count += await countTestFiles(entryPath);
        } else if (/\.test\.tsx?$/u.test(dirent.name)) {
            count++;
        }
    }
    return count;
};

const checkOnly = process.argv.includes("--check");
// 产物由各包构建脚本写到 dist/_generated/gadgets（gitignore 覆盖，不进入仓库），
// 全程无任何提交动作（linter_test 无 git 身份亦不受影响，取代 #1162 的 --no-commit 方案）；
// check 模式的幂等对比也读同一目录，需先经 npm run build:artifacts 生成。
// 包之间只读写自己名下的产物与缓存目录，因此可以并行；并发上限取可用核数的一半：
// 4 核 CI 上 2 个并行比 7 个全并行和逐个串行都快（实测 30.5s → 23s）。
const packagesDirents = await fs.promises.readdir("packages", { withFileTypes: true });
const packageNames = packagesDirents.filter((dirent) => dirent.isDirectory()).map(({ name }) => name);
if (packageNames.length === 0) {
    throw new Error("No package found under packages/");
}
const testCounts = new Map();
for (const name of packageNames) {
    // 没有 tests/ 目录的包按 0 计，排到队尾即可，不应打断整条链
    const count = await countTestFiles(path.join("packages", name, "tests")).catch((error) => {
        if (error?.code !== "ENOENT") {
            throw error;
        }
        return 0;
    });
    testCounts.set(name, count);
}
const orderedNames = packageNames.toSorted((a, b) => testCounts.get(b) - testCounts.get(a) || a.localeCompare(b));
const concurrency = Math.min(Math.max(2, Math.floor(os.availableParallelism() / 2)), orderedNames.length);
console.info("packages:", orderedNames.map((name) => `${name}(${testCounts.get(name)})`), checkOnly ? "(check mode)" : "(build mode)", `concurrency: ${concurrency}`);

/**
 * 执行单个包的完整链。子进程输出按包收集、整块打印：多包并行时直接继承 stdio
 * 会让不同包的日志行交错，CI 上无法阅读。
 * @param {string} name
 * @returns {Promise<void>}
 */
const runPackage = async (name) => {
    const packageDir = path.join("packages", name);
    // 纯源码包没有独立产物和构建脚本，仍参与下方的包内测试。
    const scriptEntries = await fs.promises.readdir(path.join(packageDir, "scripts"), { withFileTypes: true }).catch(async (error) => {
        if (error?.code === "ENOENT" && !await fileExists(path.join(packageDir, "artifacts.yaml"))) {
            return [];
        }
        throw error;
    });
    const scriptNames = scriptEntries.filter((dirent) => dirent.isFile()).map(({ name: fileName }) => fileName);
    const steps = [];
    // 构建脚本：build.js（JS）与 build-css.js（CSS）各自独立产出，不存在的脚本会被跳过
    for (const buildScript of ["build.js", "build-css.js"]) {
        if (scriptNames.includes(buildScript)) {
            steps.push({
                label: checkOnly ? `${buildScript} (--check-idempotent)` : buildScript,
                command: "node",
                args: [path.join(packageDir, "scripts", buildScript), ...checkOnly ? ["--check-idempotent"] : []],
            });
        }
    }
    if (checkOnly) {
        const hasVitestConfig = await fileExists(path.join(packageDir, "vitest.config.ts"));
        if (testCounts.get(name) > 0 && !hasVitestConfig) {
            throw new Error(`[${name}] 发现测试文件但缺少 vitest.config.ts`);
        }
        // 门禁脚本：部署链等价检查（terser 可压缩性 + tsc es2020 emit）
        if (scriptNames.includes("terser-check.js")) {
            steps.push({ label: "terser-check.js", command: "node", args: [path.join(packageDir, "scripts", "terser-check.js")] });
        }
        // 单元测试：以包目录为 vitest root，读取包内 vitest.config.ts；
        // --coverage 启用包内配置的 coverage 100% 阈值门禁
        // 直接跑 vitest 的 JS 入口：Windows 下直接 spawn npx.cmd 会报 EINVAL
        if (hasVitestConfig) {
            const vitestBin = path.resolve("node_modules", "vitest", "vitest.mjs");
            steps.push({ label: "vitest", command: process.execPath, args: [vitestBin, "run", "--coverage", "--root", packageDir] });
        }
    }
    const blocks = [];
    let currentLabel = "";
    try {
        for (const { label, command, args } of steps) {
            currentLabel = label;
            console.info(`[${name}]`, "running", label);
            const { stdout, stderr } = await spawnAsync(command, args, { capture: true });
            blocks.push({ label, stdout, stderr });
        }
    } catch (error) {
        // 失败的步骤同样整块输出，error 上的 stdout / stderr 是子进程在崩溃前已写出的内容
        blocks.push({ label: currentLabel, stdout: String(error?.stdout ?? ""), stderr: String(error?.stderr ?? "") });
        // 输出已保存到 blocks；错误对象上再留一份会被链尾 AggregateError 的转义打印重复一遍
        if (error !== null && typeof error === "object") {
            Reflect.deleteProperty(error, "stdout");
            Reflect.deleteProperty(error, "stderr");
        }
        throw error;
    } finally {
        // 包头与两类输出都走标准输出：stderr 是另一条管道，CI 合并两路时没有共享顺序，
        // stderr 会插进别的包的日志块
        for (const { label, stdout, stderr } of blocks) {
            console.info(`[${name}] ${label} output:`);
            if (stdout !== "") {
                console.info(stdout);
            }
            if (stderr !== "") {
                console.info(`[${name}] ${label} stderr:\n${stderr}`);
            }
        }
    }
};

const failures = await runPool(orderedNames, concurrency, runPackage);
if (failures.length > 0) {
    // 摘要也走标准输出，与各包日志块保持同一条流
    console.info(`以下包的步骤失败（${failures.length} 个）：`);
    for (const { item, error } of failures) {
        console.info(`- ${item}: ${error instanceof Error ? error.message : error}`);
    }
    // 输出写管道时是异步的：直接抛错会立刻结束进程，未刷新的内容被截断
    // （实测向管道写 8 MB 后抛错，读取端只收到 128 KB），先等两路输出排空
    await Promise.all([process.stdout, process.stderr].map((stream) => new Promise((resolve) => {
        stream.write("", resolve);
    })));
    throw new AggregateError(failures.map(({ error }) => error), `${failures.length} 个包的步骤失败`);
}
// 链尾反向对账（build 与 package:test 两种模式的公共出口）：磁盘产物必须全部已声明，
// 拦截「忘写 artifacts.yaml 导致 generateGadgetsDefinition 静默删除 `_files` 产物条目」
await assertGeneratedArtifactsDeclared();
console.info("Done.");
