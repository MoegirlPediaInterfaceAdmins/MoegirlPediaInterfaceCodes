import type { ComponentPublicInstance } from "vue";
import { clearViews, type PopupSlot } from "./content.ts";
import PopupLayout from "./PopupLayout.vue";
import PopupFrame from "./PopupFrame.vue";
import { Vue } from "./runtime.ts";

export const mountPopupFrame = (root: HTMLElement, onTogglePin: () => void, onClose: () => void) => {
    const app = Vue.createApp(PopupFrame, { onTogglePin, onClose });
    const frame = app.mount(root) as ComponentPublicInstance & { pinned: boolean };
    const heading = frame.$refs.heading as HTMLDivElement;
    const body = frame.$refs.body as HTMLDivElement;
    const clear = (): void => {
        clearViews(root);
        Vue.render(null, heading);
        Vue.render(null, body);
        body.replaceChildren();
    };
    return {
        body,
        setPinned: (value: boolean) => {
            frame.pinned = value;
        },
        setContent: (content: PopupSlot[] | string, structure?: string) => {
            clear();
            body.scrollTop = 0;
            heading.scrollTop = 0;
            if (typeof content === "string") {
                body.innerHTML = content;
                return;
            }
            const menus = structure === "menus" || structure === "shortmenus";
            const title = menus ? "popupTopLinks" : structure === "lite" ? "popupTitle" : "";
            const slots = content.filter((slot) => title && slot.id.startsWith(title));
            const rest = content.filter((slot) => !slots.includes(slot));
            if (menus) {
                rest.sort((a, b) => Number(a.id.startsWith("popupData")) - Number(b.id.startsWith("popupData")));
            }
            Vue.render(Vue.h(PopupLayout, { slots }), heading);
            Vue.render(Vue.h(PopupLayout, { slots: rest }), body);
        },
        unmount: () => {
            clear();
            app.unmount();
        },
    };
};
