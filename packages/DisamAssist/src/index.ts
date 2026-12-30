import Panel from "./Panel.vue";
import { Vue } from "./runtime.ts";
import "./index.css";

const bootstrap = async () => {
    await $.ready;
    const content = document.querySelector("#mw-content-text");
    if (content && mw.config.get("wgAction") === "view" && mw.config.get("wgCategories").includes("消歧义页")) {
        const host = document.createElement("div");
        content.before(host);
        Vue.createMwApp(Panel).mount(host);
    }
};

void bootstrap();
