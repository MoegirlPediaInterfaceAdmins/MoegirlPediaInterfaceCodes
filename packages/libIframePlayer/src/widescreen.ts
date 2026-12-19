export interface ElementDimensions {
    width: number;
    height: number;
}

export type RestoreInlineStyles = () => void;

export const saveInlineStyles = (
    element: HTMLElement,
    properties: readonly string[],
): RestoreInlineStyles => {
    const previous = properties.map((name) => [
        name,
        element.style.getPropertyValue(name),
        element.style.getPropertyPriority(name),
    ] as const);
    return () => {
        for (const [name, value, priority] of previous) {
            if (value !== "") {
                element.style.setProperty(name, value, priority);
            } else {
                element.style.removeProperty(name);
            }
        }
    };
};

export const readDimensions = ($element: JQuery): ElementDimensions => ({
    width: $element.width() ?? 0,
    height: $element.height() ?? 0,
});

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
    register: (root: HTMLElement, update: () => void) => void;
    unregister: (update: () => void) => void;
}

export const createWidescreenRegistry = (): WidescreenRegistry => {
    const entries = new Map<() => void, HTMLElement>();
    let resizeBound = false;

    const ensureResizeListener = (): void => {
        if (resizeBound) {
            return;
        }
        resizeBound = true;
        $(window).on("resize", () => {
            for (const [update, root] of entries) {
                // 节点脱离文档后自动清理，避免动态替换微件时持有已移除的 DOM 子树。
                if (!root.isConnected) {
                    entries.delete(update);
                    continue;
                }
                update();
            }
        });
    };

    return {
        register: (root, update) => {
            entries.set(update, root);
            ensureResizeListener();
        },
        unregister: (update) => {
            entries.delete(update);
        },
    };
};
