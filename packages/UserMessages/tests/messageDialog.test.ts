import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { openWindow } = vi.hoisted(() => ({ openWindow: vi.fn() }));

vi.mock("#packages/UserMessages/src/openWindow.ts", () => ({ openWindow }));

class FakeMessageDialog {
    public readonly fake = true;
}

describe("confirmAmbiguousRetry", () => {
    beforeEach(() => {
        vi.resetModules();
        openWindow.mockReset();
        vi.stubGlobal("OO", { ui: { MessageDialog: FakeMessageDialog } });
        vi.stubGlobal("wgULS", (simplified: string) => simplified);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("结果未知时先提示核对历史，并把关闭作为主按钮", async () => {
        openWindow.mockImplementationOnce((_dialog: unknown, _data: unknown, onClosed?: (result: { action?: string } | undefined) => void) => {
            onClosed?.({ action: "close" });
        });
        const { confirmAmbiguousRetry } = await import("#packages/UserMessages/src/messageDialog.ts");

        await expect(confirmAmbiguousRetry("发送结果未知", "发送失败（http）")).resolves.toBe("close");

        const [, data] = openWindow.mock.calls[0] as [unknown, { title: string; message: string; actions: Record<string, unknown>[] }];
        expect(data.title).toBe("发送结果未知");
        expect(data.message).toContain("发送失败（http）");
        expect(data.message).toContain("请先查看目标用户讨论页的历史");
        expect(data.actions).toEqual([
            expect.objectContaining({ action: "close", flags: ["safe", "primary"] }),
            expect.objectContaining({ action: "retry", label: "仍要重试" }),
        ]);
    });

    it("用户显式选择仍要重试时返回 retry", async () => {
        openWindow.mockImplementationOnce((_dialog: unknown, _data: unknown, onClosed?: (result: { action?: string } | undefined) => void) => {
            onClosed?.({ action: "retry" });
        });
        const { confirmAmbiguousRetry } = await import("#packages/UserMessages/src/messageDialog.ts");

        await expect(confirmAmbiguousRetry("发送结果未知", "发送失败（http）")).resolves.toBe("retry");
    });
});
