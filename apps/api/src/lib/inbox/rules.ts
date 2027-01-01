/**
 * Inbox rules (plan W, W30): when a message matches (sender domain, sender, to, source, project, subject, has an
 * attachment), then file it into a project, give it an owner, a folder, a label, a reply-due time, mark it read, skip
 * the inbox, or forward an email. Rules run in order; for each action the first rule that sets it wins.
 */
import type { InboxRuleActions, InboxRuleMatch } from "../../db/schema/inbox.ts";

export interface RuleSample {
	from: string;
	to?: string[];
	subject: string;
	source: string;
	hasAttachment: boolean;
	projectId?: string | null;
}

export interface RuleLike {
	id: string | null;
	name: string;
	position: number;
	match: InboxRuleMatch;
	actions: InboxRuleActions;
	enabled: boolean;
}

const lower = (s: string | undefined | null) => (s ?? "").trim().toLowerCase();
const domainOf = (addr: string) => lower(addr.split("@")[1]);

export function ruleMatches(match: InboxRuleMatch, s: RuleSample): boolean {
	const keys = Object.entries(match).filter(([, v]) => v !== undefined && v !== "");
	if (!keys.length) return false;
	if (match.senderDomain) {
		const want = lower(match.senderDomain).replace(/^@/, "");
		const got = domainOf(s.from);
		if (got !== want && !got.endsWith(`.${want}`)) return false;
	}
	if (match.sender && lower(match.sender) !== lower(s.from)) return false;
	if (match.to && !(s.to ?? []).some((t) => lower(t) === lower(match.to) || lower(t).split("@")[0]!.split("+")[0] === lower(match.to).split("@")[0])) return false;
	if (match.source && match.source !== s.source) return false;
	if (match.projectId && match.projectId !== s.projectId) return false;
	if (match.subjectContains && !lower(s.subject).includes(lower(match.subjectContains))) return false;
	if (match.hasAttachment !== undefined && match.hasAttachment !== s.hasAttachment) return false;
	return true;
}

export function applyRules(rules: RuleLike[], sample: RuleSample): { matched: RuleLike[]; actions: InboxRuleActions } {
	const matched = [...rules].filter((r) => r.enabled).sort((a, b) => a.position - b.position).filter((r) => ruleMatches(r.match, sample));
	const actions: InboxRuleActions = {};
	for (const r of matched) for (const [k, v] of Object.entries(r.actions)) if (v !== undefined && (actions as Record<string, unknown>)[k] === undefined) (actions as Record<string, unknown>)[k] = v;
	return { matched, actions };
}
