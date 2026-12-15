import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    info: vi.fn(),
    spawnAsync: vi.fn(),
    assertGeneratedArtifactsDeclared: vi.fn(),
    rm: vi.fn(),
}));

vi.mock("../../../scripts/modules/console.js", () => ({
    "default": {
        info: mocks.info,
    },
}));
vi.mock("../../../scripts/modules/spawnAsync.js", () => ({
    "default": mocks.spawnAsync,
}));
vi.mock("../../../scripts/modules/artifactManifest.js", () => ({
    assertGeneratedArtifactsDeclared: mocks.assertGeneratedArtifactsDeclared,
}));
vi.mock("node:fs", () => ({
    "default": {
        promises: {
            rm: mocks.rm,
        },
    },
}));

beforeEach(() => {
    mocks.spawnAsync.mockResolvedValue(undefined);
    mocks.assertGeneratedArtifactsDeclared.mockResolvedValue(undefined);
    mocks.rm.mockResolvedValue(undefined);
});

it("在运行生成器前清空旧产物，结束后再做产物清单双向核对", async () => {
    await import("../../../scripts/buildArtifacts/index.js");

    expect(mocks.rm).toHaveBeenCalledWith(path.join("dist", "_generated", "gadgets"), { recursive: true, force: true });
    expect(mocks.spawnAsync.mock.calls).toEqual([
        ["node", ["scripts/browserify/index.js"]],
        ["node", ["scripts/vendor/index.js"]],
        ["node", ["scripts/buildPackages/index.js"]],
    ]);
    expect(mocks.assertGeneratedArtifactsDeclared).toHaveBeenCalledWith({ checkMissing: true });
    expect(mocks.rm.mock.invocationCallOrder[0]).toBeLessThan(mocks.spawnAsync.mock.invocationCallOrder[0]);
    expect(mocks.spawnAsync.mock.invocationCallOrder.at(-1)).toBeLessThan(mocks.assertGeneratedArtifactsDeclared.mock.invocationCallOrder[0]);
});
