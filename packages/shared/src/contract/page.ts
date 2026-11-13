import { z } from "zod";
import { CommentAttachmentDto } from "./comment.ts";

/** Who can open a page's link (docs/public/features/pages.md): nobody but the project, the workspace, or the workspace and the people added. */
export const PageVisibility = z.enum(["project", "workspace", "people"]).meta({ id: "PageVisibility" });
export type PageVisibility = z.infer<typeof PageVisibility>;

const Sha = z.string().regex(/^[0-9a-f]{7,64}$/);
const PagePath = z
	.string()
	.min(7)
	.max(512)
	.regex(/^pages\/[^\0]+\.(html?|md)$/i);

const VersionFields = {
	n: z.number().int(),
	sha: z.string(),
	message: z.string(),
	author: z.string(),
	date: z.string(),
};
/** One version of a page: a commit of the project's history that changed its file. `n` counts from 1, the oldest. */
export const PageVersion = z.object(VersionFields).meta({ id: "PageVersion" });
/** A version or none (inline: a named schema made nullable would make every use of it nullable). */
const MaybeVersion = z.object(VersionFields).nullable();
export type PageVersion = z.infer<typeof PageVersion>;

/** A page of a project, as the Pages tab lists it. `id` is null until it was shared or commented on. */
export const Page = z
	.object({
		id: z.string().nullable(),
		path: z.string(),
		title: z.string(),
		format: z.enum(["html", "markdown"]),
		size: z.number().int(),
		/** When its file last changed on disk. */
		updatedAt: z.string(),
		/** Its latest version; null before the first was kept. */
		latest: MaybeVersion,
		comments: z.object({ open: z.number().int(), resolved: z.number().int() }),
		visibility: PageVisibility,
		/** The version its link shows; null: always the latest. */
		pinned: MaybeVersion,
		/** Its private link (`<web>/p/<id>`); null while it is "Only this project". */
		link: z.string().nullable(),
	})
	.meta({ id: "Page" });
export type Page = z.infer<typeof Page>;

export const PageList = z
	.object({
		pages: z.array(Page),
		/** False when this Yard has no preview domain: pages are listed but cannot be shown. */
		hostEnabled: z.boolean(),
		/** False when the project's runner is away: the list is what Yard knew last (shared and commented pages only). */
		runnerOnline: z.boolean(),
	})
	.meta({ id: "PageList" });
export type PageList = z.infer<typeof PageList>;

export const PageVersions = z.object({ versions: z.array(PageVersion) }).meta({ id: "PageVersions" });
export type PageVersions = z.infer<typeof PageVersions>;

export const PagePathQuery = z.object({ path: PagePath });
export const RestorePageBody = z.object({ path: PagePath, sha: Sha }).meta({ id: "RestorePageBody" });
export const OpenPageBody = z.object({ path: PagePath, sha: Sha.nullable().optional() }).meta({ id: "OpenPageBody" });

/** Opens a page in a frame or a tab: `redirect` signs the browser in to the pages host and lands on `url`. */
export const PageOpen = z
	.object({
		url: z.string(),
		redirect: z.string(),
		expiresAt: z.string(),
	})
	.meta({ id: "PageOpen" });
export type PageOpen = z.infer<typeof PageOpen>;

export const PageMemberDto = z.object({ id: z.string(), name: z.string(), email: z.string() }).meta({ id: "PageMember" });
export type PageMemberDto = z.infer<typeof PageMemberDto>;

/** How a page is shared now, for the Share dialog: its link, who can open it, which version, the people added, and how many people the workspace has. */
export const PageShare = z
	.object({
		page: Page,
		members: z.array(PageMemberDto),
		workspacePeople: z.number().int(),
		canEdit: z.boolean(),
	})
	.meta({ id: "PageShare" });
export type PageShare = z.infer<typeof PageShare>;

export const SharePageBody = z
	.object({
		path: PagePath,
		visibility: PageVisibility,
		pinnedSha: Sha.nullable().default(null),
		/** People of the organization, for `people`. */
		members: z.array(z.string().max(64)).max(100).default([]),
	})
	.meta({ id: "SharePageBody" });

/** A page reached by its link (`/p/<id>`). */
export const SharedPage = z
	.object({
		id: z.string(),
		path: z.string(),
		title: z.string(),
		format: z.enum(["html", "markdown"]),
		project: z.object({ id: z.string(), slug: z.string(), name: z.string() }),
		workspace: z.object({ id: z.string(), slug: z.string(), name: z.string(), orgSlug: z.string() }),
		/** The version the link shows; null: always the latest. */
		pinned: MaybeVersion,
		/** `workspace`: the visitor can see the workspace (and its project); `member`: only this page. */
		via: z.enum(["workspace", "member"]),
	})
	.meta({ id: "SharedPage" });
export type SharedPage = z.infer<typeof SharedPage>;

/** A comment started on a page reached by its link (people added to it may comment without the workspace). */
export const StartPageThreadBody = z
	.object({
		x: z.number().min(0).max(1),
		y: z.number().min(0).max(1),
		selector: z.string().max(500).optional(),
		quote: z.string().max(300).optional(),
		sha: Sha.nullable().default(null),
		body: z.string().trim().max(8000).default(""),
		attachments: z.array(CommentAttachmentDto).max(10).default([]),
	})
	.refine((v) => v.body.length > 0 || v.attachments.length > 0, "a comment needs words or an attachment")
	.meta({ id: "StartPageThreadBody" });
