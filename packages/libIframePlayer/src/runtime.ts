import { createLazyLoadController } from "./observer.ts";
import { createIframePlayer } from "./player.ts";
import type { IframePlayerApi } from "./types.ts";
import { validateLength } from "./validateLength.ts";
import { createWidescreenRegistry } from "./widescreen.ts";

export const createRuntime = (): IframePlayerApi => {
    const lazyLoader = createLazyLoadController();
    const widescreenRegistry = createWidescreenRegistry();
    return createIframePlayer({ lazyLoader, widescreenRegistry });
};

export { createIframePlayer, validateLength };
