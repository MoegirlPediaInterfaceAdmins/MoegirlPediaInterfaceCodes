import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ logs: [] }));

vi.mock("@actions/core", () => ({
    startGroup: vi.fn(),
    endGroup: vi.fn(),
}));

vi.mock("#modules/console.js", () => {
    const record = (method) => (...args) => {
        state.logs.push({ method, args });
    };
    return {
        "default": {
            log: record("log"),
            info: record("info"),
            warn: record("warn"),
            error: record("error"),
            debug: record("debug"),
        },
        prefixable: ["log", "warn", "debug", "info", "error"],
        split: vi.fn(),
        dump: vi.fn(),
        originalConsole: console,
    };
});

vi.mock("@octokit/rest", () => {
    class Octokit {
        constructor() {
            this.rest = { issues: {} };
            this.hook = { wrap: vi.fn() };
            this.paginate = vi.fn();
            this.auth = vi.fn(() => Promise.resolve({
                type: "token",
                token: "super-secret-token",
                headers: {
                    authorization: "Bearer super-secret-token",
                },
            }));
        }

        static plugin = () => Octokit;
    }
    return { Octokit };
});

beforeEach(() => {
    vi.resetModules();
    state.logs = [];
    vi.stubEnv("GITHUB_ACTIONS", "true");
    vi.stubEnv("GITHUB_REPOSITORY_OWNER", "MoegirlPediaInterfaceAdmins");
    vi.stubEnv("GITHUB_REPOSITORY", "MoegirlPediaInterfaceAdmins/MoegirlPediaInterfaceCodes");
    vi.stubEnv("GITHUB_REF", "refs/heads/master");
    vi.stubEnv("GITHUB_RUN_ID", "123");
    vi.stubEnv("GITHUB_TOKEN", "github-token-value");
});

afterEach(() => {
    vi.unstubAllEnvs();
});

it("Octokit 初始化只输出认证类型，不打印认证对象", async () => {
    await import("#modules/octokit.js");

    const serialized = state.logs
        .flatMap(({ args }) => args)
        .map((arg) => typeof arg === "string" ? arg : JSON.stringify(arg))
        .join("\n");
    expect(serialized).not.toContain("super-secret-token");
    expect(serialized).not.toContain("authorization");
    expect(state.logs).toContainEqual({ method: "log", args: ["authType:", "token"] });
});
