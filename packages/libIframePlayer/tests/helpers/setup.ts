import jquery from "jquery";
import { beforeEach, vi } from "vitest";

jquery.fx.off = true;

beforeEach(() => {
    vi.stubGlobal("$", jquery);
    vi.stubGlobal("jQuery", jquery);
    vi.stubGlobal("wgULS", (hans: string) => hans);
});
