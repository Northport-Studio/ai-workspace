/**
 * A workspace's feedback (docs/public/features/feedback-inbox.md): entries gathered from its hosted form, from the
 * API and, when an instance admin connects it, from Yard's own in-app feedback. Management shapes are for people who
 * can see the workspace; the `Public*` and `Submit*` shapes are what anyone may read about and send to a published form.
 */
import { z } from "zod";
import { BlockId } from "../canvas/model.ts";
import { FeedbackContext, FeedbackLink } from "./agent.ts";

export const FeedbackKind = z.enum(["feature", "bug", "other"]).meta({ id: "FeedbackKind" });
export type FeedbackKind = z.infer<typeof FeedbackKind>;
/** `in_progress`: a project made from it was started; it becomes `done` (and is archived) once that project is merged. */
export const FeedbackStatus = z.enum(["new", "seen", "in_progress", "done"]).meta({ id: "FeedbackStatus" });
export type FeedbackStatus = z.infer<typeof FeedbackStatus>;
/**
 * `form`: the hosted form. `api`: sent with an API key or to the form's address. `yard`: Yard's in-app feedback, connected
 * by an instance admin. `project`: a follow-up a project's report left open when the project was closed.
 */
export const FeedbackSource = z.enum(["form", "api", "yard", "project"]).meta({ id: "FeedbackSource" });
export type FeedbackSource = z.infer<typeof FeedbackSource>;
/** Whether the hosted form asks for an email address. */
export const FeedbackEmailField = z.enum(["off", "optional", "required"]).meta({ id: "FeedbackEmailField" });
export type FeedbackEmailField = z.infer<typeof FeedbackEmailField>;

/** The project a follow-up came from: by its title now, or as it was called when it closed once it was deleted (`removed`). */
export const FeedbackFrom = z.object({ id: z.string().nullable(), slug: z.string().nullable(), title: z.string(), removed: z.boolean() }).meta({ id: "FeedbackFrom" });
export type FeedbackFrom = z.infer<typeof FeedbackFrom>;

export const FEEDBACK_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;
const Slug = z.string().min(1).max(48).regex(FEEDBACK_SLUG_PATTERN, "Lowercase letters, digits and dashes");
const Text = (max: number) => z.string().trim().max(max);

export const FeedbackEntry = z
	.object({
		id: z.string(),
		source: FeedbackSource,
		kind: FeedbackKind,
		title: z.string(),
		body: z.string(),
		/** Who sent it, as they gave it (the form, the API) or as Yard knows them (in-app feedback). */
		name: z.string().nullable(),
		email: z.string().nullable(),
		/** The page it is about or was sent from. */
		page: z.string().nullable(),
		status: FeedbackStatus,
		/** Who marked it so, and when: a person, or the project made from it (`project`: started, then merged). Null while nobody has. */
		statusBy: z.object({ id: z.string().nullable(), name: z.string(), project: z.object({ id: z.string(), title: z.string() }).nullable() }).nullable(),
		statusAt: z.string().nullable(),
		/** Put away; null while it is in the inbox. */
		archivedAt: z.string().nullable(),
		/** In-app feedback only: the app version, window size, and for environment reports the runner. */
		context: FeedbackContext.nullable(),
		/** What was made from it: projects and prototype blocks, oldest first. */
		made: z.array(FeedbackLink),
		/** Follow-ups only (`source: project`): the project whose report named it. */
		from: FeedbackFrom.nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "FeedbackEntry" });
export type FeedbackEntry = z.infer<typeof FeedbackEntry>;

export const FeedbackEntryList = z.object({ entries: z.array(FeedbackEntry), inbox: z.number().int(), archived: z.number().int() }).meta({ id: "FeedbackEntryList" });

const entryFields = {
	kind: FeedbackKind.default("other"),
	/** Optional: the details stand in for it. A title and details both empty is refused (`feedback_empty`). */
	title: Text(140).default(""),
	body: Text(5000).default(""),
	name: Text(120).optional(),
	email: z.email().max(254).optional(),
	page: Text(300).optional(),
};

/** What `POST /v1/workspaces/{ws}/feedback` takes: an entry from your own product, sent with an API key. */
export const CreateFeedbackEntryBody = z.object(entryFields).meta({ id: "CreateFeedbackEntryBody" });
export type CreateFeedbackEntryBody = z.infer<typeof CreateFeedbackEntryBody>;

export const PatchFeedbackEntryBody = z
	.object({ status: FeedbackStatus.optional(), archived: z.boolean().optional() })
	.refine((body) => body.status !== undefined || body.archived !== undefined, { message: "Give a status, archived, or both." })
	.meta({ id: "PatchFeedbackEntryBody" });

/** What `PATCH /v1/workspaces/{ws}/feedback` takes: the same change for several entries of the workspace at once. */
export const BulkFeedbackEntriesBody = z
	.object({ ids: z.array(z.string().max(64)).min(1).max(500), status: FeedbackStatus.optional(), archived: z.boolean().optional() })
	.refine((body) => body.status !== undefined || body.archived !== undefined, { message: "Give a status, archived, or both." })
	.meta({ id: "BulkFeedbackEntriesBody" });
export type BulkFeedbackEntriesBody = z.infer<typeof BulkFeedbackEntriesBody>;
/**
 * What it answers: the entries as they are now and, when anything changed, `takeBack`: a token that takes exactly this
 * change back (`POST /v1/workspaces/{ws}/feedback/take-back`), for the same person, for ten minutes.
 */
