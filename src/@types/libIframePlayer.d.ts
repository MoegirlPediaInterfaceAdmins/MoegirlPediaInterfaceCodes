interface IframePlayerLengthResult<T extends string | undefined = string | undefined> {
    valid: boolean;
    value: T;
}

interface IframePlayerWidescreenOptions {
    button: string | HTMLElement | JQuery;
    titleBar?: string | HTMLElement | JQuery;
    aspectRatio?: number;
    minWidth?: number;
    maxWidthRoot?: string | HTMLElement | JQuery;
    enterText?: string;
    exitText?: string;
}

interface IframePlayerMountOptions {
    mount?: string | HTMLElement | JQuery;
    src?: string;
    width?: string;
    height?: string;
    maxWidth?: string;
    maxHeight?: string;
    aspectRatio?: number;
    autoExpand?: boolean;
    toggle?: string | HTMLElement | JQuery;
    widescreen?: IframePlayerWidescreenOptions;
    allowFullscreen?: boolean;
    iframeAttrs?: Record<string, string | number | boolean | null | undefined>;
    iframeClass?: string;
    overlayClass?: string;
    loadingText?: string;
    sizeContainer?: boolean;
    overlaySize?: boolean;
    prepend?: boolean;
    transformSrc?: (src: string, iframe: HTMLIFrameElement) => string;
}

interface IframePlayerPreload {
    add(handler: (player: IframePlayerInstance) => unknown): IframePlayerPreload;
    remove(handler: (player: IframePlayerInstance) => unknown): IframePlayerPreload;
}

interface IframePlayerInstance {
    readonly iframe: HTMLIFrameElement;
    readonly overlay: HTMLDivElement;
    readonly container: HTMLElement;
    readonly preload: IframePlayerPreload;
    src: string;
    expand(options?: { auto?: boolean }): void;
    collapse(): void;
    toggle(): void;
    enterWidescreen(): void;
    exitWidescreen(): void;
}

declare const iframePlayer: {
    validateLength<T extends string | undefined = string | undefined>(
        length: unknown,
        defaultValue: T,
    ): IframePlayerLengthResult<T>;
    mount(root: string | HTMLElement | JQuery, options?: IframePlayerMountOptions): IframePlayerInstance;
};
