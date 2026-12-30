/**
 * Tags of Everything (R4→R13): a `tag` entity holds a name (`Title`) and the things it marks (`Members`, refs of any
 * kind), like a folder. A tag marks docs and files too, which cannot hold components of their own.
 *
 * The rows come from `EverythingEntities`, so a tag made here shows once its list reloads.
 */
import type { StoredEntity } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { EverythingEntities, Folder } from "#lib/everything/everything-rows.svelte.ts";

/** A tag and what it marks. */
export type Tag = Folder;
type Ref = Folder["refs"][number];

/** The tags among the entities, by name. */
export function tagsOf(entities: readonly StoredEntity[]): Tag[] {
	return entities
		.filter((entity) => entity.kind === "tag")
		.map((entity) => {
			const members = entity.components.Members;
			const refs = (members?.data as { refs?: Ref[] } | undefined)?.refs ?? [];
			return { id: entity.id, title: String((entity.components.Title?.data as { text?: string } | undefined)?.text ?? "Tag"), refs, version: members?.version ?? 0 };
		})
		.sort((a, b) => a.title.localeCompare(b.title));
}

/** What a tag marks, by `<kind>:<id>` and by id: a row is in it when its key or its link is. */
export function markedBy(tag: Tag): Set<string> {
	return new Set(tag.refs.flatMap((ref) => [`${ref.kind}:${ref.id}`, ref.id]));
}

/** The refs not yet in the tag, appended to what it has. */
export function withRefs(have: readonly Ref[], add: readonly Ref[]): Ref[] {
	const seen = new Set(have.map((ref) => `${ref.kind}:${ref.id}`));
	const next = [...have];
	for (const ref of add) {
		const key = `${ref.kind}:${ref.id}`;
		if (seen.has(key)) continue;
		seen.add(key);
		next.push(ref);
	}
	return next;
}

/** Makes and fills tags, through the entity store. */
export class EverythingTags {
	constructor(readonly entities: EverythingEntities) {}

	get list(): Tag[] {
		return tagsOf(this.entities.entities);
	}

	/** Marks refs with a tag: an existing one by id, or a new one by name (an existing name is reused). */
	async tag(tag: { id: string } | { title: string }, refs: Ref[]): Promise<boolean> {
		const ws = this.entities.workspaceId();
		if (!ws) return false;
		const named = "title" in tag ? this.list.find((t) => t.title.toLowerCase() === tag.title.trim().toLowerCase()) : undefined;
		const found = "id" in tag ? this.list.find((t) => t.id === tag.id) : named;
		let ok: boolean;
		if (found) {
			const body = { data: { refs: withRefs(found.refs, refs) }, version: found.version };
			ok = await unwrap(api.PATCH("/v1/workspaces/{ws}/entities/{entity}/components/{type}", { params: { path: { ws, entity: found.id, type: "Members" } }, body }))
				.then(() => true)
				.catch(() => false);
		} else if ("title" in tag && tag.title.trim()) {
			const body = { kind: "tag", components: { Title: { text: tag.title.trim() }, Members: { refs: withRefs([], refs) } } };
			ok = await unwrap(api.POST("/v1/workspaces/{ws}/entities", { params: { path: { ws } }, body }))
				.then(() => true)
				.catch(() => false);
		} else ok = false;
		await this.entities.load();
		return ok;
	}
}
