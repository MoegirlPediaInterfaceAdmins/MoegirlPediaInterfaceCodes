export interface ProfileItem {
    kind: "warning" | "group" | "gender" | "detail";
    text: string;
    global?: boolean;
}
