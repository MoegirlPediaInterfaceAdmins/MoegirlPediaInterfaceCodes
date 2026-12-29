import ts from "typescript";

export const check = (diagnostics) => {
    if (diagnostics.length) {
        throw new Error(ts.formatDiagnostics(diagnostics, {
            getCanonicalFileName: (file) => file,
            getCurrentDirectory: ts.sys.getCurrentDirectory,
            getNewLine: () => ts.sys.newLine,
        }));
    }
};
export const productionConfig = ts.getParsedCommandLineOfConfigFile("tsconfig.production.json", {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (error) => check([error]),
});
check(productionConfig.errors);
