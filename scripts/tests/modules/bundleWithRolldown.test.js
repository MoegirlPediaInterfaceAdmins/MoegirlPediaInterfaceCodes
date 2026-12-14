import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { browserBundleOptions, bundleWithRolldown, collectBundleCss } from "../../modules/bundleWithRolldown.js";

describe("bundleWithRolldown", () => {
    it("按静态导入顺序输出 CSS，并保留独立、可运行的 JS", async ({ onTestFinished }) => {
        const fixture = await mkdtempDisposable(join(tmpdir(), "interface-rolldown-"));
        onTestFinished(fixture.remove);
        const input = join(fixture.path, "index.js");
        await Promise.all([
            writeFile(input, 'import "./nested.js"; import "./base.css"; globalThis.value = 2;'),
            writeFile(join(fixture.path, "nested.js"), 'import "./base.css"; import "./nested.css";'),
            writeFile(join(fixture.path, "base.css"), "body { color: red; }\r\n"),
            writeFile(join(fixture.path, "nested.css"), "body { color: blue; }\n"),
        ]);
        const bundle = await bundleWithRolldown(browserBundleOptions({
            input,
            plugins: [collectBundleCss("index.css")],
        }));
        expect(Array.from(bundle.keys()).sort()).toEqual(["index.css", "index.js"]);
        const css = bundle.get("index.css");
        expect(css).toMatch(/^body \{ color: red; \}\n+body \{ color: blue; \}\n$/);
        const context = {};
        runInNewContext(bundle.get("index.js"), context);
        expect(context).toEqual({ value: 2 });
    });

    it("未解析的导入应使构建失败，而不是留给 Wiki 运行时", async ({ onTestFinished }) => {
        const fixture = await mkdtempDisposable(join(tmpdir(), "interface-rolldown-"));
        onTestFinished(fixture.remove);
        const input = join(fixture.path, "index.js");
        await writeFile(input, 'import "./missing.js";');
        await expect(bundleWithRolldown(browserBundleOptions({ input }))).rejects.toThrow(/missing\.js/);
    });
});
