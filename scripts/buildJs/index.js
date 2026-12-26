import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { bundleEntry, importsShared } from "./entries.js";

const check = (diagnostics) => {
    if (diagnostics.length) {
        throw new Error(ts.formatDiagnostics(diagnostics, {
            getCanonicalFileName: (file) => file,
            getCurrentDirectory: ts.sys.getCurrentDirectory,
            getNewLine: () => ts.sys.newLine,
        }));
    }
};
const { options, fileNames, errors } = ts.getParsedCommandLineOfConfigFile("tsconfig.production.json", {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (error) => check([error]),
});
check(errors);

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
