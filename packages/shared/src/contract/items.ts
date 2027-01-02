/**
 * Items (sub-plan W 3.3, step W1): a piece of work numbered `KEY-n`, what was a container and a task (plan D, DM10).
 * `status` is derived (`deriveItemStatus`, `item/status.ts`), never sent by a client; a person's move is `ItemMove`.
 */
import { z } from "zod";
import { ITEM_STATUSES, ITEM_STATUS_REASONS } from "../item/status.ts";
import { ITEM_PRIORITIES } from "../item/state.ts";

export const ItemStatus = z.enum(ITEM_STATUSES).meta({ id: "ItemStatus" });
export type ItemStatus = z.infer<typeof ItemStatus>;
export const ItemStatusReason = z.enum(ITEM_STATUS_REASONS).meta({ id: "ItemStatusReason" });
export const ItemKind = z.enum(["task", "goal", "investigation"]).meta({ id: "ItemKind" });
export type ItemKind = z.infer<typeof ItemKind>;
export const ItemPriority = z.enum(ITEM_PRIORITIES).meta({ id: "ItemPriority" });
export type ItemPriority = z.infer<typeof ItemPriority>;
export const ItemAgentState = z.enum(["idle", "running", "awaiting_input", "error", "background", "queued"]).meta({ id: "ItemAgentState" });
/** What a person may set by hand (W 3.1); `null` in `ItemMove` hands the status back to the derived one. */
export const ItemStoredStatus = z.enum(["planned", "queued", "working", "review", "done", "dropped"]).meta({ id: "ItemStoredStatus" });
export type ItemStoredStatus = z.infer<typeof ItemStoredStatus>;

/** `SHED-41`. */
export const ItemKey = z.string().regex(/^[A-Za-z][A-Za-z0-9]{1,5}-\d{1,9}$/).meta({ id: "ItemKey" });

/** An org's or a project's label (wave 18); `color` picks `--label-1…10`. */
export const Label = z
	.object({
		id: z.string(),
		/** Null: the whole org's; else only that project's items may carry it. */
		projectId: z.string().nullable(),
		name: z.string(),
		color: z.number().int().min(1).max(10),
	})
	.meta({ id: "Label" });
export type Label = z.infer<typeof Label>;
const LabelName = z.string().trim().min(1).max(40);
export const LabelCreate = z.object({ name: LabelName, color: z.number().int().min(1).max(10).optional(), projectId: z.string().nullable().optional() }).meta({ id: "LabelCreate" });
export type LabelCreate = z.infer<typeof LabelCreate>;
export const LabelPatch = z.object({ name: LabelName.optional(), color: z.number().int().min(1).max(10).optional() }).meta({ id: "LabelPatch" });
export type LabelPatch = z.infer<typeof LabelPatch>;
export const LabelList = z.object({ labels: z.array(Label) }).meta({ id: "LabelList" });
export type LabelList = z.infer<typeof LabelList>;

/** The item's latest run on the run index: "run #1201 · gpu-box". */
export const ItemRunRef = z
	.object({ id: z.string(), number: z.number().int(), status: z.string(), machine: z.string().nullable() })
	.meta({ id: "ItemRunRef" });
export type ItemRunRef = z.infer<typeof ItemRunRef>;

/** One row of a list. */
export const ItemSummary = z
	.object({
		id: z.string(),
		/** `SHED-41`. */
		key: z.string(),
		projectId: z.string(),
		orgId: z.string(),
		number: z.number().int(),
		kind: ItemKind,
		title: z.string(),
		status: ItemStatus,
		statusReason: ItemStatusReason,
		/** What a person set by hand (`done`, `dropped`, `planned`); null: derived. */
		statusOverride: z.enum(["done", "dropped", "planned"]).nullable(),
		agentState: ItemAgentState.nullable(),
		priority: ItemPriority,
		parentId: z.string().nullable(),
		assigneeUserId: z.string().nullable(),
		assigneeAgentId: z.string().nullable(),
		milestoneId: z.string().nullable(),
		dueOn: z.string().nullable(),
		/** Its box (the old container) once work started: the list's rows read the agent's step, progress and diff from it. */
		containerId: z.string().nullable().optional(),
		/** Its labels, by name. */
		labels: z.array(Label.pick({ id: true, name: true, color: true })).optional(),
		/** Open items that block it (`blocks` relations whose blocker is not done): merging waits on them. */
		blockedBy: z.array(z.object({ id: z.string(), key: z.string() })).optional(),
		/** Its latest run, and where it ran. */
		run: ItemRunRef.nullable().optional(),
		/** Set while the item is in the trash. */
		deletedAt: z.string().nullable(),
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "ItemSummary" });
export type ItemSummary = z.infer<typeof ItemSummary>;

