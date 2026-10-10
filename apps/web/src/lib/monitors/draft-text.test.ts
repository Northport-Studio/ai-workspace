// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { draftSummary, kindCounts, lastRanLine, looksSecret, sourcesCount, sourcesPhrase } from "./draft-text.ts";

const src = (path: string, repoFullName = "northport/atlas") => ({ path, repo: repoFullName.split("/")[1]!, repoFullName });

describe("a cron monitor's last run", () => {
	// Wednesday 7 October 2026, 12:00 UTC.
	const now = Date.parse("2026-10-07T12:00:00Z");

	test("names the weekday within six days, with how long the job took", () => {
		expect(lastRanLine("2026-10-05T08:00:00Z", 120_000, now, "UTC")).toBe("Last ran Monday 08:00, 2 min");
	});

	test("today and yesterday are said as that; the time is the reader's", () => {
		expect(lastRanLine("2026-10-07T03:00:00Z", 4_200, now, "UTC")).toBe("Last ran today 03:00, 4.2 s");
		expect(lastRanLine("2026-10-06T23:30:00Z", null, now, "UTC")).toBe("Last ran yesterday 23:30");
		// 23:30 UTC on the 6th is 01:30 on the 7th in Berlin: today there.
		expect(lastRanLine("2026-10-06T23:30:00Z", null, now, "Europe/Berlin")).toBe("Last ran today 01:30");
	});

	test("an older run gives the date, and none says so", () => {
		expect(lastRanLine("2026-09-20T08:00:00Z", 60_000, now, "UTC")).toBe("Last ran 20 Sept 08:00, 1 min");
		expect(lastRanLine(null, null, now, "UTC")).toBe("Has not run yet");
		expect(lastRanLine("not a time", 5, now, "UTC")).toBe("Has not run yet");
	});
});

describe("where a draft came from", () => {
	test("one file, several in one repository, several across repositories", () => {
		expect(sourcesPhrase([])).toBe("");
		expect(sourcesPhrase([src("routes/health.ts")])).toBe("health.ts in atlas");
		expect(sourcesPhrase([src("apps/api/openapi.json"), src("routes/auth.ts")])).toBe("openapi.json and 1 more file in atlas");
		expect(sourcesPhrase([src("openapi.json"), src("routes/auth.ts"), src("deploy/production.env.example", "northport/atlas-infra")])).toBe("openapi.json and 2 more files in 2 repositories");
		expect(sourcesCount([src("a"), src("b"), src("c", "northport/atlas-infra")])).toBe("3 in 2 repositories");
		expect(sourcesCount([src("a")])).toBe("1 in 1 repository");
	});

	test("the summary says what it is, then its files or its project", () => {
		expect(draftSummary("1 step, every 1 min", [src("routes/health.ts")])).toBe("1 step, every 1 min. From health.ts in atlas.");
		expect(draftSummary("4 variables", [], "Monitors for atlas")).toBe("4 variables. Made in project Monitors for atlas.");
		expect(draftSummary("4 variables", [src("production.env.example")], "Monitors for atlas")).toBe("4 variables. Made in project Monitors for atlas, from production.env.example in atlas.");
		expect(draftSummary("Every day", [])).toBe("Every day. Not linked to a file yet.");
	});

	test("counts by kind leave out what there is none of", () => {
		expect(kindCounts([{ kind: "flow" }, { kind: "flow" }, { kind: "cron" }, { kind: "environment" }])).toBe("2 flows, 1 cron monitor, 1 environment");
		expect(kindCounts([{ kind: "environment" }, { kind: "environment" }])).toBe("2 environments");
	});

	test("a name that reads like a secret is proposed as one", () => {
		expect(looksSecret("CHECK_USER_PASSWORD")).toBe(true);
		expect(looksSecret("API_TOKEN")).toBe(true);
		expect(looksSecret("HOST")).toBe(false);
		expect(looksSecret("CHECK_USER_EMAIL")).toBe(false);
	});
});
