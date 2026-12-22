declare module libCachedCode {
    export interface CacheOptions {
        /** 以最后一次成功下载为起点；到期后 7 天内先用缓存并后台复检，之后先复检、失败时回退。 */
        revalidateAfterMs?: number;
    }

    export function getCachedCode(url: string, timeoutMs?: number, options?: CacheOptions): Promise<string>;

    export function getCachedCodeUrl(url: string, timeoutMs?: number, options?: CacheOptions): Promise<string>;

    export function injectCachedCode(url: string, _type: string, timeoutMs?: number, options?: CacheOptions): Promise<void>;

    /**
     * 在执行前校验 CDN 下载和缓存内容。
     * 用于 UTF-8 脚本（保留 BOM）；integrity 为单个固定的 SHA-256 摘要（sha256- 加 Base64）。
     * 同一 URL 和摘要的并发调用共享首次下载及其超时、复检选项。
     */
    export function injectVerifiedScript(url: string, integrity: `sha256-${string}`, timeoutMs?: number, options?: CacheOptions): Promise<void>;

    export function batchInjectCachedCode(urls: string[], type: string): Promise<void[]>;

    export function jsDelivrURLs(primary: string): string[];

    export function loadFirst(urls: string[]): Promise<void>;

    export function loadFirst<T>(urls: string[], load: (url: string) => PromiseLike<T>): Promise<T>;

    export function loadScript(url: string, type?: string): Promise<void>;
}
