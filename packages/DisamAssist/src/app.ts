import { createApi } from "./api.ts";
import { markOptions, resolveRedirect } from "./markers.ts";
import { defaultPreferences } from "./preferences.ts";
import { createQueue, editCooldown } from "./queue.ts";
import { Codex, Vue } from "./runtime.ts";
import { Session } from "./session.ts";
import { secondsToHHMMSS } from "./time.ts";
import { isSamePage, removeDisam } from "./wikitext.ts";

const notifyCompletion = () => {
    const oldTitle = document.title;
    document.title = `✔${oldTitle}`;
    document.body.addEventListener("mousemove", () => {
        document.title = oldTitle;
    }, { once: true });
};

export const component = Vue.defineComponent({
    name: "DisamAssistPanel",
    components: {
        CdxButton: Codex.CdxButton,
        CdxCard: Codex.CdxCard,
        CdxDialog: Codex.CdxDialog,
        CdxField: Codex.CdxField,
        CdxMessage: Codex.CdxMessage,
        CdxProgressBar: Codex.CdxProgressBar,
        CdxTextInput: Codex.CdxTextInput,
    },
    setup: () => {
        const cfg = { ...defaultPreferences, ...window.DisamAssistPreferences };
        const api = createApi(new mw.Api(), cfg);
        const session = Vue.shallowRef<Session | null>(null);
        const markers = Vue.ref<ReturnType<typeof markOptions>>([]);
        const errors = Vue.ref<string[]>([]);
        const report = (error: unknown) => {
            errors.value.push(error instanceof Error ? error.message : String(error));
        };
        const count = Vue.ref(0);
        const limited = Vue.ref(true);
        const queue = createQueue(api.savePage, (value) => {
            count.value = value;
            if (!value && !session.value) {
                notifyCompletion();
            }
        }, report);
        const estimate = Vue.computed(() => secondsToHHMMSS(count.value * editCooldown));
        const dialog = Vue.ref(false);
        const input = Vue.ref("");
        const primaryAction = Vue.computed(() => ({
            label: wgULS("确定", "確定"),
            actionType: "progressive" as const,
            disabled: !input.value.trim(),
        }));
        const submit = (event?: KeyboardEvent) => {
            if (event?.isComposing) {
                return;
            }
            event?.preventDefault();
            const title = input.value.trim();
            if (title) {
                dialog.value = false;
                session.value?.choose(title);
            }
        };

        // 标出当前目标以及最终指向同一页面的重定向。
        const labelMarkers = async (target: string, signal: AbortSignal) => {
            const titles = new Set(markers.value.map((item) => item.title));
            titles.add(target);
            try {
                const redirects = await api.fetchRedirects([...titles], signal);
                if (signal.aborted) {
                    return;
                }
                const destination = resolveRedirect(target, redirects);
                for (const item of markers.value) {
                    if (isSamePage(item.title, target)) {
                        item.label = wgULS("当前目标", "當前目標");
                    } else if (isSamePage(resolveRedirect(item.title, redirects), destination)) {
                        item.label = wgULS("当前目标的重定向", "當前目標的重新導向");
                    }
                }
            } catch (error) {
                if (!signal.aborted) {
                    report(error);
                }
            }
        };

        const start = async (target: string) => {
            if (session.value) {
                return;
            }
            // history 内部不做代理。每次选择、复原都会替换 current，触发面板重读计数和复原按钮状态。
            const active = Vue.shallowReactive(new Session(target, cfg, api, queue, report));
            active.loading = true;
            session.value = active;
            markers.value = markOptions();
            void labelMarkers(target, active.controller.signal);
            try {
                const rights = await mw.user.getRights();
                active.limited = !rights.includes("bot");
            } catch (error) {
                if (!active.controller.signal.aborted) {
                    report(wgULS("无法获取用户权限：", "無法取得使用者權限：") + String(error));
                }
            }
            if (!active.controller.signal.aborted) {
                limited.value = active.limited;
                await active.nextPage();
            }
        };

        const finish = (refresh: boolean) => {
            const active = session.value;
            if (!active) {
                return;
            }
            active.close();
            session.value = null;
            dialog.value = false;
            for (const marker of markers.value) {
                marker.host.remove();
            }
            markers.value = [];
            if (refresh) {
                void start(active.target);
            }
        };

        const addLink = (id: string, label: string, target: string) => {
            const link = mw.util.addPortletLink("p-cactions", "#", label, `ca-disamassist-${id}`);
            link?.addEventListener("click", (event) => {
                event.preventDefault();
                void start(target);
            });
        };
        const page = mw.config.get("wgPageName").replaceAll("_", " ");
        if (page.endsWith("(消歧义页)")) {
            addLink("main", wgULS("清理链接至主题的链接", "清理連結至主題的連結"), removeDisam(page));
            addLink("same", wgULS("清理链接至消歧义页的链接", "清理連結至消歧義頁的連結"), page);
        } else {
            addLink("page", wgULS("消歧义", "消歧義"), page);
        }

        // 关闭页面前，如果存在待处理的更改则显示确认提示。
        $(window).on("beforeunload", () => {
            if (session.value?.hasChanges) {
                return wgULS("存在尚未保存的编辑。请按“保存并关闭”。", "存在尚未儲存的編輯。請按「儲存並關閉」。");
            }
            return count.value ? wgULS("正在提交编辑，请勿关闭页面。", "正在提交編輯，請勿關閉頁面。") : undefined;
        });

        const context = Vue.computed(() => session.value?.context ?? []);
        const url = Vue.computed(() => session.value?.current ? mw.util.getUrl(session.value.current.page.title, { redirect: "no" }) : "");
        return { cfg, context, session, count, limited, estimate, errors, dialog, input, primaryAction, submit, finish, markers, url, uls: wgULS };
    },
});
