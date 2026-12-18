import type { IframePlayerApi } from "./types.ts";

declare global {
    var iframePlayer: IframePlayerApi;

    interface Window {
        iframePlayer: IframePlayerApi;
    }
}

declare module "*.css";
