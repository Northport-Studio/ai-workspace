import { z } from "zod";

/** A doc's live view-only link (docs/public/features/sharing-and-roles.md → Share a doc outside the organization). */
export const DocShare = z
	.object({
		/** The link itself; null for people who may not manage it (they only learn that the doc is shared). */
		url: z.string().nullable(),
		createdAt: z.string(),
		createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		viewCount: z.number().int(),
		lastViewedAt: z.string().nullable(),
	})
	.meta({ id: "DocShare" });
export type DocShare = z.infer<typeof DocShare>;

/** What the Share dialog needs: the link if there is one, whether the caller may change it, and whether links are on. */
export const DocShareState = z
	.object({
		share: DocShare.nullable(),
		canManage: z.boolean(),
		/** The organization allows public links to docs (an admin can turn them off). */
		allowed: z.boolean(),
	})
	.meta({ id: "DocShareState" });
export type DocShareState = z.infer<typeof DocShareState>;

/** The docs of a workspace that have a live link, for the globe on their rows. */
export const SharedDocs = z.object({ docIds: z.array(z.string()) }).meta({ id: "SharedDocs" });

/** How many live links an organization has, for the warning before an admin turns them off. */
export const OrgDocShares = z.object({ live: z.number().int() }).meta({ id: "OrgDocShares" });
