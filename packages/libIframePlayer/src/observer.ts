export interface LazyLoadController {
    schedule: (iframe: HTMLIFrameElement, onLoad: () => void) => void;
}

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
            loadHandlers.set(iframe, onLoad);
            getObserver().observe(iframe);
        },
    };
};
