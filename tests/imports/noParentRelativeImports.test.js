import { readdir, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

// 跨目录引用仓库内模块时写根 package.json 的 imports 说明符（#modules/*、#scripts/*、#packages/*、#shared/*），不写 ../。
// ESLint 的 no-restricted-imports 只检查静态 import 与 export … from，不检查 import() 与 vi.mock()，
// 而本仓库的测试以这两种写法为主，因此在这里扫描源码。
const scannedRoots = ["scripts", "tests", "packages", "shared", "widgets", "src"];
const skippedDirectories = new Set(["node_modules", "dist", ".cache", ".git", ".tmp"]);
// packages/<包名>/src 内部保留相对导入：Navigation_popups 与 HotCat 是按上游逐句移植的代码，需要与上游对照
const allowedFiles = /^packages\/[^/]+\/src\//;
// 说明符的出现形态：`from "…"`、`import("…")`、`vi.mock/doMock/unmock/importActual/importMock("…")`。
// vi.* 方法可以带泛型参数（如 vi.importActual<typeof Mod>("…")），泛型内不能包含尖括号或换行。
const parentRelativeSpecifier = /(\bfrom\s*|\bimport\s*\(?\s*|\bvi\.(?:mock|doMock|unmock|importActual|importMock)(?:<[^<>\n]*>)?\(\s*)(["'])((?:\.\.\/)+[^"'\n]*)\2/g;

/**
 * 递归列出目录下的脚本文件（JS、TS 与 Vue 单文件组件）。
 * @param {string} relativeDir - 相对仓库根目录的路径，统一使用 / 分隔
 * @returns {Promise<string[]>} 相对仓库根目录的文件路径
 */
const listSourceFiles = async (relativeDir) => {
    const files = [];
    for (const entry of await readdir(relativeDir, { withFileTypes: true })) {
        const relativePath = `${relativeDir}/${entry.name}`;
        if (entry.isDirectory()) {
            if (!skippedDirectories.has(entry.name)) {
                files.push(...await listSourceFiles(relativePath));
            }
        } else if (/\.(?:[cm]?[jt]s|[jt]sx|vue)$/.test(entry.name)) {
            files.push(relativePath);
        }
    }
    return files;
};

describe("仓库内的父目录相对导入", () => {
    it("只出现在 packages/<包名>/src 内部", async () => {
        const offenders = [];
        for (const root of scannedRoots) {
            for (const file of await listSourceFiles(root)) {
                if (allowedFiles.test(file)) {
                    continue;
                }
                const source = await readFile(file, "utf8");
                for (const match of source.matchAll(parentRelativeSpecifier)) {
                    offenders.push(`${file}: ${match[3]}`);
                }
            }
        }
        expect(offenders).toEqual([]);
    });
});