/** Versioned JSON parts as stored (`{v:1,…}`, DM3); readers check `v`. */
const Part = z.record(z.string(), z.unknown()).nullable();

export const Item = ItemSummary.extend({
	slug: z.string().nullable(),
	bundlePath: z.string().nullable(),
	accountId: z.string().nullable(),
	remoteMachineId: z.string().nullable(),
	/** The repositories its box checks out as worktrees when work starts (mounted in the project); empty: none. */
	repoIds: z.array(z.string()),
	/** The old container and task while they are dual-written (DM12); null once gone. */
	containerId: z.string().nullable(),
	taskId: z.string().nullable(),
	lifecycle: Part,
	plan: Part,
	progress: Part,
	report: Part,
	links: Part,
	needs: Part,
	review: Part,
}).meta({ id: "Item" });
export type Item = z.infer<typeof Item>;

/** What an item made: branches, pull requests, files, the report. */
export const ItemOutputs = z
	.object({
		branches: z.array(z.object({ repo: z.string(), branch: z.string(), prUrl: z.string().nullable() })),
		files: z.array(z.string()),
		reportAt: z.string().nullable(),
	})
	.meta({ id: "ItemOutputs" });
export type ItemOutputs = z.infer<typeof ItemOutputs>;

/**
 * An item's description (wave 21): a document of its own, apart from the spec, the report and the conversation. What the
 * work is; the agent reads it as the instructions when work starts. Markdown, versioned: each save is a new version.
 */
export const ItemDescription = z
	.object({
		body: z.string(),
		/** The newest saved version; 0 for a body written before descriptions had versions (it becomes version 1 on the first edit). */
		version: z.number().int(),
		updatedAt: z.string(),
		updatedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		/** Where the last edit came from: `web`, `cli`, `create`, `migrate`. */
		via: z.string().nullable(),
	})
	.meta({ id: "ItemDescription" });
export type ItemDescription = z.infer<typeof ItemDescription>;

export const ItemDescriptionVersions = z.object({ versions: z.array(ItemDescription) }).meta({ id: "ItemDescriptionVersions" });
export type ItemDescriptionVersions = z.infer<typeof ItemDescriptionVersions>;

/** An item's page: the row, its children and what it made. */
export const ItemDetail = z
	.object({
		item: Item,
		/** Its description; null when it has none yet. */
		description: ItemDescription.nullable().optional(),
		children: z.array(ItemSummary),
		outputs: ItemOutputs.nullable(),
		/** Earlier keys that still open it (`T-42`, `OLD-12`). */
		aliases: z.array(z.string()),
	})
	.meta({ id: "ItemDetail" });
export type ItemDetail = z.infer<typeof ItemDetail>;

/** `GET /items/{key}`: the item, or where an old key points now (the web replaces the URL). */
export const ItemLookup = z
	.object({
		item: ItemDetail.nullable(),
		redirect: z.object({ id: z.string(), key: z.string() }).nullable(),
	})
	.meta({ id: "ItemLookup" });
export type ItemLookup = z.infer<typeof ItemLookup>;

export const ItemGroupBy = z.enum(["status", "none", "priority", "assignee", "project", "kind"]).meta({ id: "ItemGroupBy" });
export const ItemSort = z.enum(["updated", "created", "priority", "number", "due", "title"]).meta({ id: "ItemSort" });

/** A list's query: filter tokens (`item/query.ts`), grouping, sort and a cursor. */
export const ItemQuery = z
	.object({
		/** `status:needs_you assignee:me -kind:goal text`. */
		q: z.string().max(500).optional(),
		group: ItemGroupBy.optional(),
		sort: ItemSort.optional(),
		dir: z.enum(["asc", "desc"]).optional(),
		cursor: z.string().max(400).optional(),
		limit: z.coerce.number().int().min(1).max(200).optional(),
	})
	.meta({ id: "ItemQuery" });
export type ItemQuery = z.infer<typeof ItemQuery>;

/** One group of a list, with how many items it holds in all (not only on this page). */
export const ItemGroup = z
	.object({ id: z.string(), label: z.string(), count: z.number().int() })
	.meta({ id: "ItemGroup" });
export type ItemGroup = z.infer<typeof ItemGroup>;

