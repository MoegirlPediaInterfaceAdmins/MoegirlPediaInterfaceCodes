import type * as VueModule from "vue";
import type { Component } from "vue";

// 与站内其他小工具共享 ResourceLoader 提供的运行时。
export const Vue = mw.loader.require("vue") as unknown as typeof VueModule;
export const { CdxButton, CdxInfoChip = "span", CdxMessage } = mw.loader.require("@wikimedia/codex") as unknown as { CdxButton: Component; CdxInfoChip?: Component; CdxMessage: Component };
