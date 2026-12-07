/**
 * A view block: a mod's view (`doc.block` slot) or a stored entity (a chart, a task, a mod kind) drawn inside a doc.
 * Its Markdown form is a fenced block named `view`, one `key: value` per line:
 *
 *   ```view
 *   view: crm/pipeline
 *   ```
 *
 *   ```view
 *   entity: chart:01J…
 *   kind: chart
 *   label: Revenue by week
 *   mode: snapshot
 *   at: 2026-12-06T10:00:00.000Z
 *   ```
 *
 * Exactly one of `view` (`<mod id>/<view key>`) and `entity` (a store key `<kind>:<id>`, or a bare id) is given.
 * `mode` is `live` (the default: follows the entity) or `snapshot` (a frozen copy taken at `at`). A fence named
 * `view` that does not read (unknown keys, both or neither target) stays a code block.
 *
 * What arrives here was written by an agent or another browser: `readViewBlock` and `viewBlockOf` are the checks.
 */

export interface ViewBlock {
	/** `<mod id>/<view key>`, or empty for an entity. */
	view: string;
	/** Store key or id, or empty for a view. */
	entity: string;
	kind: string;
	label: string;
	mode: "live" | "snapshot";
	/** When a snapshot was taken (ISO), else empty. */
	at: string;
}

export const VIEW_BLOCK_FENCE = /^[ \t]{0,3}(`{3,})view[ \t]*$/;

const KEYS = ["view", "entity", "kind", "label", "mode", "at"] as const;
const VIEW_REF = /^[a-z0-9][\w.-]{0,79}\/[\w.-]{1,80}$/i;
const ENTITY_REF = /^[\w.-]{1,80}(:[\w.-]{1,120})?$/;

/** The block checked, or null when it is not one. */
export function viewBlockOf(raw: Partial<Record<(typeof KEYS)[number], unknown>>): ViewBlock | null {
	const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
	const view = str(raw.view, 161);
	const entity = str(raw.entity, 201);
	if (Boolean(view) === Boolean(entity)) return null;
	if (view && !VIEW_REF.test(view)) return null;
	if (entity && !ENTITY_REF.test(entity)) return null;
	const mode = raw.mode === undefined || raw.mode === "" || raw.mode === "live" ? "live" : raw.mode === "snapshot" ? "snapshot" : null;
	if (!mode) return null;
	if (view && mode === "snapshot") return null;
	const at = str(raw.at, 40);
	if (at && Number.isNaN(Date.parse(at))) return null;
	return { view, entity, kind: str(raw.kind, 120), label: str(raw.label, 200).replace(/[\r\n]+/g, " "), mode, at };
}

/** A fence body read into a block, or null when it does not read. */
export function readViewBlock(content: string): ViewBlock | null {
	const raw: Record<string, string> = {};
	for (const line of content.split("\n")) {
		if (!line.trim()) continue;
		const match = /^\s*([a-z]+)\s*:\s?(.*)$/.exec(line);
		if (!match || !(KEYS as readonly string[]).includes(match[1]!) || match[1]! in raw) return null;
		raw[match[1]!] = match[2]!;
	}
	return viewBlockOf(raw);
}

/** The block as its fence. */
export function viewBlockFence(block: ViewBlock): string {
	const lines = block.view ? [`view: ${block.view}`] : [`entity: ${block.entity}`];
	if (block.kind) lines.push(`kind: ${block.kind}`);
	if (block.label) lines.push(`label: ${block.label}`);
	if (block.mode === "snapshot") lines.push("mode: snapshot");
	if (block.at) lines.push(`at: ${block.at}`);
	return `\`\`\`view\n${lines.join("\n")}\n\`\`\``;
}

/** The node attributes for a block. */
export function viewBlockAttrs(block: ViewBlock): Record<string, string> {
	return { ...block };
}
