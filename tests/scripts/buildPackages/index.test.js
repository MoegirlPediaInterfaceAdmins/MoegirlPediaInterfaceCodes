import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
    dirs: {},
    existing: new Set(),
    spawnCalls: [],
    logs: [],
}));

vi.mock("node:fs", () => ({
    "default": {
        promises: {
            readdir: vi.fn((dirPath, options) => {
                const entries = state.dirs[String(dirPath)];
                if (!entries) {
                    return Promise.reject(Object.assign(new Error(`ENOENT: ${dirPath}`), { code: "ENOENT" }));
                }
                return Promise.resolve(options?.withFileTypes ? entries : entries.map((entry) => entry.name));
            }),
            access: vi.fn((target) => {
                if (state.existing.has(String(target))) {
                    return Promise.resolve();
                }
                return Promise.reject(Object.assign(new Error(`ENOENT: ${target}`), { code: "ENOENT" }));
            }),
        },
    },
}));

vi.mock("#modules/spawnAsync.js", () => ({
    "default": vi.fn((command, args) => {
        state.spawnCalls.push([command, args]);
        return Promise.resolve({ stdout: "", stderr: "" });
    }),
}));

vi.mock("#modules/console.js", () => ({
    "default": {
        info: (...args) => state.logs.push(args),
        log: () => {},
        warn: () => {},
        error: () => {},
    },
    prefixable: ["log", "warn", "debug", "info", "error"],
    split: vi.fn(),
    dump: vi.fn(),
    originalConsole: console,
}));

vi.mock("#modules/artifactManifest.js", () => ({
    assertGeneratedArtifactsDeclared: vi.fn().mockResolvedValue(undefined),
}));

const dir = (name) => ({ name, isDirectory: () => true, isFile: () => false });
const file = (name) => ({ name, isDirectory: () => false, isFile: () => true });
const baseArgv = [...process.argv];

beforeEach(() => {
    vi.resetModules();
    state.dirs = {};
    state.existing = new Set();
    state.spawnCalls = [];
    state.logs = [];
    process.argv = [...baseArgv, "--check"];
});

afterEach(() => {
    process.argv = baseArgv;
});

it.each(["a.test.ts", "a.test.tsx"])("发现测试文件 %s 但缺少 vitest.config.ts 时显式失败", async (testFile) => {
    state.dirs = {
        packages: [dir("Foo")],
        [path.join("packages", "Foo", "tests")]: [file(testFile)],
        [path.join("packages", "Foo", "scripts")]: [],
    };

    const error = await import("#scripts/buildPackages/index.js").catch((reason) => reason);

    expect(error).toBeInstanceOf(AggregateError);
    expect(error.errors[0].message).toContain("vitest.config.ts");
    expect(state.spawnCalls).toEqual([]);
});

it("有 vitest.config.ts 时照常执行包内测试", async () => {
    const packageDir = path.join("packages", "Foo");
    state.dirs = {
        packages: [dir("Foo")],
        [path.join(packageDir, "tests")]: [file("a.test.ts")],
        [path.join(packageDir, "scripts")]: [],
    };
    state.existing = new Set([path.join(packageDir, "vitest.config.ts")]);

    await import("#scripts/buildPackages/index.js");

    expect(state.spawnCalls).toHaveLength(1);
    const [command, args] = state.spawnCalls[0];
    expect(command).toBe(process.execPath);
    expect(args[0]).toBe(path.resolve("node_modules", "vitest", "vitest.mjs"));
    expect(args.at(-1)).toBe(packageDir);
});

it("声明了产物的包缺少脚本目录时仍报错", async () => {
    state.dirs = { packages: [dir("Foo")] };
    state.existing = new Set([path.join("packages", "Foo", "artifacts.yaml")]);
    const error = await import("#scripts/buildPackages/index.js").catch((reason) => reason);
    expect(error.errors[0].code).toBe("ENOENT");
    expect(state.spawnCalls).toEqual([]);
});

it("shared 无构建脚本时仍执行单元测试", async () => {
    const packageDir = path.join("packages", "shared");
    state.dirs = {
        packages: [dir("shared")],
        [path.join(packageDir, "tests")]: [file("errors.test.ts")],
    };
    state.existing = new Set([path.join(packageDir, "vitest.config.ts")]);
    await import("#scripts/buildPackages/index.js");
    expect(state.spawnCalls).toHaveLength(1);
    expect(state.spawnCalls[0][1].at(-1)).toBe(packageDir);
});

it("没有测试文件且没有配置的包不受影响", async () => {
    state.dirs = {
        packages: [dir("Bar")],
        [path.join("packages", "Bar", "scripts")]: [],
    };

    await expect(import("#scripts/buildPackages/index.js")).resolves.toBeDefined();
    expect(state.spawnCalls).toEqual([]);
});
