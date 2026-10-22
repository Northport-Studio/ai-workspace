/**
 * What a request gives as context, as the API takes it: things (`context`, `EntityRef`s) and workspace files
 * (`contextPaths`). Every surface that sends (a chat, the work composer, a prototype's or a goal's chat, an
 * investigation, a project) builds it here, so the same chips give the same context wherever they are sent from.
 */
import { CONTEXT_LIMIT, contextEntityOf, type ContextEntity } from "@yard/shared/contract";
import { entityOfFlat, type FlatRef } from "@yard/shared/entity";

export interface SendContext {
	context: ContextEntity[];
	contextPaths: string[];
}

/**
 * A ref as the thing the API resolves. A prototype is its block; a block id written `<block>#<screen>` is the block
 * narrowed to that screen. A ref without `sheetId` is a block of the place the request is made from.
 */
function entityOf(ref: FlatRef): ContextEntity | null {
	const [id, screen] = ref.id.split("#");
	const flat: FlatRef = ref.kind === "prototype" ? { ...ref, kind: "block", blockType: "prototype", id: id! } : ref.kind === "block" ? { ...ref, id: id! } : ref;
	const entity = entityOfFlat(flat);
	if (!entity) return null;
	return contextEntityOf(screen && entity.kind === "block" ? { ...entity, parts: [screen] } : entity);
}

const keyOf = (ref: ContextEntity) => `${ref.kind}:${ref.id}:${ref.scope?.sheetId === undefined ? "-" : ref.scope.sheetId}:${ref.repo?.ref?.name ?? ""}`;

/** The refs as one request's context: a workspace file by its path, the rest as things, each once (screens of one prototype merged). */
export function sendContext(refs: readonly FlatRef[], paths: readonly string[] = []): SendContext {
	const things = new Map<string, ContextEntity>();
	const files = new Set(paths);
	for (const ref of refs) {
		if (ref.kind === "file" && !ref.repoId) {
			files.add(ref.path ?? ref.id);
			continue;
		}
		const entity = entityOf(ref);
		if (!entity) continue;
		const key = keyOf(entity);
		const had = things.get(key);
		// Two screens of one prototype are one block narrowed to both; the whole block wins over a screen of it.
		if (had) things.set(key, had.parts && entity.parts ? { ...had, parts: [...new Set([...had.parts, ...entity.parts])] } : { ...had, parts: undefined });
		else things.set(key, entity);
	}
	return { context: [...things.values()].map(({ parts, ...rest }) => (parts?.length ? { ...rest, parts } : rest)).slice(0, CONTEXT_LIMIT), contextPaths: [...files].slice(0, CONTEXT_LIMIT) };
}

/** The fields of a request body: left out when empty. */
export const contextFields = (sent: SendContext): Partial<SendContext> => ({ ...(sent.context.length ? { context: sent.context } : {}), ...(sent.contextPaths.length ? { contextPaths: sent.contextPaths } : {}) });
