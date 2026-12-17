import { afterEach, expect, it, vi } from "vitest";
import type { MainDialogData } from "#packages/QuickRequest/src/types.ts";

const resolveTarget = vi.fn<() => string | false>();
const prefetchConfig = vi.fn();
const showError = vi.fn();
const openWindow = vi.fn<(dialog: { getSetupProcess: (data: MainDialogData) => { execute: () => Promise<void> }; resolveTargetPage: () => string }, data: MainDialogData) => void>();

vi.mock("#packages/QuickRequest/src/registry.ts", () => ({
    buildContext: () => ({}),
    resolveRequestType: () => ({ availability: () => true, resolveTarget }),
}));
vi.mock("#packages/QuickRequest/src/entries.ts", () => ({ mountEntries: vi.fn() }));
vi.mock("#packages/QuickRequest/src/config.ts", () => ({ prefetchConfig, findTypeConfig: () => ({}) }));
vi.mock("#packages/QuickRequest/src/messageDialog.ts", () => ({ showError }));
vi.mock("#packages/QuickRequest/src/openWindow.ts", () => ({ openWindow }));
vi.mock("#packages/QuickRequest/src/api.ts", () => ({ canPreviewParse: () => false, getApiForSite: vi.fn(), isCurrentHost: () => true }));

afterEach(() => {
    vi.unstubAllGlobals();
});

it("入口拒绝无讨论页的请求，否则只解析一次默认目标并允许配置覆盖", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("$", vi.fn());
    vi.stubGlobal("mw", { config: { get: () => "Example" } });
    const ProcessDialog = vi.fn();
    Object.assign(ProcessDialog.prototype, {
        getSetupProcess: () => {
            const steps: (() => void | Promise<void>)[] = [];
            return {
                next(step: () => void | Promise<void>) {
                    steps.push(step);
                    return this;
                },
                execute: async () => {
                    for (const step of steps) {
                        await step();
                    }
                },
            };
        },

        getActions: () => ({ setAbilities: vi.fn(), setMode: vi.fn() }),
    });
    vi.stubGlobal("OO", { ui: { ProcessDialog } });
    await import("#packages/QuickRequest/src/index.ts");

    resolveTarget.mockReturnValueOnce(false);
    window.libQuickRequest?.open("edit");
    expect(showError).toHaveBeenCalledWith("无法发起请求", "当前页面没有对应的讨论页。");
    expect(prefetchConfig).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();

    prefetchConfig.mockResolvedValueOnce({ ok: true, config: {} });
    resolveTarget.mockReturnValueOnce("Talk:Example");
    window.libQuickRequest?.open("edit");
    const [dialog, data] = openWindow.mock.calls[0];
    expect(data.defaultTargetPage).toBe("Talk:Example");
    Object.assign(dialog, {
        loadingPanel: { $element: { detach: vi.fn() } },
        buildForm: vi.fn(),
    });
    await dialog.getSetupProcess(data).execute();
    expect(dialog.resolveTargetPage()).toBe("Talk:Example");
    Object.assign(dialog, { typeConfig: { targetPage: "Project:Board" } });
    expect(dialog.resolveTargetPage()).toBe("Project:Board");
    expect(resolveTarget).toHaveBeenCalledTimes(2);
});
