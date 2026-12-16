import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
    dirs: {},
    existing: new Set(),
    spawnCalls: [],
    logs: [],
}));

const normalize = (target) => String(target).replaceAll("\\", "/");

vi.mock("node:fs", () => ({
    "default": {
        promises: {
            readdir: vi.fn((dirPath, options) => {
                const entries = state.dirs[String(dirPath).replaceAll("\\", "/")];
                if (!entries) {
                    return Promise.reject(Object.assign(new Error(`ENOENT: ${dirPath}`), { code: "ENOENT" }));
                }
                return Promise.resolve(options?.withFileTypes ? entries : entries.map((entry) => entry.name));
            }),
            access: vi.fn((target) => {
                if (state.existing.has(String(target).replaceAll("\\", "/"))) {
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

it("发现测试文件但缺少 vitest.config.ts 时显式失败", async () => {
    state.dirs = {
        packages: [dir("Foo")],
        "packages/Foo/tests": [file("a.test.ts")],
        "packages/Foo/scripts": [],
    };

    const error = await import("#scripts/buildPackages/index.js").catch((reason) => reason);

    expect(error).toBeInstanceOf(AggregateError);
    expect(error.errors[0].message).toContain("vitest.config.ts");
    expect(state.spawnCalls).toEqual([]);
});

it("有 vitest.config.ts 时照常执行包内测试", async () => {
    state.dirs = {
        packages: [dir("Foo")],
        "packages/Foo/tests": [file("a.test.ts")],
        "packages/Foo/scripts": [],
    };
    state.existing = new Set(["packages/Foo/vitest.config.ts"]);

    await import("#scripts/buildPackages/index.js");

    expect(state.spawnCalls).toHaveLength(1);
    const [command, args] = state.spawnCalls[0];
    expect(command).toBe(process.execPath);
    expect(normalize(args[0])).toContain("node_modules/vitest/vitest.mjs");
    expect(normalize(args.at(-1))).toBe("packages/Foo");
});

it("没有测试文件且没有配置的包不受影响", async () => {
    state.dirs = {
        packages: [dir("Bar")],
        "packages/Bar/scripts": [],
    };

    await expect(import("#scripts/buildPackages/index.js")).resolves.toBeDefined();
    expect(state.spawnCalls).toEqual([]);
});
