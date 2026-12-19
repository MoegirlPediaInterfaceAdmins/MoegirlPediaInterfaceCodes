export interface LazyLoadController {
    schedule: (iframe: HTMLIFrameElement, onLoad: () => void) => void;
}

const supportsIntersectionObserver = (): boolean => {
    const observerCtor: unknown = Reflect.get(globalThis, "IntersectionObserver");
    const entryCtor: unknown = Reflect.get(globalThis, "IntersectionObserverEntry");
    if (typeof observerCtor !== "function" || typeof entryCtor !== "function") {
        return false;
    }
    const entryPrototype: unknown = Reflect.get(entryCtor, "prototype");
    return typeof entryPrototype === "object"
        && entryPrototype !== null
        && Reflect.has(entryPrototype, "isIntersecting");
};

export const createLazyLoadController = (): LazyLoadController => {
    let observer: IntersectionObserver | null = null;
    const loadHandlers = new WeakMap<HTMLIFrameElement, () => void>();

    const getObserver = (): IntersectionObserver => {
        observer ??= new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) {
                    continue;
                }
                const iframe = entry.target as HTMLIFrameElement;
                const onLoad = loadHandlers.get(iframe);
                observer?.unobserve(iframe);
                loadHandlers.delete(iframe);
                onLoad?.();
            }
        });
        return observer;
    };

    return {
        schedule: (iframe, onLoad) => {
            if (!supportsIntersectionObserver()) {
                onLoad();
                return;
            }
            loadHandlers.set(iframe, onLoad);
            getObserver().observe(iframe);
        },
    };
};
