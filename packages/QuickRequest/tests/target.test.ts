import { afterEach, expect, it, vi } from "vitest";
import type { MainDialogData } from "#packages/QuickRequest/src/types.ts";

const resolveTarget = vi.fn<() => string | false>();
const prefetchConfig = vi.fn();
const showError = vi.fn();
const openWindow = vi.fn<(dialog: { resolveTargetPage: () => string }, data: MainDialogData) => void>();

vi.mock("#packages/QuickRequest/src/registry.ts", () => ({
    buildContext: () => ({}),
    resolveRequestType: () => ({ availability: () => true, resolveTarget }),
}));
vi.mock("#packages/QuickRequest/src/entries.ts", () => ({ mountEntries: vi.fn() }));
vi.mock("#packages/QuickRequest/src/config.ts", () => ({ prefetchConfig }));
vi.mock("#packages/QuickRequest/src/messageDialog.ts", () => ({ showError }));
vi.mock("#packages/QuickRequest/src/openWindow.ts", () => ({ openWindow }));
vi.mock("#packages/QuickRequest/src/api.ts", () => ({ getApiForSite: vi.fn(), isCurrentHost: () => true }));

afterEach(() => {
    vi.unstubAllGlobals();
});

it("入口拒绝无讨论页的请求，否则只解析一次默认目标并允许配置覆盖", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("$", vi.fn());
    vi.stubGlobal("mw", { config: { get: () => "Example" } });
    vi.stubGlobal("OO", { ui: { ProcessDialog: vi.fn() } });
    await import("#packages/QuickRequest/src/index.ts");

    resolveTarget.mockReturnValueOnce(false);
    window.libQuickRequest?.open("edit");
    expect(showError).toHaveBeenCalledWith("无法发起请求", "当前页面没有对应的讨论页。");
    expect(prefetchConfig).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();

    resolveTarget.mockReturnValueOnce("Talk:Example");
    window.libQuickRequest?.open("edit");
    const [dialog, data] = openWindow.mock.calls[0];
    expect(data.defaultTargetPage).toBe("Talk:Example");
    const target = Object.assign(dialog, data);
    expect(target.resolveTargetPage()).toBe("Talk:Example");
    Object.assign(target, { typeConfig: { targetPage: "Project:Board" } });
    expect(target.resolveTargetPage()).toBe("Project:Board");
    expect(resolveTarget).toHaveBeenCalledTimes(2);
});
