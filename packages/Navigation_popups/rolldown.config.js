import { vueSfcPlugin } from "#modules/vueSfcPlugin.js";
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

// Upstream provenance (the behavior-baseline oldid) lives in the README's 来源与授权 section.
// The artifact ships as bare top-level statements (format "es"): the gadget
// always reaches the wiki through mw.loader.implement, whose function scope
// isolates top-level names (var declarations included), so no IIFE wrapper
// is needed and the entry module has no imports/exports left to keep.
// The artifact is an intermediate of the build chain: the strict-mode directive
// is injected by the deploy chain's tsc (alwaysStrict) when the artifact is
// compiled into dist/, so no banner is emitted here.
// No eslint directives ride in the artifact: the artifact is not linted
// anywhere — the repo lint globally ignores dist/** where the artifact is
// generated, and the build does not lint it either; it ships exactly
// as Rolldown prints it, and nothing downstream lints it.

// Modules allowed to participate in Rolldown-reported cycles (see onLog).
// Current cycle inventory (collected via a probe run against the bundler API):
// options↔pageinfo; events↔selection; events↔shortcutkeys; queries↔pipeline;
// pipeline↔images; events→dispatch→queries(+pipeline/images|dab/links)→events.
// diffpreview sits in the same strongly connected component (SCC analysis)
// even though the shortest reported paths omit it.
const KNOWN_CYCLE_MODULES = new Set([
    "src/core/options.ts",
    "src/core/events.ts",
    "src/core/selection.ts",
    "src/core/shortcutkeys.ts",
    "src/api/queries.ts",
    "src/preview/pipeline.ts",
    "src/preview/images.ts",
    "src/preview/pageinfo.ts",
    "src/preview/dispatch.ts",
    "src/preview/dab.ts",
    "src/preview/diffpreview.ts",
    "src/navlinks/links.ts",
]);

export default {
    input: `${root}src/entry.ts`,
    platform: "browser",
    plugins: [vueSfcPlugin],
    transform: { target: "es2020" },
    // 保留以前类字段编译为构造函数赋值的语义。
    tsconfig: fileURLToPath(new URL("./tsconfig.build.json", import.meta.url)),
    // The rewrite has no dead code to preserve, so tree shaking is enabled.
    treeshake: true,
    checks: { circularDependency: true },
    // 保留 utfSpace 的运行时构造；站内压缩器会吞掉内联的纯空格字面量。
    optimization: { inlineConst: false },
    // The rewrite's architecture constraint is "zero top-level side effects":
    // module bodies only define functions and constants, never evaluate a
    // cross-module binding at top level. Under that constraint function-level
    // cycles are safe at runtime (verified: the artifact evaluates cleanly in
    // jsdom with boot completing end to end), and the preview/event domains
    // are mutually recursive by nature — upstream's original design, which
    // the old port whitelisted on purpose. Forcing an acyclic graph would
    // mean registry seams across five already-locked domains with zero
    // runtime benefit. Instead, cycles confined to KNOWN_CYCLE_MODULES are
    // allowed; any cycle reaching outside the set stays fatal, so a future
    // cycle (e.g. a top-level-evaluation regression) cannot sneak in silently.
    onLog: (level, log, handler) => {
        if (log.code === "CIRCULAR_DEPENDENCY" && log.ids?.length
            && log.ids.every((id) => KNOWN_CYCLE_MODULES.has(relative(root, id).split(sep).join("/")))) {
            return;
        }
        handler(level === "warn" ? "error" : level, log);
    },
    output: {
        // Bare top-level statements: mw ResourceLoader wraps the script in
        // mw.loader.implement's function scope, which already isolates the
        // top-level names (see the note above). The entry module has
        // no imports/exports, so "es" emits a plain flat chunk.
        format: "esm",
        codeSplitting: false,
        // 产物写入构建链暂存区 dist/_generated/gadgets（gitignore 覆盖，不进入仓库），
        // 目录层级与 src/ 下一致，由 tsconfig.artifacts.json 编入 dist/_compiled。
        file: fileURLToPath(new URL("../../dist/_generated/gadgets/Navigation_popups/Gadget-popups.js", import.meta.url)),
        // terser on the interface codes side runs with toplevel:false and
        // keep_fnames/keep_classnames; there are no exports to preserve.
    },
};
