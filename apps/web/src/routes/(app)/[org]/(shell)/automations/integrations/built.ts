/** What the integrations page shows and checks, without state: the form's draft, names, the Tests column. */
import type { BuiltIntegration } from "@yard/shared/contract";

/** What the Build integration form holds. */
export interface BuildDraft {
	project: string;
	name: string;
	title: string;
	prompt: string;
}

export const NAME = /^[a-z][a-z0-9-]{0,62}$/;

/** `Shop orders` → `shop-orders`. */
export function slugOf(title: string): string {
	return title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^[^a-z]+|-+$/g, "")
		.slice(0, 63);
}

/** What the Tests column says: `8 of 8`, `1 of 6`, `2 flaky`, `writing`. */
export function testsLabel(i: BuiltIntegration): { text: string; tone: "ok" | "bad" | "warn" | "muted" } {
	const t = i.tests;
	if (i.buildState === "building" || t.state === "writing") return { text: "writing", tone: "muted" };
	if (t.state === "untested") return { text: "no tests", tone: "muted" };
	if (t.state === "flaky") return { text: `${t.flaky} flaky`, tone: "warn" };
	return { text: `${t.passed} of ${t.total}`, tone: t.state === "passing" ? "ok" : "bad" };
}

/** The row's capability line: what it signs in with and the secrets it reads ("signs in to app.example.com · STRIPE_KEY"). */
export function capabilityOf(i: Pick<BuiltIntegration, "secrets" | "loginId">, loginName: (id: string) => string | null): string {
	const parts: string[] = [];
	if (i.loginId) parts.push(`signs in to ${loginName(i.loginId) ?? "a stored login"}`);
	if (i.secrets.length) parts.push(i.secrets.length > 2 ? `${i.secrets.slice(0, 2).join(", ")} +${i.secrets.length - 2}` : i.secrets.join(", "));
	return parts.length ? parts.join(" · ") : "no login or secrets";
}

/** Who made it and when: "Mia · Nov 12". */
export function madeByText(i: Pick<BuiltIntegration, "createdBy" | "createdAt">, name: (id: string) => string | null): string {
	const who = (i.createdBy && name(i.createdBy)) || "An agent";
	return `${who} · ${new Date(i.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

/** The test bar's counts: passed, failed and flaky (as skipped). */
export function testCounts(i: Pick<BuiltIntegration, "tests">): { passed: number; failed: number; skipped: number } {
	const { total, passed, flaky } = i.tests;
	return { passed, failed: Math.max(0, total - passed - flaky), skipped: flaky };
}
