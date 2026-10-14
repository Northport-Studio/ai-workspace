import type { ReviewSetupItem } from "../contract/review.ts";

/** The setup items as a Markdown checklist, for "Copy as checklist". */
export function setupChecklist(items: ReviewSetupItem[], title = "Before you deploy"): string {
	const out = [`## ${title}`, ""];
	for (const item of items) {
		out.push(`- [ ] **${item.title}**: ${item.detail}`);
		if (item.paths.length) out.push(`  ${item.paths.slice(0, 6).map((p) => `\`${p}\``).join(", ")}${item.paths.length > 6 ? ", …" : ""}`);
		if (item.snippet) out.push("", "  ```", ...item.snippet.split("\n").map((l) => `  ${l}`), "  ```");
	}
	return `${out.join("\n")}\n`;
}
