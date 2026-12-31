/**
 * Filter tokens of list views (sub-plan W 2.1, 3.3 `ItemQuery`/`ViewQuery`): `status:needs_you,queued assignee:me
 * -kind:goal "bulk select"`. A token is `field:value[,value…]`, `-` before it negates it; anything else is free text.
 * Quotes keep spaces in a value or in text. Pure; the API turns the result into SQL (`lib/items/query.ts`) and the web
 * shows the chips from it.
 */
import { ITEM_STATUSES, type ItemStatus } from "./status.ts";
import { ITEM_PRIORITIES, type ItemPriority } from "./state.ts";

export const ITEM_FILTER_FIELDS = ["status", "kind", "priority", "assignee", "agent", "project", "parent", "milestone", "label", "due", "is"] as const;
export type ItemFilterField = (typeof ITEM_FILTER_FIELDS)[number];

export interface FilterToken {
	field: string;
	values: string[];
	negate: boolean;
}

export interface ParsedFilter {
	tokens: FilterToken[];
	/** Free text, joined with spaces. */
	text: string;
}

/** Splits on spaces outside quotes; quotes are removed. */
function words(input: string): string[] {
	const out: string[] = [];
	let cur = "";
	let quoted = false;
	let any = false;
	for (const ch of input) {
		if (ch === '"') {
			quoted = !quoted;
			any = true;
		} else if (!quoted && /\s/.test(ch)) {
			if (cur || any) out.push(cur);
			cur = "";
			any = false;
		} else cur += ch;
	}
	if (cur || any) out.push(cur);
	return out.filter((w) => w.length > 0);
}

/** Reads a filter string. Unknown fields are kept as tokens (the caller decides); empty values are dropped. */
export function parseFilter(input: string | null | undefined): ParsedFilter {
	const tokens: FilterToken[] = [];
	const text: string[] = [];
	for (const word of words(input ?? "")) {
		const m = /^(-?)([a-z_]+):(.+)$/.exec(word);
		if (!m) {
			text.push(word);
			continue;
		}
		const values = m[3]!.split(",").map((v) => v.trim()).filter(Boolean);
		if (values.length) tokens.push({ field: m[2]!, values, negate: m[1] === "-" });
	}
	return { tokens, text: text.join(" ") };
}

/** Writes tokens and text back to a string `parseFilter` reads the same. */
export function formatFilter(filter: ParsedFilter): string {
	const quote = (v: string) => (/[\s",]/.test(v) ? `"${v.replace(/"/g, "")}"` : v);
	const parts = filter.tokens.map((t) => `${t.negate ? "-" : ""}${t.field}:${t.values.map(quote).join(",")}`);
	if (filter.text) parts.push(/\s/.test(filter.text) ? `"${filter.text.replace(/"/g, "")}"` : filter.text);
	return parts.join(" ");
}

/** The item filter, checked: what each field may hold. Unknown fields or values are reported, not applied. */
export interface ItemFilter {
	status: { in: ItemStatus[]; not: ItemStatus[] };
	kind: { in: string[]; not: string[] };
	priority: { in: ItemPriority[]; not: ItemPriority[] };
	/** User ids, `me` already replaced by the caller's id; `none` for unassigned. */
	assignee: { in: string[]; not: string[] };
	agent: { in: string[]; not: string[] };
	/** Project keys or ids. */
	project: { in: string[]; not: string[] };
	parent: { in: string[]; not: string[] };
	milestone: { in: string[]; not: string[] };
	/** Label names (case ignored) or label ids. */
	label: { in: string[]; not: string[] };
	due: ("overdue" | "today" | "week" | "none")[];
	/** `deleted` lists the trash; `open` leaves out Done. */
	is: ("deleted" | "open" | "done")[];
	text: string;
	invalid: string[];
}

const KINDS = new Set(["task", "goal", "investigation"]);
const DUE = new Set(["overdue", "today", "week", "none"]);
const IS = new Set(["deleted", "open", "done"]);

export function itemFilter(input: string | null | undefined, me: string | null): ItemFilter {
	const parsed = parseFilter(input);
	const f: ItemFilter = {
		status: { in: [], not: [] },
		kind: { in: [], not: [] },
		priority: { in: [], not: [] },
		assignee: { in: [], not: [] },
		agent: { in: [], not: [] },
		project: { in: [], not: [] },
		parent: { in: [], not: [] },
		milestone: { in: [], not: [] },
		label: { in: [], not: [] },
		due: [],
		is: [],
		text: parsed.text,
		invalid: [],
	};
	const set = <T extends string>(slot: { in: T[]; not: T[] }, token: FilterToken, ok: (v: string) => boolean, map: (v: string) => string = (v) => v) => {
		for (const raw of token.values) {
			const v = map(raw);
			if (!ok(v)) f.invalid.push(`${token.field}:${raw}`);
			else (token.negate ? slot.not : slot.in).push(v as T);
		}
	};
	for (const token of parsed.tokens) {
		switch (token.field) {
			case "status":
				set(f.status, token, (v) => (ITEM_STATUSES as readonly string[]).includes(v));
				break;
			case "kind":
				set(f.kind, token, (v) => KINDS.has(v));
				break;
			case "priority":
				set(f.priority, token, (v) => (ITEM_PRIORITIES as readonly string[]).includes(v));
				break;
			case "assignee":
				set(f.assignee, token, (v) => v.length > 0, (v) => (v === "me" && me ? me : v));
				break;
			case "agent":
			case "project":
			case "parent":
			case "milestone":
			case "label":
				set(f[token.field], token, (v) => v.length > 0);
				break;
			case "due":
				for (const v of token.values) DUE.has(v) && !token.negate ? f.due.push(v as ItemFilter["due"][number]) : f.invalid.push(`due:${v}`);
				break;
			case "is":
				for (const v of token.values) IS.has(v) && !token.negate ? f.is.push(v as ItemFilter["is"][number]) : f.invalid.push(`is:${v}`);
				break;
			default:
				f.invalid.push(`${token.field}:${token.values.join(",")}`);
		}
	}
	return f;
}

/** Opaque list cursor: the sort key and id of the last row sent. */
export function encodeCursor(sortValue: string | number | null, id: string): string {
	return btoa(JSON.stringify([sortValue, id])).replace(/=+$/, "");
}

export function decodeCursor(cursor: string | null | undefined): { sortValue: string | number | null; id: string } | null {
	if (!cursor) return null;
	try {
		const [sortValue, id] = JSON.parse(atob(cursor)) as [unknown, unknown];
		if (typeof id !== "string" || !(sortValue === null || typeof sortValue === "string" || typeof sortValue === "number")) return null;
		return { sortValue, id };
	} catch {
		return null;
	}
}