export const BulkFeedbackEntriesResult = z.object({ entries: z.array(FeedbackEntry), takeBack: z.string().nullable().optional() }).meta({ id: "BulkFeedbackEntriesResult" });

/** What `PATCH /v1/feedback-entries/{id}` answers: the entry, and the token that takes this change back (null when it changed nothing). */
export const PatchedFeedbackEntry = FeedbackEntry.extend({ takeBack: z.string().nullable() }).meta({ id: "PatchedFeedbackEntry" });

/** What `POST /v1/workspaces/{ws}/feedback/take-back` takes: the token a change answered. */
export const TakeBackFeedbackBody = z.object({ token: z.string().min(1).max(200_000) }).meta({ id: "TakeBackFeedbackBody" });

/**
 * What `POST /v1/feedback-entries/{id}/links` takes, after something was made from the entry: a project of the
 * workspace (`id`), a prototype block (`id`, the tab it is on and what it is called), or a ticket: a task of the
 * workspace (`id`), made by the Tickets mod's action on the Feedback page.
 */
export const AddFeedbackLinkBody = z
	.discriminatedUnion("kind", [
		z.object({ kind: z.literal("project"), id: z.string().max(64) }),
		z.object({ kind: z.literal("task"), id: z.string().max(64) }),
		z.object({ kind: z.literal("prototype"), id: BlockId, sheetId: z.string().max(40).nullable().default(null), title: Text(140).default("") }),
	])
	.meta({ id: "AddFeedbackLinkBody" });
export type AddFeedbackLinkBody = z.infer<typeof AddFeedbackLinkBody>;

export const FeedbackForm = z
	.object({
		id: z.string(),
		slug: z.string(),
		title: z.string(),
		description: z.string().nullable(),
		published: z.boolean(),
		email: FeedbackEmailField,
		/** The hosted form: `<api>/feedback/<slug>`. */
		publicUrl: z.string(),
		/** Where the same form takes JSON without a key: `<api>/v1/feedback-forms/<slug>`. */
		submitUrl: z.string(),
	})
	.meta({ id: "FeedbackForm" });
export type FeedbackForm = z.infer<typeof FeedbackForm>;

/** The workspace's form (null until it is saved once) and whether Yard's in-app feedback arrives here. */
export const FeedbackSettings = z.object({ form: FeedbackForm.nullable(), yardConnected: z.boolean() }).meta({ id: "FeedbackSettings" });
export type FeedbackSettings = z.infer<typeof FeedbackSettings>;

/** Saving creates the form the first time; fields left out keep their value. */
export const SaveFeedbackFormBody = z
	.object({ title: Text(80).min(1).optional(), slug: Slug.optional(), description: Text(400).nullable().optional(), published: z.boolean().optional(), email: FeedbackEmailField.optional() })
	.meta({ id: "SaveFeedbackFormBody" });
export type SaveFeedbackFormBody = z.infer<typeof SaveFeedbackFormBody>;

export const PublicFeedbackForm = z.object({ slug: z.string(), title: z.string(), description: z.string().nullable(), email: FeedbackEmailField, url: z.string() }).meta({ id: "PublicFeedbackForm" });
export type PublicFeedbackForm = z.infer<typeof PublicFeedbackForm>;

/** What a published form takes from anyone. */
export const SubmitFeedbackBody = z.object(entryFields).meta({ id: "SubmitFeedbackBody" });
export type SubmitFeedbackBody = z.infer<typeof SubmitFeedbackBody>;

/** Where Yard's own in-app feedback also goes (instance admins): a workspace's feedback, or nowhere but the admin inbox. */
export const FeedbackConnection = z
	.object({ workspace: z.object({ id: z.string(), name: z.string(), slug: z.string(), orgSlug: z.string() }).nullable() })
	.meta({ id: "FeedbackConnection" });
export type FeedbackConnection = z.infer<typeof FeedbackConnection>;
export const SetFeedbackConnectionBody = z.object({ workspaceId: z.string().max(64).nullable() }).meta({ id: "SetFeedbackConnectionBody" });

/**
 * "Also send feedback to the Yard team" (instance admins, Admin › Feedback): a self-hosted install forwards its in-app
 * feedback to the official Yard's feedback form. Off by default; `official` is true on the official Yard itself,
 * where the setting is not offered (its admins are the Yard team).
 */
export const FeedbackToYard = z
	.object({ on: z.boolean(), submitUrl: z.string(), defaultSubmitUrl: z.string(), official: z.boolean(), delivery: z.object({ pending: z.number(), error: z.string().nullable() }).optional() })
	.meta({ id: "FeedbackToYard" });
export type FeedbackToYard = z.infer<typeof FeedbackToYard>;
/** `submitUrl` null goes back to the official form; left out, it stays. */
export const SetFeedbackToYardBody = z.object({ on: z.boolean(), submitUrl: z.string().max(500).nullable().optional() }).meta({ id: "SetFeedbackToYardBody" });
export type SetFeedbackToYardBody = z.infer<typeof SetFeedbackToYardBody>;

/** Where this server's in-app feedback goes, for anyone signed in (Settings, the feedback dialog). */
export const FeedbackDestination = z
	.object({
		/** The official Yard: feedback reaches the Yard team directly. */
		official: z.boolean(),
		/** A self-hosted server's admins also forward it to the Yard team. */
		yardTeam: z.boolean(),
	})
	.meta({ id: "FeedbackDestination" });
export type FeedbackDestination = z.infer<typeof FeedbackDestination>;
