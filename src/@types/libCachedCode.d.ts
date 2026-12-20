declare module libCachedCode {
    export interface CacheOptions {
        /** 以最后一次成功下载为起点，超过此时长即复检；下载失败时回退。 */
        revalidateAfterMs?: number;
    }

    export function getCachedCode(url: string, timeoutMs?: number, options?: CacheOptions): Promise<string>;

    export function getCachedCodeUrl(url: string, timeoutMs?: number, options?: CacheOptions): Promise<string>;

    export function injectCachedCode(url: string, _type: string, timeoutMs?: number, options?: CacheOptions): Promise<void>;

    export function batchInjectCachedCode(urls: string[], type: string): Promise<void[]>;

    export function jsDelivrURLs(primary: string): string[];

    export function loadFirst(urls: string[]): Promise<void>;

    export function loadFirst<T>(urls: string[], load: (url: string) => PromiseLike<T>): Promise<T>;

    export function loadScript(url: string, type?: string): Promise<void>;
}
