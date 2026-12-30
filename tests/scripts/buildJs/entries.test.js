import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { parse } from "acorn";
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

it("共享入口按生产 tsc 的赋值语义降级类字段并保留静态继承", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "build-js-"));
    const input = path.join(dir, "entry.js");
    try {
        await writeFile(input, `
            import { createOpenWindow } from "#shared/ooui/openWindow.ts";
            class Dialog extends Base {
                static config = { ...super.config, open: createOpenWindow };
                value = 42;
            }
            use(new Dialog(), Dialog.config);
        `);
        const code = await bundleEntry(input);
        parse(code, { ecmaVersion: 2020 });
        const use = vi.fn();
        class Base {
            static config = { inherited: true };
            set value(value) {
                this.received = value;
            }
        }
        runInNewContext(code, { Base, use });
        expect(use).toHaveBeenCalledWith(expect.objectContaining({ received: 42 }), { inherited: true, open: expect.any(Function) });
    } finally {
        await rm(dir, { recursive: true });
    }
});

it("沿本地导入和再导出查找共享模块并处理循环引用", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "build-js-"));
    const input = path.join(dir, "entry.js");
    const helper = path.join(dir, "helper.js");
    try {
        await writeFile(input, 'import { open } from "./helper.js"; use(open);');
        await writeFile(helper, 'import "./entry.js"; export const open = 1;');
        expect(importsShared(input)).toBe(false);
        await writeFile(helper, 'export { createOpenWindow as open } from "#shared/ooui/openWindow.ts";');
        expect(importsShared(helper)).toBe(true);
        expect(importsShared(input)).toBe(true);
        const use = vi.fn();
        runInNewContext(await bundleEntry(input), { use });
        expect(use).toHaveBeenCalledWith(expect.any(Function));
        runInNewContext(await bundleEntry(helper));
    } finally {
        await rm(dir, { recursive: true });
    }
});
