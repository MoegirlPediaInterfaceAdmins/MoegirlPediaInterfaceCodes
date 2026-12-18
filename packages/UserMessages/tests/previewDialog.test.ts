import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AmbiguousSubmissionStore } from "#packages/UserMessages/src/submissionState.ts";

const {
    sendEdit,
    fetchLastSectionAnchor,
    confirmRetry,
    confirmAmbiguousRetry,
    showError,
} = vi.hoisted(() => ({
    sendEdit: vi.fn(),
    fetchLastSectionAnchor: vi.fn(),
    confirmRetry: vi.fn(),
    confirmAmbiguousRetry: vi.fn(),
    showError: vi.fn(),
}));

vi.mock("#packages/UserMessages/src/send.ts", () => ({
    sendEdit,
    fetchLastSectionAnchor,
}));
vi.mock("#packages/UserMessages/src/messageDialog.ts", () => ({
    confirmAmbiguousRetry,
    confirmRetry,
    showError,
}));

class FakeProcessDialog {
    public readonly fake = true;
}
Reflect.set(FakeProcessDialog, "static", {});

class FakeProcess {
    public readonly step: () => Promise<void>;

    public constructor(step: () => Promise<void>) {
        this.step = step;
    }
}

interface DialogUnderTest {
    sendParams: { targetUser: string; text: string; summary: string } | null;
    sending: boolean;
    ambiguousStore: AmbiguousSubmissionStore;
    setSending: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    getActionProcess: (action: string) => FakeProcess;
}

