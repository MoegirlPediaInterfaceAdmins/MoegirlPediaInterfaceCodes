import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { bundleEntry, importsShared } from "./entries.js";
import { check, productionConfig } from "./productionConfig.js";

const { options, fileNames } = productionConfig;
// 在创建生产编译项目之前分流，避免 tsc 将 shared/ 纳入 src/ 的输出树。
const entries = new Set(fileNames.filter((file) => file.endsWith(".js") && importsShared(file)));
const program = ts.createProgram(fileNames.filter((file) => !entries.has(file)), options);
check(ts.getPreEmitDiagnostics(program));
check(program.emit().diagnostics);
for (const input of entries) {
    const output = path.join(options.outDir, path.relative(options.rootDir, input));
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, await bundleEntry(input));
}