export const ItemList = z
	.object({
		items: z.array(ItemSummary),
		/** Counts per group for the whole filter; empty when not grouped. */
		groups: z.array(ItemGroup),
		total: z.number().int(),
		nextCursor: z.string().nullable(),
		/** Filter tokens that were not understood (shown as broken chips). */
		invalid: z.array(z.string()),
	})
	.meta({ id: "ItemList" });
export type ItemList = z.infer<typeof ItemList>;

const Title = z.string().trim().min(1).max(300);
const DueOn = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const ItemCreate = z
	.object({
		title: Title,
		kind: ItemKind.optional(),
		parentId: z.string().nullable().optional(),
		priority: ItemPriority.optional(),
		/** Left out, a person signed in gets the item they make (an API key's stays unassigned); null is nobody. */
		assigneeUserId: z.string().nullable().optional(),
		assigneeAgentId: z.string().nullable().optional(),
		milestoneId: z.string().nullable().optional(),
		dueOn: DueOn.nullable().optional(),
		/** Its description (markdown): what the work is. The agent reads it as the instructions when work starts. */
		body: z.string().max(100_000).optional(),
		/**
		 * What it was made from, linked `started_from` (the Linked panel's "Started from"): an entity key, such as a
		 * repository at a branch or pull request (`repo:<id>@<id>:pr:12`) or a chat message. `title` names it there.
		 */
		from: z.object({ key: z.string().min(3).max(500), title: z.string().max(300).optional() }).optional(),
	})
	.meta({ id: "ItemCreate" });
export type ItemCreate = z.infer<typeof ItemCreate>;

export const ItemPatch = z
	.object({
		title: Title.optional(),
		kind: ItemKind.optional(),
		parentId: z.string().nullable().optional(),
		priority: ItemPriority.optional(),
		assigneeUserId: z.string().nullable().optional(),
		assigneeAgentId: z.string().nullable().optional(),
		milestoneId: z.string().nullable().optional(),
		dueOn: DueOn.nullable().optional(),
		/** The repositories its box works in (each mounted in the project); kept once its box is made. */
		repoIds: z.array(z.string().max(64)).max(20).optional(),
		/** Its whole label set: the org's labels or its project's. */
		labelIds: z.array(z.string().max(64)).max(20).optional(),
		/** A new version of its description (markdown); an empty text clears it. */
		body: z.string().max(100_000).optional(),
		/** The description version this edit started from: a newer one saved meanwhile answers 409 `description_conflict`. */
		bodyVersion: z.number().int().min(0).optional(),
	})
	.meta({ id: "ItemPatch" });
export type ItemPatch = z.infer<typeof ItemPatch>;

/** A person moves the item by hand (board, status menu): never starts or stops an agent (W 3.1). Null: derived again. */
export const ItemMove = z.object({ status: ItemStoredStatus.nullable() }).meta({ id: "ItemMove" });
export type ItemMove = z.infer<typeof ItemMove>;

/** To another project of the same org: a new number there; the old key keeps resolving. */
export const ItemMoveProject = z.object({ projectId: z.string() }).meta({ id: "ItemMoveProject" });
export type ItemMoveProject = z.infer<typeof ItemMoveProject>;

export const ItemRelationKind = z.enum(["blocks", "relates", "duplicates", "follows"]).meta({ id: "ItemRelationKind" });
export const ItemRelation = z
	.object({
		id: z.string(),
		fromItemId: z.string(),
		toItemId: z.string(),
		/** The other item's key, for a chip across projects. */
		toKey: z.string(),
		kind: ItemRelationKind,
		/** For `blocks`: the merge waits for the other item to be done. */
		gatesMerge: z.boolean(),
		createdAt: z.string(),
	})
	.meta({ id: "ItemRelation" });
export type ItemRelation = z.infer<typeof ItemRelation>;

/** A new relation from this item; `to` is an item id or key (`SHED-41`), also of another project of the org. */
export const ItemRelationCreate = z
	.object({ to: z.string().min(1).max(200), kind: ItemRelationKind, gatesMerge: z.boolean().optional() })
	.meta({ id: "ItemRelationCreate" });
export type ItemRelationCreate = z.infer<typeof ItemRelationCreate>;

/** An item's relations both ways: `outgoing` from it, `incoming` pointing at it (each with the other item's key). */
export const ItemRelationList = z
	.object({ outgoing: z.array(ItemRelation), incoming: z.array(ItemRelation.extend({ fromKey: z.string() })) })
	.meta({ id: "ItemRelationList" });
export type ItemRelationList = z.infer<typeof ItemRelationList>;