describe("PreviewDialog 发送流程", () => {
    beforeEach(() => {
        vi.resetModules();
        sendEdit.mockReset();
        fetchLastSectionAnchor.mockReset();
        confirmRetry.mockReset();
        confirmAmbiguousRetry.mockReset();
        showError.mockReset();
        vi.stubGlobal("wgULS", (simplified: string) => simplified);
        vi.stubGlobal("OO", { ui: { ProcessDialog: FakeProcessDialog, Process: FakeProcess } });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const createStore = async (): Promise<AmbiguousSubmissionStore> => {
        const { AmbiguousSubmissionStore: Store } = await import("#packages/UserMessages/src/submissionState.ts");
        return new Store();
    };

    const createDialog = async (options: {
        store?: AmbiguousSubmissionStore;
        params?: { targetUser: string; text: string; summary: string };
    } = {}): Promise<DialogUnderTest> => {
        const { PreviewDialog } = await import("#packages/UserMessages/src/previewDialog.ts");
        const dialog = Object.create(PreviewDialog.prototype) as DialogUnderTest;
        dialog.sendParams = options.params ?? { targetUser: "Example", text: "body", summary: "summary" };
        dialog.sending = false;
        dialog.ambiguousStore = options.store ?? await createStore();
        dialog.setSending = vi.fn((sending: boolean) => {
            dialog.sending = sending;
        });
        dialog.close = vi.fn();
        return dialog;
    };

    it("结果未知时提示核对历史，选关闭后恢复按钮且不自动重试", async () => {
        sendEdit.mockResolvedValueOnce({ ok: false, code: "http", detail: "发送失败（http）", ambiguous: true });
        confirmAmbiguousRetry.mockResolvedValueOnce("close");
        const dialog = await createDialog();

        await dialog.getActionProcess("send").step();

        expect(confirmAmbiguousRetry).toHaveBeenCalledWith("发送结果未知", "发送失败（http）");
        expect(confirmRetry).not.toHaveBeenCalled();
        expect(sendEdit).toHaveBeenCalledTimes(1);
        expect(dialog.setSending).toHaveBeenLastCalledWith(false);
        expect(dialog.close).not.toHaveBeenCalled();
    });

    it("关闭结果未知提示后再次按发送会先确认，不确认时不再发 POST", async () => {
        sendEdit.mockResolvedValueOnce({ ok: false, code: "http", detail: "发送失败（http）", ambiguous: true });
        confirmAmbiguousRetry.mockResolvedValueOnce("close").mockResolvedValueOnce("close");
        const dialog = await createDialog();

        await dialog.getActionProcess("send").step();
        expect(sendEdit).toHaveBeenCalledTimes(1);
        expect(confirmAmbiguousRetry).toHaveBeenCalledTimes(1);

        await dialog.getActionProcess("send").step();
        expect(confirmAmbiguousRetry).toHaveBeenCalledTimes(2);
        expect(confirmAmbiguousRetry).toHaveBeenLastCalledWith("发送结果未知", "发送失败（http）");
        expect(sendEdit).toHaveBeenCalledTimes(1);
        expect(dialog.close).not.toHaveBeenCalled();
        expect(dialog.setSending).toHaveBeenLastCalledWith(false);
    });

    it("结果未知后再次按发送并明确仍要重试时才发第二次 POST", async () => {
        sendEdit
            .mockResolvedValueOnce({ ok: false, code: "http", detail: "发送失败（http）", ambiguous: true })
            .mockResolvedValueOnce({ ok: true, newrevid: 789 });
        confirmAmbiguousRetry.mockResolvedValueOnce("close").mockResolvedValueOnce("retry");
        fetchLastSectionAnchor.mockResolvedValueOnce("section");
        const dialog = await createDialog();

        await dialog.getActionProcess("send").step();
        expect(sendEdit).toHaveBeenCalledTimes(1);

        await dialog.getActionProcess("send").step();
        expect(confirmAmbiguousRetry).toHaveBeenCalledTimes(2);
        expect(sendEdit).toHaveBeenCalledTimes(2);
        expect(dialog.close).toHaveBeenCalledWith({ action: "sent", anchor: "section" });
    });

    it("返回主表单后原样重开同一份预览，未再次确认前不会发送第二次", async () => {
        sendEdit.mockResolvedValueOnce({ ok: false, code: "http", detail: "发送失败（http）", ambiguous: true });
        confirmAmbiguousRetry.mockResolvedValueOnce("close").mockResolvedValueOnce("close");
        const store = await createStore();
        const first = await createDialog({ store });

        await first.getActionProcess("send").step();
        expect(sendEdit).toHaveBeenCalledTimes(1);
        expect(confirmAmbiguousRetry).toHaveBeenCalledTimes(1);

        // 模拟「返回」后主表单保留，再次打开同一份未改动内容的预览
        const reopened = await createDialog({ store });
        await reopened.getActionProcess("send").step();

        expect(confirmAmbiguousRetry).toHaveBeenCalledTimes(2);
        expect(confirmAmbiguousRetry).toHaveBeenLastCalledWith("发送结果未知", "发送失败（http）");
        expect(sendEdit).toHaveBeenCalledTimes(1);
        expect(reopened.close).not.toHaveBeenCalled();
        expect(reopened.setSending).toHaveBeenLastCalledWith(false);
    });

    it("内容变化后重开预览不继承旧的结果未知提示", async () => {
        sendEdit
            .mockResolvedValueOnce({ ok: false, code: "http", detail: "发送失败（http）", ambiguous: true })
            .mockResolvedValueOnce({ ok: true, newrevid: 789 });
        confirmAmbiguousRetry.mockResolvedValueOnce("close");
        fetchLastSectionAnchor.mockResolvedValueOnce("anchor");
        const store = await createStore();
        const first = await createDialog({ store });

        await first.getActionProcess("send").step();
        expect(sendEdit).toHaveBeenCalledTimes(1);

        const changed = await createDialog({
            store,
            params: { targetUser: "Example", text: "body changed", summary: "summary" },
        });
        await changed.getActionProcess("send").step();

        expect(confirmAmbiguousRetry).toHaveBeenCalledTimes(1);
        expect(sendEdit).toHaveBeenCalledTimes(2);
        expect(changed.close).toHaveBeenCalledWith({ action: "sent", anchor: "anchor" });
    });

    it("明确失败时走重试，重试成功后关闭并带回锚点", async () => {
        sendEdit
            .mockResolvedValueOnce({ ok: false, code: "ratelimited", detail: "发送失败（ratelimited）", ambiguous: false })
            .mockResolvedValueOnce({ ok: true, newrevid: 456 });
        confirmRetry.mockResolvedValueOnce("retry");
        fetchLastSectionAnchor.mockResolvedValueOnce("anchor");
        const dialog = await createDialog();

        await dialog.getActionProcess("send").step();

        expect(confirmRetry).toHaveBeenCalledWith("发送失败", "发送失败（ratelimited）");
        expect(confirmAmbiguousRetry).not.toHaveBeenCalled();
        expect(fetchLastSectionAnchor).toHaveBeenCalledWith(456);
        expect(dialog.close).toHaveBeenCalledWith({ action: "sent", anchor: "anchor" });
        expect(sendEdit).toHaveBeenCalledTimes(2);
    });
});
