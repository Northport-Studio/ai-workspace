import { describe, expect, test } from "bun:test";
import { specCountLine, specCounts, specImages, specSummary } from "./spec.ts";

const SPEC = `# Add bulk select to the asset library

## Goal

People select a batch of assets, then delete them
or move them to a folder.

![asset-grid-sketch.png](../uploads/asset%20grid.png)

## Acceptance criteria

- [ ] Shift-click selects a range
- [x] Delete asks once
1. [ ] Works with the keyboard alone

\`\`\`
- [ ] not a criterion
![no](uploads/no.png)
\`\`\`

![logo](https://example.com/logo.png)
`;

describe("spec summaries", () => {
	test("counts checklist items and pictures, leaving out fenced code and web pictures", () => {
		expect(specCounts(SPEC)).toEqual({ criteria: 3, done: 1, images: 1 });
		expect(specImages(SPEC)).toEqual([{ path: "uploads/asset grid.png", title: "asset-grid-sketch.png" }]);
	});

	test("the title is the first heading and the paragraph the first text under it", () => {
		const summary = specSummary(SPEC);
		expect(summary.title).toBe("Add bulk select to the asset library");
		expect(summary.paragraph).toBe("People select a batch of assets, then delete them or move them to a folder.");
		expect(summary.image?.path).toBe("uploads/asset grid.png");
	});

	test("a spec whose title is not written yet is untitled, not called by its first section", () => {
		expect(specSummary("# \n\n## Goal\n\n## Acceptance criteria\n\n- [ ]\n")).toEqual({ title: "", paragraph: "", image: null });
		expect(specCounts("# \n\n- [ ]\n- [ ] \n")).toEqual({ criteria: 0, done: 0, images: 0 });
	});

	test("an empty spec has no title, paragraph, picture or counts", () => {
		expect(specSummary("# \n")).toEqual({ title: "", paragraph: "", image: null });
		expect(specCounts("")).toEqual({ criteria: 0, done: 0, images: 0 });
	});

	test("a path that leaves the workspace is not a picture of it", () => {
		expect(specImages("![x](../../etc/passwd)\n![y](/abs.png)")).toEqual([]);
	});

	test("references are read by their label", () => {
		expect(specSummary("# Spec\n\nUse [[block:blk_1]](Design rules) and `BulkBar`.").paragraph).toBe("Use Design rules and BulkBar.");
	});

	test("the count line names only what there is", () => {
		expect(specCountLine({ links: 3, criteria: 4, images: 1 })).toBe("3 linked blocks, 4 criteria, 1 image");
		expect(specCountLine({ links: 1, criteria: 1, images: 0 })).toBe("1 linked block, 1 criterion");
		expect(specCountLine({ links: 0, criteria: 0, images: 0 })).toBe("");
	});
});
