/**
 * Items kept in step with an outside thing by a mod's sync (plan W, W24): the Jira mod's upsert writes an item per
 * issue instead of a `jira.issue` record. One item per thing in a project (`external_key`, `<service>:<externalId>`),
 * and an older update never overwrites a newer one (`external.syncedAt`). Records the mod kept before stay where they
 * were and stay readable; nothing here touches them.
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { item } from "../../db/schema/index.ts";
import type { Broker } from "../../ws/broker.ts";
import { publishProject } from "../realtime.ts";
import { refreshItemStatus } from "./status.ts";
import { createItem, projectKeyOf, type ItemRow } from "./write.ts";
import { itemKey } from "@yard/shared/item";

/** What `external` holds (version 1). */
export type ExternalPart = {
	v: 1;
	service: string;
	externalId: string;
	url: string | null;
	/** The mod whose sync wrote it: its actions `for` one of its kinds run on this item's project events. */
	mod: string;
	syncedAt: string | null;
	/** The outside status: its category (`new`, `indeterminate`, `done` for Jira) and the label shown. */
	state: string | null;
	label: string | null;
};

export interface ExternalItemInput {
	service: string;
	externalId: string;
	url?: string | null;
	title: string;
	/** When the thing last changed outside, ms; null when not known (then it is always set). */
	changed: number | null;
	state?: string | null;
	label?: string | null;
}

export const externalKeyOf = (service: string, externalId: string) => `${service}:${externalId}`;

/** Reads `external` of a row when it is the version this code knows. */
export function externalOf(row: Pick<ItemRow, "external">): ExternalPart | null {
	const part = row.external as Partial<ExternalPart> | null;
	return part && part.v === 1 && typeof part.service === "string" && typeof part.externalId === "string" ? (part as ExternalPart) : null;
}

/**
 * Makes or sets the item for one outside thing. Its title follows the outside one; an outside `done` closes the item
 * (status override `done`) and a reopened thing opens an item that the sync had closed, never one a person dropped.
 */
export async function upsertExternalItem(
	deps: { db: Db; broker: Pick<Broker, "publish"> },
	scope: { orgId: string; projectId: string; mod: string; createdBy: string | null },
	input: ExternalItemInput,
): Promise<{ id: string; made: boolean; skipped: boolean }> {
	const { db } = deps;
	const key = externalKeyOf(input.service, input.externalId);
	const title = input.title.trim().slice(0, 500) || input.externalId;
	const external: ExternalPart = {
		v: 1,
		service: input.service,
		externalId: input.externalId,
		url: input.url ?? null,
		mod: scope.mod,
		syncedAt: input.changed === null ? null : new Date(input.changed).toISOString(),
		state: input.state ?? null,
		label: input.label ?? null,
	};
	const done = input.state === "done";
	const [found] = await db
		.select()
		.from(item)
		.where(and(eq(item.projectId, scope.projectId), eq(item.externalKey, key)));
	if (found) {
		const kept = externalOf(found)?.syncedAt;
		if (input.changed !== null && kept && Date.parse(kept) >= input.changed) return { id: found.id, made: false, skipped: true };
		const override = done ? (found.statusOverride === "dropped" ? "dropped" : "done") : found.statusOverride === "done" && externalOf(found)?.state === "done" ? null : found.statusOverride;
		const [row] = await db.update(item).set({ title, external, statusOverride: override, updatedAt: new Date() }).where(eq(item.id, found.id)).returning();
		await refreshItemStatus(deps, found.id);
		const changed = [title !== found.title && "title", override !== found.statusOverride && "statusOverride", "external"].filter((f): f is string => !!f);
		publishProject(deps.broker, scope.projectId, "item.changed", { projectId: scope.projectId, itemId: found.id, key: itemKey(await projectKeyOf(db, scope.projectId), row!.number), changed });
		return { id: found.id, made: false, skipped: false };
	}
	const { row } = await createItem(deps, { orgId: scope.orgId, projectId: scope.projectId }, { title, externalKey: key, external, statusOverride: done ? "done" : null, createdBy: scope.createdBy });
	return { id: row.id, made: true, skipped: false };
}

/** The item a container works, when a mod's sync keeps it in step with an outside thing. */
export async function externalItemOfContainer(db: Db, containerId: string): Promise<ItemRow | null> {
	const [row] = await db.select().from(item).where(eq(item.containerId, containerId));
	return row && externalOf(row) ? row : null;
}

export async function externalItem(db: Db, projectId: string, itemId: string): Promise<ItemRow | null> {
	const [row] = await db
		.select()
		.from(item)
		.where(and(eq(item.projectId, projectId), eq(item.id, itemId)));
	return row && externalOf(row) ? row : null;
}

/**
 * The item as a step's `$from` reads it, shaped like a stored record (`components.Link.data`), so an action written
 * for the mod's records (`$from.components.Link.data.externalId`) reads an item the same way. `item` is its id.
 */
export function externalFrom(row: ItemRow): Record<string, unknown> {
	const ext = externalOf(row)!;
	return {
		id: row.id,
		kind: "item",
		item: row.id,
		title: row.title,
		components: {
			Title: { data: { text: row.title } },
			Link: { data: { service: ext.service, externalId: ext.externalId, url: ext.url, syncedAt: ext.syncedAt } },
			Status: { data: { state: ext.state, label: ext.label } },
		},
	};
}
