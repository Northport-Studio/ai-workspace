/**
 * The "Your tools" step of onboarding (plan 11): what a team already uses, by group, and what each pick becomes. A pick
 * with a By Yard mod is turned on and set up later in the flow; one without (a service Yard has no mod for yet, or
 * "Other…") is a custom tool, which an agent checks once a computer and an AI are ready, and drafts a mod for only when
 * the person approves. "None" picks nothing; for code it means the agent works in a plain folder.
 */
import { FEATURE_DEFS, FEATURES, type FeatureKey } from "@yard/shared/mod";

export interface ToolOption {
	id: string;
	label: string;
	/** The By Yard mod it turns on; null when Yard has none yet, so it is checked like an "Other" tool. */
	mod: string | null;
	/** A task tool's kind of stored thing, which the First project step starts from. */
	task?: string;
}

export interface ToolGroup {
	id: "code" | "tasks" | "chat" | "design" | "payments" | "data" | "monitoring";
	label: string;
	/** What the group is for, under its name. */
	hint: string;
	options: ToolOption[];
	/** Only one pick (code: where the work is kept). */
	single?: boolean;
}

export const TOOL_GROUPS: ToolGroup[] = [
	{ id: "code", label: "Code", hint: "Where the code is kept. None: the agent works in a folder you can download or host.", single: true, options: [{ id: "github", label: "GitHub", mod: null }, { id: "gitlab", label: "GitLab", mod: null }] },
	{ id: "tasks", label: "Tasks", hint: "Start projects from tasks; tasks move on when the work is ready.", options: [{ id: "jira", label: "Jira", mod: "jira", task: "jira.issue" }, { id: "linear", label: "Linear", mod: null }] },
	{ id: "chat", label: "Chat", hint: "Where the team talks.", options: [{ id: "slack", label: "Slack", mod: null }] },
	{ id: "design", label: "Design", hint: "Designs agents read.", options: [{ id: "figma", label: "Figma", mod: null }] },
	{ id: "payments", label: "Payments", hint: "Revenue and customers in insights.", options: [{ id: "stripe", label: "Stripe", mod: null }] },
	{ id: "data", label: "Data", hint: "Databases agents may read.", options: [{ id: "postgres", label: "Postgres", mod: null }] },
	{ id: "monitoring", label: "Monitoring", hint: "Errors and uptime.", options: [{ id: "sentry", label: "Sentry", mod: null }] },
];

/** GitHub is connected through Yard's GitHub App, not a mod: it is set up in the Set up step on its own. */
export const BUILT_IN = new Set(["github"]);

/** What was picked: per group the option ids, "none", and free-text "Other" names. */
export interface ToolPicks {
	picked: Record<string, string[]>;
	none: string[];
	other: Record<string, string[]>;
	/** Yard's own features turned off here (all are on by default). */
	featuresOff: FeatureKey[];
}

export const emptyPicks = (): ToolPicks => ({ picked: {}, none: [], other: {}, featuresOff: [] });

/** Picks an option of a group (or unpicks it); "none" clears the group. A single group keeps one. */
export function toggleTool(picks: ToolPicks, group: ToolGroup, option: string | "none"): ToolPicks {
	if (option === "none") {
		const on = !picks.none.includes(group.id);
		return { ...picks, none: on ? [...picks.none, group.id] : picks.none.filter((g) => g !== group.id), picked: { ...picks.picked, [group.id]: on ? [] : (picks.picked[group.id] ?? []) }, other: { ...picks.other, [group.id]: on ? [] : (picks.other[group.id] ?? []) } };
	}
	const now = picks.picked[group.id] ?? [];
	const next = now.includes(option) ? now.filter((o) => o !== option) : group.single ? [option] : [...now, option];
	return { ...picks, none: picks.none.filter((g) => g !== group.id), picked: { ...picks.picked, [group.id]: next }, ...(group.single && next.length ? { other: { ...picks.other, [group.id]: [] } } : {}) };
}

/** Adds a free-text tool to a group ("+ Other…"); a single group drops its other pick. Blank or repeated: unchanged. */
export function addOther(picks: ToolPicks, group: ToolGroup, name: string): ToolPicks {
	const label = name.trim().slice(0, 60);
	const now = picks.other[group.id] ?? [];
	if (!label || now.some((o) => o.toLowerCase() === label.toLowerCase())) return picks;
	return { ...picks, none: picks.none.filter((g) => g !== group.id), other: { ...picks.other, [group.id]: group.single ? [label] : [...now, label] }, ...(group.single ? { picked: { ...picks.picked, [group.id]: [] } } : {}) };
}

export function removeOther(picks: ToolPicks, group: string, name: string): ToolPicks {
	return { ...picks, other: { ...picks.other, [group]: (picks.other[group] ?? []).filter((o) => o !== name) } };
}

export function toggleFeature(picks: ToolPicks, feature: FeatureKey, on: boolean): ToolPicks {
	return { ...picks, featuresOff: on ? picks.featuresOff.filter((f) => f !== feature) : [...new Set([...picks.featuresOff, feature])] };
}

const optionOf = (group: string, id: string) => TOOL_GROUPS.find((g) => g.id === group)?.options.find((o) => o.id === id);

/** The By Yard mods to turn on in the workspace. */
export function pickedMods(picks: ToolPicks): string[] {
	return [...new Set(Object.entries(picks.picked).flatMap(([group, ids]) => ids.flatMap((id) => optionOf(group, id)?.mod ?? [])))];
}

/** The tools an agent checks: "Other" names, and picks Yard has no mod for (GitHub excepted). */
export function customTools(picks: ToolPicks): { group: string; name: string }[] {
	const unbuilt = Object.entries(picks.picked).flatMap(([group, ids]) => ids.flatMap((id) => { const o = optionOf(group, id); return o && !o.mod && !BUILT_IN.has(o.id) ? [{ group, name: o.label }] : []; }));
	const other = Object.entries(picks.other).flatMap(([group, names]) => names.map((name) => ({ group, name })));
	return [...unbuilt, ...other];
}

/** Where code is kept: GitHub, something else, or a plain folder (None, or nothing picked). */
export function codeChoice(picks: ToolPicks): "github" | "other" | "folder" {
	if (picks.picked.code?.includes("github")) return "github";
	if (picks.picked.code?.length || picks.other.code?.length) return "other";
	return "folder";
}

/** The kind of task the First project step offers: the first picked task tool that has a mod. */
export function taskKind(picks: ToolPicks): string | null {
	return (picks.picked.tasks ?? []).map((id) => optionOf("tasks", id)?.task).find((k): k is string => !!k) ?? null;
}

/** What the agent is asked about a custom tool: a verdict first, and a mod draft only once the person says yes. */
export function checkTask(tool: { group: string; name: string }): string {
	const group = TOOL_GROUPS.find((g) => g.id === tool.group)?.label ?? tool.group;
	return [
		`We use ${tool.name} (${group.toLowerCase()}). Read its API docs and tell me whether a Yard mod for it is worth building.`,
		"Answer in a few lines: what the mod would do here (what it shows, what it keeps fresh, what agents could do with it), which keys or secrets it needs and who would set them, and anything that would make it hard (OAuth only, no webhooks, rate limits).",
		"Do not write anything yet. When I say yes, write the mod's files in a folder and send them as a draft (`yard mod draft <mod> <dir> --summary \"…\"`), which stays off until someone approves it.",
	].join("\n\n");
}

/** Yard's features as the tools step lists them: all on, each with a switch. */
export const FEATURE_ROWS = FEATURES.map((key) => ({ key, name: FEATURE_DEFS[key].name, mod: FEATURE_DEFS[key].mod }));
