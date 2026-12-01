import type { CatALotPrefsInput } from "./types.ts";

declare global {
    interface Window {
        CatALotPrefs?: CatALotPrefsInput;
    }
}

export {};
