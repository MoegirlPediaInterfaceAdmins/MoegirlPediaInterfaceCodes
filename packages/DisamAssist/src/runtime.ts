import type * as VueModule from "vue";
import type { Component } from "vue";

// Vue 和 Codex 由 ResourceLoader 提供。
export const Vue = mw.loader.require("vue") as unknown as typeof VueModule;
export const Codex = mw.loader.require("@wikimedia/codex") as unknown as Record<
    "CdxButton" | "CdxCard" | "CdxDialog" | "CdxField" | "CdxTextInput" | "CdxProgressBar" | "CdxMessage",
    Component
>;
