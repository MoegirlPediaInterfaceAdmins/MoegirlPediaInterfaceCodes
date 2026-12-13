import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 被测对象是入口脚本（import 即执行全部流程），mock 掉全部 I/O 依赖后按用例
// vi.resetModules() + 重新动态 import 来驱动；雷模块的处理惯例见 createCommit.test.js。
// attribution / countCommitChanges / mailmap 保持真实——被测行为正是三者的交互
vi.mock("../../modules/octokit.js", () => ({
    isInGithubActions: false,
    isInMasterBranch: true,
    isInMoegirlPediaInterfaceCodes: true,
    debugLoggingEnabled: false,
    debugConsole: { log: vi.fn(), info: vi.fn() },
    octokit: {
        rest: {
            users: {
                // 返回伪造密钥即可：gpg --import 由下面的 child_process mock 拦截
                listGpgKeysForUser: vi.fn(() => Promise.resolve({ data: [{ key_id: "FAKEKEY", raw_key: "FAKE" }] })),
            },
        },
    },
}));

vi.mock("node:child_process", async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        // gpg --import 不真正执行，直接回调成功；child_process.execFile 本就是
        // 回调式 API，被测脚本一侧用 promisify 消费
        /* eslint-disable promise/prefer-await-to-callbacks -- 见上 */
        execFile: (_command, _args, _options, callback) => {
            callback(null, { stdout: "", stderr: "" });
        },
        /* eslint-enable promise/prefer-await-to-callbacks */
    };
});

const gitState = vi.hoisted(() => ({ commits: [] }));
vi.mock("../../modules/git.js", () => ({
    "default": {
        log: vi.fn(() => Promise.resolve({ all: gitState.commits })),
        raw: vi.fn(),
        env: vi.fn(),
    },
}));

vi.mock("../../modules/mkdtmp.js", () => ({
    "default": () => Promise.resolve("/tmp/mgp-fake"),
}));

vi.mock("node:fs", async (importOriginal) => {
    const actual = await importOriginal();
    return {
        "default": {
            ...actual,
            promises: {
                ...actual.promises,
                chmod: vi.fn(() => Promise.resolve()),
                writeFile: vi.fn(() => Promise.resolve()),
                stat: vi.fn(() => Promise.resolve({})),
            },
        },
    };
});

const jsonState = vi.hoisted(() => ({ writeCalls: [] }));
vi.mock("../../modules/jsonModule.js", () => ({
    "default": {
        writeFile: vi.fn((...args) => {
            jsonState.writeCalls.push(args);
            return Promise.resolve();
        }),
    },
}));

vi.mock("../../modules/createCommit.js", () => ({
    "default": vi.fn(() => Promise.resolve()),
}));

const botsState = vi.hoisted(() => ({ bots: [] }));
vi.mock("../../modules/yamlModule.js", () => ({
    "default": {
        // bots.yaml 顶层就是数组
        readFile: () => Promise.resolve(botsState.bots),
    },
}));

// 邮箱选用 mailmap 必然没有的 example.com，使主作者与 co-author 都走 GH: 路径；
// 两者显示名相同即解析出同一用户名——这正是「同一人双计」的最小复现
const selfCoAuthorCommit = {
    hash: "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
    _date: "2026-01-02T03:04:05+00:00",
    authorName: "AnnAngela",
    _authorEmail: "author@example.com",
    committerName: "AnnAngela",
    _committerEmail: "committer@example.com",
    _signatureKey: "",
    _signatureStatus: "N",
    _signatureSigner: "",
    parents: "",
    coAuthors: "Co-authored-by: AnnAngela <coauthor@example.com>\n",
    diff: { files: [{ file: "src/global/zh/a.js", changes: 3 }] },
};

// 时间范围的起点取决于生成时刻，固定系统时间使期望值可以预先确定
beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T08:00:00+08:00"));
    vi.resetModules();
    gitState.commits = [structuredClone(selfCoAuthorCommit)];
    botsState.bots = [];
});

afterEach(() => {
    jsonState.writeCalls = [];
    vi.useRealTimers();
});

// fixture 提交发生在 2026-01-02：在 365 日内、180 日外
const countedOnce = { all: 1, "365d": 1, "180d": 0 };
const notCounted = { all: 0, "365d": 0, "180d": 0 };
const entryOf = (history, username) => history.users[username];

const importScript = async () => {
    try {
        await import("../../generateCommitsHistory/index.js");
        return null;
    } catch (error) {
        return error;
    }
};

const lastHistoryWrite = () => jsonState.writeCalls.find(([target]) => target === "src/global/zh/GHIAHistory.json")?.[1];

describe("generateCommitsHistory 归属去重", () => {
    it("提交者与 co-author 解析为同一用户名时，同一提交只计一次", async () => {
        const rejection = await importScript();
        expect(rejection).toBeNull();
        const history = lastHistoryWrite();
        expect(entryOf(history, "GH:AnnAngela").interface).toEqual(countedOnce);
    });

    it("去重键是用户名+提交哈希：同一用户的不同提交仍分别记录", async () => {
        gitState.commits = [
            structuredClone(selfCoAuthorCommit),
            { ...structuredClone(selfCoAuthorCommit), hash: "ffffffffffffffffffffffffffffffffffffffff", coAuthors: "" },
        ];
        const rejection = await importScript();
        expect(rejection).toBeNull();
        const history = lastHistoryWrite();
        expect(entryOf(history, "GH:AnnAngela").interface).toEqual({ all: 2, "365d": 2, "180d": 0 });
    });

    it("不同用户各自记录，互不影响", async () => {
        gitState.commits = [{
            ...structuredClone(selfCoAuthorCommit),
            coAuthors: "Co-authored-by: Bob <bob@example.com>\n",
        }];
        const rejection = await importScript();
        expect(rejection).toBeNull();
        const history = lastHistoryWrite();
        expect(entryOf(history, "GH:AnnAngela").interface).toEqual(countedOnce);
        expect(entryOf(history, "GH:Bob").interface).toEqual(countedOnce);
    });

    it("co-author 解析出的用户名在 bots 列表中时不计入历史", async () => {
        botsState.bots = ["GH:Bob"];
        gitState.commits = [{
            ...structuredClone(selfCoAuthorCommit),
            coAuthors: "Co-authored-by: Bob <bob@example.com>\n",
        }];
        const rejection = await importScript();
        expect(rejection).toBeNull();
        const history = lastHistoryWrite();
        expect(entryOf(history, "GH:AnnAngela").interface).toEqual(countedOnce);
        expect(entryOf(history, "GH:Bob")).toBeUndefined();
    });
});

