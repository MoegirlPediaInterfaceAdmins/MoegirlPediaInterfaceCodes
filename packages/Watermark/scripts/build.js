import { buildGadget } from "#build/rolldown";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(root, "..", "..");
// 产物写入构建链暂存区 dist/_generated/gadgets（gitignore 覆盖，不进入仓库），
// 目录层级与 src/ 下一致，由 tsconfig.artifacts.json 编入部署链
const gadgetDir = path.join(repoRoot, "dist", "_generated", "gadgets", "Watermark");

const ENTRY = "src/index.ts";
const JS_NAME = "Gadget-Watermark.js";

/**
 * 产物头部许可声明：内嵌 watermark-js-plus（MIT），其许可要求保留版权与许可声明，
 * 产物内嵌其代码故在此携带。
 * 产物是构建链中间物：严格模式指令由部署链的 tsc（alwaysStrict）在编入 dist/ 时注入，
 * 这里不再在 banner 中携带该指令。
 */
const BANNER = `/**
 * 内嵌 watermark-js-plus（https://github.com/zhensherlock/watermark-js-plus，MIT License）
 */`;

/** 产物门禁：许可声明位于文件头部、没有残留的模块语法、无 BOM/CR、以换行符结尾 */
const assertArtifact = (name, text) => {
    if (!text.startsWith(BANNER)) {
        throw new Error(`${name}: 许可声明缺失或不位于文件头部`);
    }
    if (/^\s*(?:import|export)\b/m.test(text)) {
        throw new Error(`${name}: 产物中残留未打包的 import/export 语法`);
    }
    if (text.charCodeAt(0) === 0xfeff) {
        throw new Error(`${name}: 产物带 BOM`);
    }
    if (text.includes("\r")) {
        throw new Error(`${name}: 产物含 CR (0x0d)`);
    }
    if (!text.endsWith("\n")) {
        throw new Error(`${name}: 产物必须以换行符结尾`);
    }
};

/** 单次构建（在内存产出），执行产物门禁，返回产物字节内容 */
const buildOnce = async () => {
    const { js } = await buildGadget(path.join(root, ENTRY));
    const text = `${BANNER}\n${js}`;
    assertArtifact(JS_NAME, text);
    return Buffer.from(text, "utf8");
};

/** 产物写入 dist/_generated/gadgets/Watermark/，交由部署链（build:js 双趟 tsc）编入 dist */
const write = async () => {
    const buffer = await buildOnce();
    const file = path.join(gadgetDir, JS_NAME);
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(file, buffer);
    console.log(`Built ${path.relative(repoRoot, file)} (${buffer.length} bytes)`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    try {
        if (process.argv.includes("--check-idempotent")) {
            const first = await buildOnce();
            const second = await buildOnce();
            if (!first.equals(second)) {
                throw new Error(`${JS_NAME}: 连续两次构建产物不一致`);
            }
            // 产物由 npm run build:artifacts 生成到 dist/_generated，缺失（ENOENT）说明
            // 还没跑过生成，直接让读取失败抛出
            const artifact = path.join(gadgetDir, JS_NAME);
            const onDisk = await fs.promises.readFile(artifact);
            if (!first.equals(onDisk)) {
                throw new Error(`${JS_NAME}: ${path.relative(repoRoot, artifact)} on disk differs from a fresh build`);
            }
            console.log(`Idempotency check passed (${first.length} bytes)`);
        } else {
            await write();
        }
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    }
}
