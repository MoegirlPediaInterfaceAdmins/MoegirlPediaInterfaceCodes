import { initMarkAsResolved } from "#shared/MarkAsResolved/index.js";

initMarkAsResolved({
    groups: ["sysop", "patroller"],
    statuses: ["r", "p", "a", "s", "w", "d", "n"],
    archiveDays: { n: 10, s: 10, c: 10 },
    maxDays: 30,
});
