/**
 * Text that does not read on its background, as axe-core's `color-contrast` rule finds it (WCAG AA: 4.5:1, 3:1 for
 * large text), one line per element: ratio, colours and where. For tests that hold a page to it (`e2e/themes.test.ts`);
 * `bun run capture --audit` runs every axe rule on the catalog instead.
 */
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

interface ContrastData {
	contrastRatio?: number;
	fgColor?: string;
	bgColor?: string;
}

export async function contrastFailures(page: Page): Promise<string[]> {
	const result = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
	return result.violations.flatMap((violation) =>
		violation.nodes.map((node) => {
			const data = (node.any[0]?.data ?? {}) as ContrastData;
			return `${data.contrastRatio}:1 ${data.fgColor} on ${data.bgColor} at ${node.target.join(" ")}`;
		}),
	);
}
