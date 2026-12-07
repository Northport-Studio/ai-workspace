import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { entityOfItem, itemOfEntity } from "../../ui/dnd/entity.ts";
import { chipOf, kindLabelOf } from "../../ui/dnd/convert.ts";
import { ITEM_DRAG_TYPE, readDrop, setItemDrag } from "../../ui/dnd/item.ts";
import { resourceItem, resourceView } from "../../ui/resource/view.ts";
import { BUILTIN_ENTITY_KINDS, registerBuiltinEntityKinds } from "./builtin.ts";
import { capabilitiesOf, KEPT_AS, kindOf, refusalOf, registerEntityKind } from "./kinds.ts";
import { entityKey, ENTITY_KINDS, type EntityKind, type EntityRef } from "./ref.ts";
import { resolveContext } from "./resolve.ts";
import type { KindHost } from "./plan.ts";

beforeAll(registerBuiltinEntityKinds);

/** A data transfer that holds what is set on it, as a real one does in a `dragstart` and its `drop`. */
function transfer(): DataTransfer {
	const data = new Map<string, string>();
	return { setData: (type: string, value: string) => void data.set(type, value), getData: (type: string) => data.get(type) ?? "", files: [], types: [], effectAllowed: "none" } as unknown as DataTransfer;
}

/** Every surface a kind reaches: row and chip (the view), tab (the view), drag there and back, attachment, a drop. */
async function throughEverySurface(ref: EntityRef) {
	const view = resourceView(ref);
	const item = itemOfEntity(ref);
	const data = transfer();
	setItemDrag(data, item);
	const [dropped] = readDrop(data);
	const entity = entityOfItem(dropped!);
	const plan = await resolveContext([ref], { block: () => null } satisfies KindHost);
	return { view, item, data, dropped: dropped!, entity, plan };
}

describe("every kind works on every surface", () => {
	test("the list of kinds and the registry are the same set", () => {
		expect(new Set(BUILTIN_ENTITY_KINDS.map((d) => d.kind))).toEqual(new Set(ENTITY_KINDS));
	});

	test.each([...ENTITY_KINDS])("%s has its parts, a label and icon to draw, and survives a drag", async (kind: EntityKind) => {
		const ref: EntityRef = { kind, id: `${kind}-1`, label: "Thing" };
		const caps = capabilitiesOf(ref);
		expect(caps.keptAs.length).toBeGreaterThan(0);
		for (const way of caps.keptAs) expect(KEPT_AS).toContain(way);
		const { view, data, entity, plan } = await throughEverySurface(ref);
		expect(view.label).toBe("Thing");
		expect(view.kindLabel).toBeTruthy();
		expect(view.icon).toBeTruthy();
		expect(view.draggable).toBe(caps.draggable);
		expect(data.getData(ITEM_DRAG_TYPE)).toContain("Thing");
		expect(entity?.label).toBe("Thing");
		// The resolver never throws on a kind: it plans it, or says it is missing.
		expect(plan.items.length + plan.leftOut.length).toBe(1);
	});

	test("a kind registered in one place works in rows, chips, tabs, drag and attachments", async () => {
		const off = registerEntityKind({ kind: "gizmo" as EntityKind, label: "Gizmo", icon: "activity", files: () => [] });
		afterAll(off);
		const ref = { kind: "gizmo", id: "g1", label: "My gizmo" } as unknown as EntityRef;
		const { view, item, entity, plan } = await throughEverySurface(ref);

		expect(view).toMatchObject({ label: "My gizmo", icon: "activity", kindLabel: "Gizmo", draggable: true, openable: true, mono: false });
		expect(capabilitiesOf(ref)).toMatchObject({ draggable: true, attachable: true, mentionable: true, droppable: false, expandable: false, keptAs: ["link"] });
		expect(item.type).toBe("gizmo");
		expect(entity).toMatchObject({ kind: "gizmo", id: "g1", label: "My gizmo" });
		expect(kindLabelOf(item)).toBe("Gizmo");
		expect(plan.items[0]).toMatchObject({ kind: "Gizmo", title: "My gizmo" });
		// A holder refuses it with a reason until it lists the kind; a project takes anything that may be context.
		expect(refusalOf({ kind: "prototype", id: "p" }, ref)).toMatch(/does not take a gizmo/);
		expect(refusalOf({ kind: "project", id: "p" }, ref)).toBeNull();
		// Not when it may not be context.
		const hidden = registerEntityKind({ kind: "secret" as EntityKind, label: "Secret", contextual: false });
		afterAll(hidden);
		expect(refusalOf({ kind: "project", id: "p" }, { kind: "secret", id: "s" } as unknown as EntityRef)).toMatch(/does not take a secret/);
	});

	test("a kind nobody registered can do nothing, and draws as a plain thing rather than throwing", () => {
		const ref = { kind: "nope", id: "x" } as unknown as EntityRef;
		expect(capabilitiesOf(ref)).toMatchObject({ draggable: false, openable: false, keptAs: [] });
		expect(resourceView(ref)).toMatchObject({ label: "x", draggable: false, openable: false, icon: "file" });
	});
});

