import { initMarkAsResolved } from "#shared/MarkAsResolved/index.js";

initMarkAsResolved({
    groups: ["goodeditor", "honoredmaintainer"],
    statuses: ["r", "p", "w", "n"],
    archiveDays: { n: 10 },
    maxDays: 10,
    watchlist: "nochange",
});
