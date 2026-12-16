declare module libCachedCode {
    export function getCachedCode(url: string, timeoutMs?: number): Promise<string>;

    export function getCachedCodeUrl(url: string, timeoutMs?: number): Promise<string>;

    export function injectCachedCode(url: string, _type: string, timeoutMs?: number): Promise<void>;

    export function batchInjectCachedCode(urls: string[], type: string): Promise<void[]>;

    export function jsDelivrURLs(primary: string): string[];

    export function loadFirst(urls: string[]): Promise<void>;

    export function loadFirst<T>(urls: string[], load: (url: string) => PromiseLike<T>): Promise<T>;

    export function loadScript(url: string, type?: string): Promise<void>;
}
