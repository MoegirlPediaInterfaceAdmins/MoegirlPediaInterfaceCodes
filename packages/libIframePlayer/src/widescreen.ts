export interface ElementDimensions {
    width: number;
    height: number;
}

export interface DimensionsStore {
    remember: (key: HTMLElement, dimensions: ElementDimensions) => void;
    recall: (key: HTMLElement) => ElementDimensions | undefined;
}

export const createDimensionsStore = (): DimensionsStore => {
    const saved = new WeakMap<HTMLElement, ElementDimensions>();
    return {
        remember: (key, dimensions) => {
            saved.set(key, dimensions);
        },
        recall: (key) => saved.get(key),
    };
};

export const readDimensions = ($element: JQuery): ElementDimensions => ({
    width: $element.width() ?? 0,
    height: $element.height() ?? 0,
});

export const applyDimensions = ($element: JQuery, dimensions: ElementDimensions): void => {
    $element.width(dimensions.width).height(dimensions.height);
};

export const setTrueHeight = (
    $element: JQuery,
    aspectRatio: number,
    original: ElementDimensions,
): void => {
    // 扣除按比例缩放的画面高度后，剩余部分为标题栏与播放器控制栏等固定非画面高度。
    const barHeight = original.height - original.width / aspectRatio;
    $element.height(($element.width() ?? 0) / aspectRatio + barHeight);
};

export const setMaxHeight = ($root: JQuery, $container: JQuery): void => {
    const rootHeight = $root.outerHeight(true) ?? 0;
    let childrenHeight = 0;
    $root.children().each((_, child) => {
        childrenHeight += $(child).outerHeight(true) ?? 0;
    });
    // 减去 1px 边框误差的裕量，沿用 BilibiliVideo 原有计算方式。
    const offset = Number.parseInt(String(childrenHeight - rootHeight + 2 - Number.EPSILON), 10);
    $container.css("max-height", `calc(100% - ${String(offset)}px)`);
};

export interface WidescreenRegistry {
    register: (update: () => void) => void;
    unregister: (update: () => void) => void;
};

export const createWidescreenRegistry = (): WidescreenRegistry => {
    const instances = new Set<() => void>();
    let resizeBound = false;

    const ensureResizeListener = (): void => {
        if (resizeBound) {
            return;
        }
        resizeBound = true;
        $(window).on("resize", () => {
            for (const update of instances) {
                update();
            }
        });
    };

    return {
        register: (update) => {
            instances.add(update);
            ensureResizeListener();
        },
        unregister: (update) => {
            instances.delete(update);
        },
    };
};
