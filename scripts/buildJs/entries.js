import path from "node:path";
import ts from "typescript";
import { browserBundleOptions, bundleWithRolldown } from "#build/rolldown";
import { check, productionConfig } from "./productionConfig.js";

// 每个入口独立遍历，循环引用只在本次查找中去重。
export const importsShared = (fileName, source = ts.sys.readFile(fileName)) => {
    const visited = new Set();
    const visit = (file, text) => {
        if (!text || visited.has(file) || !/import|export/u.test(text)) {
            return false;
        }
        visited.add(file);
        return ts.createSourceFile(file, text, ts.ScriptTarget.Latest).statements.some((statement) => {
            if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) {
                return false;
            }
            const specifier = statement.moduleSpecifier?.text;
            if (specifier?.startsWith("#shared/")) {
                return true;
            }
            if (!specifier?.startsWith(".")) {
                return false;
            }
            const { resolvedModule } = ts.resolveModuleName(specifier, file, { moduleResolution: ts.ModuleResolutionKind.Bundler, allowJs: true }, ts.sys);
            return !!resolvedModule && visit(resolvedModule.resolvedFileName, ts.sys.readFile(resolvedModule.resolvedFileName));
        });
    };
    return visit(path.resolve(fileName), source);
};

export const bundleEntry = async (input) => {
    const options = browserBundleOptions({
        input,
        // Rolldown 只打包，类字段等语法交给 TypeScript 按生产配置统一降级。
        target: "esnext",
        plugins: [{
            name: "resource-loader",
            // require 由 MediaWiki 提供，不能解析到本地 npm 副本。
            resolveId: (id, _importer, { kind }) => kind === "require-call" ? { id, external: true } : null,
        }],
    });
    // 部署页是独立脚本。其他入口引用本地模块时由 Rolldown 从源码解析其导出。
    options.preserveEntrySignatures = false;
    options.resolve = { alias: { "#shared": path.resolve("shared") } };
    const files = await bundleWithRolldown(options, {
        format: "cjs",
        banner: '(() => {\n"use strict";',
        footer: "})();",
    });
    const [code] = files.values();
    if (files.size !== 1 || typeof code !== "string") {
        throw new Error(`Expected one script for ${input}`);
    }
    const result = ts.transpileModule(code, {
        fileName: input,
        compilerOptions: { ...productionConfig.options, rootDir: undefined, outDir: undefined },
        reportDiagnostics: true,
    });
    check(result.diagnostics);
    return result.outputText;
};
