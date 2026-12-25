import { afterEach, expect, it, vi } from "vitest";
import { createOpenWindow } from "#packages/shared/src/ooui/openWindow.ts";
import { createMessageDialogs } from "#packages/shared/src/ooui/messageDialog.ts";

afterEach(() => {
    vi.unstubAllGlobals();
});

it("按 Esc 时先清理窗口再通知调用方，结果未知时不会自动重试", async () => {
    const events: string[] = [];
    class WindowManager {
        public readonly $element = { remove: () => events.push("remove") };
        public readonly addWindows = vi.fn();
        public readonly openWindow = () => ({ closed: Promise.resolve(undefined) });
        public readonly destroy = () => events.push("destroy");
    }
    vi.stubGlobal("OO", { ui: { WindowManager, MessageDialog: vi.fn() } });
    vi.stubGlobal("wgULS", (text: string) => text);
    vi.stubGlobal("document", { body: {} });
    vi.stubGlobal("$", () => ({ append: () => events.push("append") }));
    const dialogs = createMessageDialogs(createOpenWindow("test"), "test", () => "请核实");
    const action = await dialogs.confirmAmbiguousRetry("结果未知", "失败");
    expect(events).toEqual(["append", "remove", "destroy"]);
    expect(action).toBe("close");
    await expect(dialogs.confirmRetry("重试", "失败")).resolves.toBe("close");
    await expect(dialogs.showError("错误", "失败")).resolves.toBeUndefined();
});
