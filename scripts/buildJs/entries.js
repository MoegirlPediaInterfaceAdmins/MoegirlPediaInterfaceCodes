import path from "node:path";
import ts from "typescript";
import { browserBundleOptions, bundleWithRolldown } from "#build/rolldown";

export const importsShared = (fileName, source = ts.sys.readFile(fileName)) => {
    if (!source.includes("#shared/")) {
        return false;
    }
    const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest);
    return file.statements.some((statement) => ts.isImportDeclaration(statement)
        && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text.startsWith("#shared/"));
};

export const bundleEntry = async (input) => {
    const options = browserBundleOptions({
        input,
        plugins: [{
            name: "resource-loader",
            // require 由 MediaWiki 提供，不能解析到本地 npm 副本。
            resolveId: (id, _importer, { kind }) => kind === "require-call" ? { id, external: true } : null,
        }],
    });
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
    return code;
};
