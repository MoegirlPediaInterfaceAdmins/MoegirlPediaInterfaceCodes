export type TargetLike = string | HTMLElement | JQuery;

export type IframePlayerLengthResult =
    | { valid: true; value: string }
    | { valid: false; value: string | undefined };

export interface IframePlayerWidescreenOptions {
    button: TargetLike;
    titleBar?: TargetLike;
    aspectRatio?: number;
    minWidth?: number;
    maxWidthRoot?: TargetLike;
    enterText?: string;
    exitText?: string;
}

export interface IframePlayerMountOptions {
    mount?: TargetLike;
    src?: string;
    width?: string;
    height?: string;
    maxWidth?: string;
    maxHeight?: string;
    aspectRatio?: number;
    autoExpand?: boolean;
    toggle?: TargetLike;
    showText?: string;
    hideText?: string;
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

export interface IframePlayerPreload {
    add: (handler: (player: IframePlayerInstance) => unknown) => IframePlayerPreload;
    remove: (handler: (player: IframePlayerInstance) => unknown) => IframePlayerPreload;
}

export interface IframePlayerInstance {
    readonly iframe: HTMLIFrameElement;
    readonly overlay: HTMLDivElement;
    readonly container: HTMLElement;
    readonly preload: IframePlayerPreload;
    src: string;
    expand: (options?: { auto?: boolean }) => void;
    collapse: () => void;
    toggle: () => void;
    enterWidescreen: () => void;
    exitWidescreen: () => void;
}

export interface IframePlayerApi {
    validateLength: (length: unknown, defaultValue?: string) => IframePlayerLengthResult;
    mount: (root: TargetLike, options?: IframePlayerMountOptions) => IframePlayerInstance;
}
