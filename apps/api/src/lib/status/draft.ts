import type { CitedClaim, IncidentDraftContent, IncidentDraftKind, IncidentStatus } from "@yard/shared/contract";
import type { EvidenceItem } from "../../db/schema/status.ts";

/**
 * The model's side of an AI draft (ported from Internalize's generator.ts): the prompt, and `validateDraft`, which
 * keeps only claims that cite evidence that exists and keeps observations apart from hypotheses. What it returns is
 * stored on the draft; nothing reaches the postmortem until a person applies chosen fields.
 */

export const MAX_CLAIMS = 20;
const TEXT_FIELDS = ["summary", "impact", "rootCause", "contributingFactors", "resolution", "lessons", "update"] as const;
const STATUSES: readonly IncidentStatus[] = ["investigating", "identified", "monitoring", "resolved"];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** A text field the model may give as a string or as `{ text }`. */
function textOf(v: unknown): string | undefined {
	if (typeof v === "string") return v.trim() || undefined;
	if (isObj(v) && typeof v.text === "string") return v.text.trim() || undefined;
	return undefined;
}

export function validateDraft(raw: unknown, evidence: Pick<EvidenceItem, "id">[]): { draft: IncidentDraftContent; dropped: number } {
	const input = isObj(raw) ? raw : {};
	const ids = new Set(evidence.map((e) => e.id));
	let dropped = 0;
	const claims = (v: unknown): CitedClaim[] => {
		if (!Array.isArray(v)) return [];
		const kept: CitedClaim[] = [];
		for (const item of v) {
			const text = isObj(item) && typeof item.text === "string" ? item.text.trim() : "";
			const cited = isObj(item) ? (Array.isArray(item.citations) ? item.citations : Array.isArray(item.evidence) ? item.evidence : []) : [];
			// Every citation must name real evidence: one made-up id and the claim goes.
			const valid = text.length > 0 && cited.length > 0 && cited.every((id) => typeof id === "string" && ids.has(id));
			if (!valid || kept.length >= MAX_CLAIMS) {
				dropped++;
				continue;
			}
			kept.push({ text: text.slice(0, 2_000), citations: [...new Set(cited as string[])] });
		}
		return kept;
	};
	const draft: IncidentDraftContent = { observations: claims(input.observations), hypotheses: claims(input.hypotheses) };
	for (const key of TEXT_FIELDS) {
		const text = textOf(input[key]);
		if (text) draft[key] = text.slice(0, 10_000);
	}
	const next = typeof input.status === "string" ? input.status : input.nextStatus;
	if (typeof next === "string" && (STATUSES as readonly string[]).includes(next.trim().toLowerCase())) draft.nextStatus = next.trim().toLowerCase() as IncidentStatus;
	if (Array.isArray(input.actionItems)) {
		draft.actionItems = input.actionItems
			.map((x) => (typeof x === "string" ? x : isObj(x) && typeof x.title === "string" ? x.title : ""))
			.filter((title) => title.trim())
			.slice(0, MAX_CLAIMS)
			.map((title) => ({ title: title.trim().slice(0, 500), owner: null, dueDate: null, done: false }));
	}
	return { draft, dropped };
}

/** The prompt: the mode marker first (the scripted test agent keys on it), the rules, then the evidence as JSON. */
export function draftPrompt(kind: IncidentDraftKind, incident: { title: string; status: string; impact: string; startedAt: string; resolvedAt: string | null }, evidence: EvidenceItem[]): string {
	const fields =
		kind === "brief"
			? `"summary": a short status brief for the team (what is affected, since when, what is known)`
			: kind === "update"
				? `"update": the next public update for the status page, two or three plain sentences for customers (what is affected now, what is being done; no internal names or guesses), and "status": the incident status it moves to (investigating, identified, monitoring or resolved), judged from the health evidence`
				: `"summary", "impact", "rootCause", "contributingFactors", "resolution", "lessons" (strings) and "actionItems" (an array of short strings)`;
	const what = kind === "brief" ? "brief" : kind === "update" ? "public status update" : "postmortem draft";
	return [
		"<!-- yard:mode=incident-draft -->",
		`Write a ${what} for an incident, from the evidence below and nothing else.`,
		"Answer with one JSON object and no other text:",
		`{ "observations": [{ "text": "…", "citations": ["ev1"] }], "hypotheses": [{ "text": "…", "citations": ["ev2"] }], ${fields} }`,
		"Rules:",
		"- An observation is something the evidence shows. A hypothesis is a likely explanation the evidence suggests but does not prove.",
		"- Every observation and hypothesis cites the ids of the evidence items that support it. A claim without a valid citation is discarded.",
		"- Do not invent facts, numbers, people or times that are not in the evidence. Say what is unknown.",
		"- Plain sentences, no Markdown headings.",
		"",
		`Incident: ${JSON.stringify(incident)}`,
		"",
		"Evidence (one item per entry: its id, when, what kind, a title, then its detail):",
		...evidence.map(evidenceLine),
	].join("\n");
}

/** Text people wrote (incident updates) is shown as written; everything else as compact JSON. */
function evidenceLine(e: EvidenceItem): string {
	const detail = isObj(e.detail) && typeof e.detail.body === "string" && Object.keys(e.detail).length === 1 ? e.detail.body : JSON.stringify(e.detail ?? null);
	return `- ${e.id} at ${e.occurredAt} (${e.sourceType}): ${e.title}\n  ${detail.replace(/\r?\n/g, "\n  ")}`;
}
