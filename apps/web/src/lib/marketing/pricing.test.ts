// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { cellText, COMPARE, compareCsv, FAQ, PLANS, planCta } from "./pricing.ts";

/** A small CSV reader: quoted fields with "" for a quote, as compareCsv writes them. */
function parseCsv(text: string): string[][] {
	return text
		.trimEnd()
		.split("\n")
		.map((line) => {
			const out: string[] = [];
			let field = "";
			let quoted = false;
			for (let i = 0; i < line.length; i++) {
				const c = line[i];
				if (quoted) {
					if (c === '"' && line[i + 1] === '"') (field += '"'), i++;
					else if (c === '"') quoted = false;
					else field += c;
				} else if (c === '"') quoted = true;
				else if (c === ",") out.push(field), (field = "");
				else field += c;
			}
			out.push(field);
			return out;
		});
}

describe("pricing", () => {
	test("the CSV has the table's header, every row in order, and the same cells", () => {
		const rows = parseCsv(compareCsv());
		expect(rows[0]).toEqual(["Group", "Feature", ...PLANS.map((p) => p.name)]);
		const table = COMPARE.flatMap((group) => group.rows.map((row) => [group.name, row.feature, ...row.cells.map(cellText)]));
		expect(rows.slice(1)).toEqual(table);
		// "1,500" survives the comma.
		expect(rows.some((row) => row.includes("1,500"))).toBe(true);
	});

	test("every compare row has a cell per plan", () => {
		for (const group of COMPARE) for (const row of group.rows) expect(row.cells).toHaveLength(PLANS.length);
	});

	test("without billing the self-serve buttons say the beta is free and go to sign-up; Agency goes to contact", () => {
		for (const plan of PLANS) {
			const cta = planCta(plan, false);
			if (plan.id === "agency") expect(cta.href.startsWith("mailto:")).toBe(true);
			else expect(cta).toEqual({ label: "Free during beta", href: "/signup" });
		}
		expect(planCta(PLANS[1]!, true).label).toBe("Start 14-day trial");
	});

	test("the FAQ has its eight questions", () => {
		expect(FAQ).toHaveLength(8);
	});
});
