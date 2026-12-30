import type { Client, Page } from "./api.ts";

// 编辑冷却秒数。固定值，不开放配置：有 bot 权限者不受限，其余一律按此间隔提交
export const editCooldown = 20;

// 队列的生命周期跨越关闭与重新整理。排队和请求中的页面都要去重。
export const createQueue = (save: Client["savePage"], update: (count: number) => void, report: (error: unknown) => void) => {
    const pending = new Set<string>();
    let tail = Promise.resolve();
    let nextStart = 0;

    const waitForCooldown = async () => {
        const delay = nextStart - Date.now();
        if (delay > 0) {
            await new Promise<void>((resolve) => setTimeout(resolve, delay));
        }
    };

    const enqueue = (page: Page, summary: string, limited: boolean) => {
        if (pending.has(page.title)) {
            return;
        }
        pending.add(page.title);
        update(pending.size);
        const submit = async (previous?: Promise<void>) => {
            if (previous) {
                await previous;
            }
            try {
                if (limited) {
                    await waitForCooldown();
                    nextStart = Date.now() + editCooldown * 1000;
                }
                await save(page, summary);
            } catch (error) {
                report(error);
            } finally {
                pending.delete(page.title);
                update(pending.size);
            }
        };
        if (limited) {
            tail = submit(tail);
        } else {
            void submit();
        }
    };
    return { pending, enqueue };
};

export type SaveQueue = ReturnType<typeof createQueue>;
