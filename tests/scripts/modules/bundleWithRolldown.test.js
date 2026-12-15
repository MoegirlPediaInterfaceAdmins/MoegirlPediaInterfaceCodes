import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { buildGadget } from "../../../scripts/modules/bundleWithRolldown.js";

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
        const { js, css } = await buildGadget(input, { css: true });
        expect(css).toMatch(/^body \{ color: red; \}\n+body \{ color: blue; \}\n$/);
        const context = {};
        runInNewContext(js, context);
        expect(context).toEqual({ value: 2 });
    });

    it("只在要求输出样式时才接受 CSS 产物", async ({ onTestFinished }) => {
        const fixture = await mkdtempDisposable(join(tmpdir(), "interface-rolldown-"));
        onTestFinished(fixture.remove);
        const input = join(fixture.path, "index.js");
        await writeFile(input, "globalThis.value = 2;");
        expect((await buildGadget(input)).css).toBeUndefined();
        await expect(buildGadget(input, { css: true })).rejects.toThrow(/意外的打包产物/);
    });

    it("未解析的导入应使构建失败，而不是留给 Wiki 运行时", async ({ onTestFinished }) => {
        const fixture = await mkdtempDisposable(join(tmpdir(), "interface-rolldown-"));
        onTestFinished(fixture.remove);
        const input = join(fixture.path, "index.js");
        await writeFile(input, 'import "./missing.js";');
        await expect(buildGadget(input)).rejects.toThrow(/missing\.js/);
    });
});
