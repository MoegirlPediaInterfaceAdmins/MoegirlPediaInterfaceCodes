import type { DimensionsStore } from "./widescreen.ts";
import { createLazyLoadController } from "./observer.ts";
import { createIframePlayer } from "./player.ts";
import type { IframePlayerApi } from "./types.ts";
import { validateLength } from "./validateLength.ts";
import { createDimensionsStore, createWidescreenRegistry } from "./widescreen.ts";

export const createRuntime = (): IframePlayerApi => {
    const lazyLoader = createLazyLoadController();
    const widescreenRegistry = createWidescreenRegistry();
    const dimensionsStore: DimensionsStore = createDimensionsStore();
    return createIframePlayer({ lazyLoader, widescreenRegistry, dimensionsStore });
};

export { createIframePlayer, validateLength };
