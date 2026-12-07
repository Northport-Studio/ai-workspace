/**
 * What the AI accounts page says, from the caller's accounts (`/agent-accounts`) and what the API knows of their usage
 * (`/workspaces/{ws}/agent-usage`): the plan-limit windows each account's CLI last reported during a turn, whether Yard
 * holds its turns because it ran out, and the chats waiting for one. Nothing is estimated: an account that reported no
 * windows says so. Plain logic, tested on its own.
 */
import type { AgentAccountUsage, AgentUsageWaiting } from "@yard/shared/contract";
import type { AgentAccount } from "#lib/state/agent-accounts.svelte.ts";
import { periodName, resetsIn } from "#lib/chat/usage.ts";

export type { AgentAccountUsage, AgentUsageWaiting };

/** One bar: "5 hours, 92% used". */
export interface LimitBar {
	kind: string;
	label: string;
	percent: number;
	/** At or past 90%, or the provider refused: drawn in the warning colour. */
	warn: boolean;
	/** The first bar says "used" after its number, as the prototype does. */
	text: string;
}

export interface AccountRow {
	/** The account id, or the usage key of an agent run without one. */
	id: string;
	provider: string;
	/** The provider account it is signed in as, else its name in Yard. */
	title: string;
	/** "Claude Code · used first", "Codex · signed out". */
	subtitle: string;
	/** At most two windows: the 5-hour one and the weekly one (the others are of one model and add little here). */
	bars: LimitBar[];
	/** The right-hand column, one or two lines: "Resets 3:00 PM", "in 2 h 14 min"; "Plenty of room". */
	note: string[];
	/** Out of usage now: the note is a tag. */
	limited: boolean;
	/** The highest percent of its windows, or null when it reported none. */
	highest: number | null;
}

/** "5 hours", "This week", "This week (Opus)". */
export function barLabel(kind: string): string {
	const name = periodName(kind);
	const base = kind === "five_hour" ? "5 hours" : name.period === "this week" ? "This week" : `${name.period[0]!.toUpperCase()}${name.period.slice(1)}`;
	return name.model && kind !== "weekly" ? `${base} (${name.model})` : base;
}

const percentOf = (w: AgentAccountUsage["windows"][number]) => (w.status === "rejected" && w.usedPercent === null ? 100 : Math.round(w.usedPercent ?? 0));
const shown = (w: AgentAccountUsage["windows"][number]) => w.usedPercent !== null || w.status === "rejected";

/** The windows a row draws: 5 hours first, then the plan's own weekly one, at most two. */
export function barsOf(usage: AgentAccountUsage | undefined): LimitBar[] {
	const windows = (usage?.windows ?? []).filter(shown);
	const order = (kind: string) => (kind === "five_hour" ? 0 : kind === "weekly" ? 1 : 2);
	return [...windows]
		.sort((a, b) => order(a.kind) - order(b.kind))
		.slice(0, 2)
		.map((w, i) => {
			const percent = percentOf(w);
			return { kind: w.kind, label: barLabel(w.kind), percent, warn: percent >= 90 || w.status === "rejected", text: i === 0 ? `${percent}% used` : `${percent}%` };
		});
}

/** "3:00 PM" in the viewer's clock. */
export const clockOf = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** "in 2 h 14 min", from `resetsIn`'s "Resets in 2 h 14 min". */
const inText = (iso: string, now: number) => resetsIn(iso, now).replace(/^Resets in /, "in ").replace(/^Reset at .*/, "any moment");

function noteOf(account: AgentAccount | null, usage: AgentAccountUsage | undefined, bars: LimitBar[], now: number): string[] {
	if (account?.status === "expired") return ["Signed out"];
	if (account?.status === "pending") return ["Not signed in yet"];
	if (usage?.limited) return usage.limitedUntil ? [`Out until ${clockOf(usage.limitedUntil)}`, inText(usage.limitedUntil, now)] : ["Out of usage", "Resume when it is back"];
	if (account?.auth === "api_key") return ["On an API key", "No plan limits"];
	if (!bars.length) return ["No limits reported yet"];
	const fullest = Math.max(...bars.map((b) => b.percent));
	if (fullest < 50) return ["Plenty of room"];
	const window = (usage?.windows ?? []).filter(shown).sort((a, b) => percentOf(b) - percentOf(a))[0];
	return window?.resetsAt ? [`Resets ${clockOf(window.resetsAt)}`, inText(window.resetsAt, now)] : [];
}

/**
 * The rows of Accounts, in the order new work takes them: per agent, the account in use first ("used first"), then the
 * others ("second", "third"). Accounts never signed in are left out; usage of an agent run without an account (one that
 * needs none) shows under the agent's name.
 */