describe("the new kinds", () => {
	test("capabilities are data on the kind, inherited from a parent, and a sub-kind can take one back", () => {
		expect(capabilitiesOf({ kind: "repo" })).toMatchObject({ expandable: true, keptAs: ["live", "commit", "link"] });
		expect(capabilitiesOf({ kind: "doc" })).toMatchObject({ droppable: true, expandable: false });
		expect(capabilitiesOf({ kind: "file" }).droppable).toBe(false);
		expect(capabilitiesOf({ kind: "message" }).openable).toBe(false);
		expect(capabilitiesOf({ kind: "file-lines" }).keptAs).toEqual(capabilitiesOf({ kind: "file" }).keptAs);
		expect(capabilitiesOf({ kind: "upload" }).keptAs).toEqual(["copy", "link"]);
		// A chat log is not context, so it is not attached either.
		expect(capabilitiesOf({ kind: "block", blockType: "chatlog" }).attachable).toBe(false);
		expect(capabilitiesOf({ kind: "block", blockType: "note" }).attachable).toBe(true);
	});

	test("lines and uploads go wherever a file goes, and refer to the same things", () => {
		const lines: EntityRef = { kind: "file-lines", id: "r1:src/a.ts", label: "a.ts", repo: { repoId: "r1", path: "src/a.ts", lines: { from: 3, to: 9 } } };
		const project: EntityRef = { kind: "project", id: "p" };
		expect(refusalOf(project, lines)).toBeNull();
		expect(refusalOf(project, { kind: "upload", id: "uploads/a.png" })).toBeNull();
		expect(refusalOf(project, { kind: "message", id: "c1#4" })).toBeNull();
		expect(kindOf(lines)?.becomes?.docNode?.(lines, { slugOf: () => "api" })?.attrs).toEqual({ kind: "code", target: "api/src/a.ts#L3-9", title: "a.ts" });
		const item = itemOfEntity(lines);
		expect(entityOfItem(item)).toMatchObject({ kind: "file-lines", repo: { repoId: "r1", path: "src/a.ts", lines: { from: 3, to: 9 } } });
		const upload = itemOfEntity({ kind: "upload", id: "uploads/a.png", label: "a.png" });
		expect(chipOf(upload)).toEqual({ label: "a.png", mention: "@a.png" });
		expect(entityOfItem(upload)).toMatchObject({ kind: "upload", id: "uploads/a.png" });
	});

	test("branch and commit are the plain names of repo-branch and repo-commit: one key, one kind", () => {
		const ref = { type: "branch" as const, name: "main" };
		const branch: EntityRef = { kind: "branch", id: "r1", repo: { repoId: "r1", ref } };
		const old: EntityRef = { kind: "repo-branch", id: "r1", repo: { repoId: "r1", ref } };
		expect(entityKey(branch)).toBe(entityKey(old));
		expect(kindOf(branch)?.label).toBe("Branch");
		expect(kindOf({ kind: "commit" })?.label).toBe("Commit");
		expect(refusalOf({ kind: "project", id: "p" }, branch)).toBeNull();
		expect(refusalOf(old, branch)).toMatch(/itself|does not take/);
		// Handed over a drag, it arrives as the kind stored pins and drops already carry.
		expect(entityOfItem(itemOfEntity(branch))).toMatchObject({ kind: "repo-branch", repo: { repoId: "r1", ref } });
		expect(resourceItem(branch).type).toBe("repo-branch");
	});
});