it("只写出一份历史文件，顶部带生成时刻与两个时间范围的起点", async () => {
    expect(await importScript()).toBeNull();
    const history = lastHistoryWrite();
    expect(history.generatedAt).toBe("2026-12-02T08:00:00+08:00");
    expect(history.since).toEqual({ "365d": "2025-12-02T00:00:00+08:00", "180d": "2026-06-05T00:00:00+08:00" });
    expect(jsonState.writeCalls.map(([target]) => target).filter((target) => target.startsWith("src/"))).toEqual(["src/global/zh/GHIAHistory.json"]);
});

it("界面与 Widget 贡献分别计数；同目录多文件只计一次，部署链接和构建产物不计", async () => {
    gitState.commits[0].diff.files.push(
        { file: "widgets/zh/BatchEdit/readme.wiki", changes: 2 },
        { file: "widgets/zh/BatchEdit/script.js", changes: 3 },
        { file: "widgets/zh/BatchEdit/script.css", changes: 1 },
        { file: "widgets/commons/BatchEdit", changes: 1 },
        { file: "widgets/commons/Standalone/style.css", changes: 2 },
        { file: "dist/widgets/zh/BatchEdit.wiki", changes: 4 },
    );
    expect(await importScript()).toBeNull();
    expect(entryOf(lastHistoryWrite(), "GH:AnnAngela")).toEqual({
        "interface": countedOnce,
        widget: { all: 2, "365d": 2, "180d": 0 },
        lastInterfaceAdminEdit: "2026-01-02T11:04:05+08:00",
    });
});

it("合并提交仅归属与所有父提交不同的 Widget 源码", async () => {
    gitState.commits[0].parents = "first second";
    gitState.commits[0].diff = null;
    const { "default": git } = await import("../../modules/git.js");
    git.raw.mockResolvedValueOnce("2\t1\twidgets/zh/BatchEdit/script.js\n2\t1\twidgets/zh/AlreadyCounted/readme.wiki\n")
        .mockResolvedValueOnce("3\t2\twidgets/zh/BatchEdit/script.js\n");
    expect(await importScript()).toBeNull();
    const history = lastHistoryWrite();
    expect(Object.keys(history.users)).toEqual(["GH:AnnAngela"]);
    expect(entryOf(history, "GH:AnnAngela")).toEqual({ "interface": notCounted, widget: countedOnce, lastInterfaceAdminEdit: "2026-01-02T11:04:05+08:00" });
});

it.each([
    ["src/gadgets/Example/Gadget-Example.js", "2026-11-02T08:00:00+08:00"],
    ["src/global/zh/Example.json", "2026-01-02T11:04:05+08:00"],
])("合并提交中独有路径 %s 按专项规则决定是否更新时间", async (file, expected) => {
    gitState.commits.push({
        ...structuredClone(selfCoAuthorCommit),
        hash: "ffffffffffffffffffffffffffffffffffffffff",
        _date: "2026-11-02T00:00:00+00:00",
        parents: "first second",
        diff: null,
    });
    const { "default": git } = await import("../../modules/git.js");
    // 只相对第一父有差异的 JS，也不能让 JSON 合并提交计入专项。
    git.raw.mockResolvedValueOnce(`2\t1\t${file}\n2\t1\tsrc/global/zh/AlreadyCounted.js\n`)
        .mockResolvedValueOnce(`3\t2\t${file}\n`);
    expect(await importScript()).toBeNull();
    const { "GH:AnnAngela": author } = lastHistoryWrite().users;
    expect(author.interface["180d"]).toBe(1);
    expect(author.lastInterfaceAdminEdit).toBe(expected);
});

it("专项活跃度归属个人，不把更新 JSON 或构建脚本当作界面编辑", async () => {
    gitState.commits = [{
        ...structuredClone(selfCoAuthorCommit),
        coAuthors: "Co-authored-by: Bob <bob@example.com>\n",
    }, {
        ...structuredClone(selfCoAuthorCommit),
        hash: "ffffffffffffffffffffffffffffffffffffffff",
        _date: "2026-11-02T00:00:00+00:00",
        diff: { files: [
            { file: "src/global/zh/Example.json", changes: 1 },
            { file: "packages/QuickRequest/scripts/build.js", changes: 2 },
        ] },
    }];
    expect(await importScript()).toBeNull();
    const { users } = lastHistoryWrite();
    expect(users["GH:AnnAngela"].interface["180d"]).toBe(2);
    expect(users["GH:AnnAngela"].lastInterfaceAdminEdit).toBe("2026-01-02T11:04:05+08:00");
    expect(users["GH:Bob"].lastInterfaceAdminEdit).toBe("2026-01-02T11:04:05+08:00");
});
