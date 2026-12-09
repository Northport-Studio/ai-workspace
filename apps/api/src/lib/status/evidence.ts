import { createHash } from "node:crypto";
import type { EvidenceItem } from "../../db/schema/status.ts";
import { redactEvidence, redactText } from "@yard/shared/redact";

/**
 * Evidence for an AI draft (ported from Internalize's evidence.ts `normalizeEvidence`): de-duplicated by source,
 * secrets masked, in time order, capped, and numbered `ev1`, `ev2`, … so a model can cite them. The content hash
 * makes two collections of the same facts recognisable.
 */

export type EvidenceInput = Omit<EvidenceItem, "id">;

export const EVIDENCE_CAP = 120;
/** Each item's detail is cut to this many characters of JSON, so one noisy run cannot crowd out the rest. */
const DETAIL_CAP = 2_000;

function capDetail(detail: unknown): unknown {
	const json = JSON.stringify(detail ?? null);
	if (json.length <= DETAIL_CAP) return detail ?? null;
	return { truncated: json.slice(0, DETAIL_CAP) };
}

/**
 * Incident updates and failures are what a postmortem is about: when there is more than the cap, those are kept and
 * the oldest passing runs go first.
 */
const PRIORITY = (item: EvidenceInput) => (item.sourceType === "incident_update" || item.sourceType === "incident" ? 0 : /fail|stuck|late|error|timeout|alert/.test(`${item.sourceType} ${item.title}`.toLowerCase()) ? 1 : 2);

export function normalizeEvidence(events: EvidenceInput[], options: { cap?: number; secrets?: string[] } = {}): { items: EvidenceItem[]; contentHash: string } {
	const cap = options.cap ?? EVIDENCE_CAP;
	const secrets = options.secrets ?? [];
	const unique = new Map<string, EvidenceInput>();
	for (const e of events) {
		const key = `${e.sourceType}:${e.sourceId}`;
		if (!unique.has(key)) unique.set(key, { ...e, title: redactText(e.title, secrets).slice(0, 300), detail: capDetail(redactEvidence(e.detail, secrets)) });
	}
	const byTime = (a: EvidenceInput, b: EvidenceInput) => a.occurredAt.localeCompare(b.occurredAt) || a.sourceType.localeCompare(b.sourceType) || a.sourceId.localeCompare(b.sourceId);
	let kept = [...unique.values()];
	if (kept.length > cap) kept = [...kept].sort((a, b) => PRIORITY(a) - PRIORITY(b) || byTime(b, a)).slice(0, cap);
	const items = kept.sort(byTime).map((e, i) => ({ id: `ev${i + 1}`, ...e }));
	return { items, contentHash: evidenceHash(items) };
}

/** What makes two collections of the same facts recognisable. */
export const evidenceHash = (items: EvidenceItem[]): string => createHash("sha256").update(JSON.stringify(items)).digest("hex");
