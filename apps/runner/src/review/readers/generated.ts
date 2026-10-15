/**
 * Generated files: a known header, a framework's file name or a `.gitattributes linguist-generated` mark is the
 * proof itself. Nobody reads them line by line; what they are generated from is.
 */
import type { ReviewMeaning, ReviewProof } from "@yard/shared/contract";
import { generatedBy } from "@yard/shared/review";

export function readGenerated(path: string, after: string | null, attributes: RegExp[]): { meaning: Extract<ReviewMeaning, { type: "generated" }>; proof: ReviewProof } | null {
	const marked = attributes.some((re) => re.test(path)) ? "marked linguist-generated in .gitattributes" : null;
	const detected = marked ?? generatedBy(path, after);
	if (!detected) return null;
	return {
		meaning: { type: "generated", detected, source: null },
		proof: { rule: "Generated", holds: true, detail: `Written by a tool: ${detected}. It opens again by itself when the file loses that mark.` },
	};
}
