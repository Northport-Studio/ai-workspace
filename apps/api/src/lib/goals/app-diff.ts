/**
 * An app change a goal's agent proposes, as the goal's Apps tab shows it: the proposed spec against the config that
 * applies now, one line per field (`start`, `port`, `uses`, `env`, …). A new app is all `+` lines; a changed one has
 * `-` for what goes and `+` for what comes. Only the spec is read: env values of secret rows are never part of it.
 */
import type { AppSpec } from "@yard/shared/protocol";

export interface AppDiffLine {
	op: "+" | "-";
	key: string;
	text: string;
}

/** The order fields are listed in. */
const ORDER = ["kind", "workdir", "image", "file", "engine", "setup", "build", "start", "publish", "port", "forward", "uses", "env", "health", "volume", "visibility", "disabled"];

/** A spec as `key text` lines, in a stable order. */
export function specLines(spec: AppSpec): { key: string; text: string }[] {
	const out: { key: string; text: string }[] = [];
	const add = (key: string, text: string | null | undefined) => {
		if (text !== null && text !== undefined && text !== "") out.push({ key, text });
	};
	add("kind", spec.kind);
	add("workdir", spec.workdir);
	add("image", spec.baseImage);
	add("file", spec.file);
	if (spec.engine) add("engine", [spec.engine, spec.version].filter(Boolean).join(" "));
	add("setup", spec.setup);
	add("build", spec.build);
	add("start", spec.start);
	add("publish", spec.publishDir);
	for (const port of spec.ports) {
		const reach = port.public ? (port.visibility ?? spec.visibility) : "internal";
		add("port", `${port.name} ${port.port}${port.protocol === "http" ? "" : ` ${port.protocol}`}, ${reach}`);
		for (const f of port.forward ?? []) add("forward", `${f.path} → ${f.app}${f.port ? `:${f.port}` : ""}`);
	}
	const bound = new Set(spec.databases.map((d) => d.app));
	for (const d of spec.databases) add("uses", `${d.app} as ${d.env}`);
	for (const dep of spec.dependsOn) if (!bound.has(dep)) add("uses", dep);
	for (const [name, value] of Object.entries(spec.env).sort(([a], [b]) => a.localeCompare(b))) add("env", `${name} = ${value}`);
	if (spec.healthcheck) add("health", spec.healthcheck.path ?? "tcp");
	for (const v of spec.volumes) add("volume", `${v.name} → ${v.path}`);
	if (spec.ports.length === 0 && spec.kind !== "database") add("visibility", spec.visibility);
	if (spec.disabled) add("disabled", "yes");
	return out;
}

const rank = (key: string) => {
	const i = ORDER.indexOf(key);
	return i < 0 ? ORDER.length : i;
};

/**
 * The diff of a proposed spec against the one that applies now (`null`: there is none). `add`: every line is `+`.
 * `change`: the lines that differ, `-` before `+` within a field; an unchanged proposal has no lines.
 */
export function appConfigDiff(current: AppSpec | null, proposed: AppSpec): { kind: "add" | "change"; lines: AppDiffLine[] } {
	const after = specLines(proposed);
	if (!current) return { kind: "add", lines: after.map((l) => ({ op: "+", ...l })) };
	const before = specLines(current);
	const id = (l: { key: string; text: string }) => `${l.key}\u0000${l.text}`;
	const had = new Set(before.map(id));
	const has = new Set(after.map(id));
	const lines: (AppDiffLine & { at: number })[] = [
		...before.filter((l) => !has.has(id(l))).map((l, at) => ({ op: "-" as const, ...l, at })),
		...after.filter((l) => !had.has(id(l))).map((l, at) => ({ op: "+" as const, ...l, at: 1000 + at })),
	];
	lines.sort((a, b) => rank(a.key) - rank(b.key) || a.at - b.at);
	return { kind: "change", lines: lines.map(({ at: _, ...l }) => l) };
}
