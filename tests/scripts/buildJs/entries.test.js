import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { bundleEntry, importsShared } from "#scripts/buildJs/entries.js";

it("只识别静态共享导入", () => {
    expect(importsShared("entry.js", '/* import "#shared/test.ts"; */ const text = "#shared/test.ts";')).toBe(false);
    expect(importsShared("entry.js", 'import("#shared/test.ts");')).toBe(false);
    expect(importsShared("entry.js", 'import "#shared/test.ts";')).toBe(true);
});

it("将共享模块打包为独立脚本并保留运行时 require", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "build-js-"));
    const input = path.join(dir, "entry.js");
    try {
        const source = 'import { createOpenWindow } from "#shared/ooui/openWindow.ts"; require("vue").use(createOpenWindow);';
        expect(importsShared(input, source)).toBe(true);
        await writeFile(input, source);
        const code = await bundleEntry(input);
        const use = vi.fn();
        const load = vi.fn(() => ({ use }));
        runInNewContext(code, { require: load });
        expect(load).toHaveBeenCalledWith("vue");
        expect(use).toHaveBeenCalledWith(expect.any(Function));
        await writeFile(input, 'import "#shared/missing.ts";');
        await expect(bundleEntry(input)).rejects.toThrow();
    } finally {
        await rm(dir, { recursive: true });
    }
});
