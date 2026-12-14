import { readFile } from "node:fs/promises";
import { rolldown } from "rolldown";

// 站内产物没有加载额外 chunk 的路径。保留各入口原有的输出格式，拒绝隐式外部依赖。
export const browserBundleOptions = ({ input, plugins = [], target = "es2020", define, jsx } = {}) => ({
    input,
    platform: "browser",
    plugins,
    transform: { target, ...define ? { define } : {}, ...jsx ? { jsx } : {} },
    onLog: (level, log, handler) => {
        handler(log.code === "UNRESOLVED_IMPORT" ? "error" : level, log);
    },
});

export const browserOutput = {
    format: "esm",
    codeSplitting: false,
    entryFileNames: "[name].js",
    assetFileNames: "[name][extname]",
};

export const bundleWithRolldown = async (options, output = {}) => {
    const bundle = await rolldown(options);
    try {
        const result = await bundle.generate({ ...browserOutput, ...output });
        return new Map(result.output.map((file) => [
            file.fileName,
            file.type === "chunk" ? file.code : Buffer.from(file.source).toString("utf8"),
        ]));
    } finally {
        await bundle.close();
    }
};

// Rolldown 不打包 CSS。按依赖求值顺序收集副作用样式，继续交给部署链的 PostCSS。
const collectBundleCss = (fileName) => {
    const styles = new Map();
    return {
        name: "interface-css",
        load: async (id) => {
            if (!id.endsWith(".css")) {
                return null;
            }
            styles.set(id, (await readFile(id, "utf8")).replaceAll("\r\n", "\n"));
            return { code: "", moduleType: "js" };
        },
        generateBundle: {
            handler: function (_options, output) {
                const visited = new Set();
                const ordered = [];
                const visit = (id) => {
                    if (visited.has(id)) {
                        return;
                    }
                    visited.add(id);
                    for (const dependency of this.getModuleInfo(id)?.importedIds ?? []) {
                        visit(dependency);
                    }
                    if (styles.has(id)) {
                        ordered.push(styles.get(id));
                    }
                };
                for (const entry of Object.values(output)) {
                    if (entry.type === "chunk" && entry.isEntry && entry.facadeModuleId) {
                        visit(entry.facadeModuleId);
                    }
                }
                if (ordered.length) {
                    this.emitFile({ type: "asset", fileName, source: `${ordered.join("\n").trimEnd()}\n` });
                }
            },
        },
    };
};

// 普通小工具只提供入口和需要的功能；打包器、样式收集和产物门禁在此统一。
export const buildGadget = async (input, { css = false, plugins = [], define, jsx } = {}) => {
    const outputs = await bundleWithRolldown(browserBundleOptions({
        input: { index: input },
        plugins: css ? [...plugins, collectBundleCss("index.css")] : plugins,
        define,
        jsx,
    }));
    const js = outputs.get("index.js");
    const stylesheet = outputs.get("index.css");
    if (!js || outputs.size !== (css ? 2 : 1) || css && !stylesheet) {
        throw new Error(`${input}: 意外的打包产物 [${Array.from(outputs.keys()).join(", ")}]`);
    }
    return { js, css: stylesheet };
};