export function accountRows(accounts: AgentAccount[], usage: AgentAccountUsage[], agentName: (provider: string) => string, now: number): AccountRow[] {
	const byKey = new Map(usage.map((u) => [u.key, u]));
	const ORDINAL = ["used first", "second", "third", "fourth"];
	const listed = accounts.filter((a) => a.status !== "pending");
	const providers = [...new Set(listed.map((a) => a.provider))];
	const rows: AccountRow[] = [];
	for (const provider of providers) {
		const mine = listed.filter((a) => a.provider === provider).sort((a, b) => Number(b.isActive) - Number(a.isActive) || Number(a.workspaces.length > 0) - Number(b.workspaces.length > 0));
		mine.forEach((account, i) => {
			const u = byKey.get(account.id);
			const bars = barsOf(u);
			const place = account.status === "expired" ? "signed out" : account.workspaces.length ? `only in ${account.workspaces.map((w) => w.name).join(", ")}` : mine.length > 1 ? (ORDINAL[i] ?? `number ${i + 1}`) : null;
			rows.push({
				id: account.id,
				provider,
				title: account.email || account.label,
				subtitle: [agentName(provider), account.email && account.label !== account.email ? account.label : null, place].filter(Boolean).join(" · "),
				bars,
				note: noteOf(account, u, bars, now),
				limited: !!u?.limited,
				highest: bars.length ? Math.max(...bars.map((b) => b.percent)) : null,
			});
		});
	}
	for (const u of usage) {
		if (u.accountId || (!u.windows.length && !u.limited)) continue;
		const bars = barsOf(u);
		rows.push({ id: u.key, provider: u.provider, title: agentName(u.provider), subtitle: "No account of yours", bars, note: noteOf(null, u, bars, now), limited: u.limited, highest: bars.length ? Math.max(...bars.map((b) => b.percent)) : null });
	}
	return rows;
}

/** The sidebar's "AI accounts 62%": the fullest window of any account, or null when none reported one. */
export function highestPercent(usage: AgentAccountUsage[]): number | null {
	const all = usage.flatMap((u) => u.windows.filter(shown).map(percentOf));
	return all.length ? Math.max(...all) : null;
}

export interface WaitingAction {
	id: string;
	label: string;
	/** `resume`: usage is back (or the person tries now); `move`: another agent takes the messages. */
	kind: "resume" | "move";
	agentId?: string;
	primary: boolean;
}

export interface WaitingRow {
	chatId: string;
	title: string;
	detail: string;
	href: string | null;
	actions: WaitingAction[];
}

/** The rows of Waiting for a limit, with what each can do: Resume now, and Move to each other agent of the workspace. */
export function waitingRows(waiting: AgentUsageWaiting[], accounts: AgentAccount[], agentName: (provider: string) => string, base: string, now: number): WaitingRow[] {
	return waiting.map((w) => {
		const account = w.accountId ? accounts.find((a) => a.id === w.accountId) : null;
		const who = account ? account.email || account.label : agentName(w.provider);
		const meanwhile = w.messages === 1 ? "the message that waits" : `the ${w.messages} messages that wait`;
		const detail = w.ask
			? `${who} ran out and nobody else on the list is free. Pick who takes over, or resume when it is back.`
			: w.resetsAt
				? `${who} ran out for now. It carries on by itself at ${clockOf(w.resetsAt)} (${inText(w.resetsAt, now)}), with ${meanwhile}.`
				: `${who} ran out and did not say when it is back. Resume once it is, with ${meanwhile}.`;
		const moves = w.moveTo.slice(0, 2).map((m) => ({ id: `move:${m.agentId}`, label: `Move to ${m.name}`, kind: "move" as const, agentId: m.agentId, primary: false }));
		return {
			chatId: w.chatId,
			title: w.title ?? "Workspace chat",
			detail,
			href: w.projectSlug ? `${base}/c/${w.projectSlug}` : null,
			actions: [{ id: "resume", label: "Resume now", kind: "resume", primary: true }, ...moves],
		};
	});
}

/**
 * The tip under the lists, from what is known now (no history of usage is kept, so no savings are claimed): an
 * account near its limit with no second one of its agent to fall back on, or a waiting chat that another agent could
 * take. Null when there is nothing worth saying.
 */
export function tipOf(rows: AccountRow[], waiting: WaitingRow[], agentName: (provider: string) => string): { title: string; text: string } | null {
	const near = rows.find((r) => (r.highest ?? 0) >= 80 && rows.filter((o) => o.provider === r.provider).length === 1);
	if (near) return { title: `Add a second ${agentName(near.provider)} account.`, text: `${near.title} is at ${near.highest}%. With a second account signed in, new work goes to the one with room instead of waiting for the reset.` };
	const movable = waiting.find((w) => w.actions.some((a) => a.kind === "move"));
	if (movable) return { title: "Nothing has to wait.", text: `${movable.title} can move to another agent now. Moving keeps the whole conversation and the branch.` };
	return null;
}
