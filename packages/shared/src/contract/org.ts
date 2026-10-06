import { z } from "zod";
import { OrgRole, WorkspaceRole } from "../roles.ts";
import { Email } from "./auth.ts";

export const OrgSlug = z
	.string()
	.trim()
	.toLowerCase()
	.regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, "Use lowercase letters, numbers and dashes");

export const RetentionDays = z.union([z.literal(0), z.literal(3), z.literal(7), z.literal(14), z.literal(30), z.literal(90), z.literal(365)]);

/** `example.com`: an email domain, lowercased, without the `@`. */
export const EmailDomain = z
	.string()
	.trim()
	.toLowerCase()
	.transform((v) => v.replace(/^@/, ""))
	.pipe(z.string().regex(/^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, "Enter a domain like example.com"));

export const Org = z
	.object({
		id: z.string(),
		slug: z.string(),
		name: z.string(),
		plan: z.string(),
		/** 0 keeps files forever. */
		retentionDays: z.number().int(),
		defaultAgent: z.string().nullable(),
		defaultModel: z.string().nullable(),
		defaultEffort: z.string().nullable(),
		/** Only addresses at these domains may join through invites and invite links. Empty: anyone invited. */
		allowedEmailDomains: z.array(z.string()),
		/** Private content: workspaces only on private runners, and content goes between browsers and the runner, never through Yard. */
		privateContent: z.boolean(),
		role: OrgRole,
		memberCount: z.number().int(),
		createdAt: z.string(),
	})
	.meta({ id: "Org" });
export type Org = z.infer<typeof Org>;

export const CreateOrgBody = z.object({ name: z.string().trim().min(1).max(60), slug: OrgSlug.optional() }).meta({ id: "CreateOrgBody" });

export const UpdateOrgBody = z
	.object({
		name: z.string().trim().min(1).max(60),
		slug: OrgSlug,
		retentionDays: RetentionDays,
		defaultAgent: z.string().max(40).nullable(),
		defaultModel: z.string().max(80).nullable(),
		defaultEffort: z.string().max(20).nullable(),
		allowedEmailDomains: z.array(EmailDomain).max(20),
	})
	.partial()
	.meta({ id: "UpdateOrgBody" });

/** Turns private content on or off (`PUT /orgs/{org}/private`). */
export const SetPrivateContentBody = z.object({ enabled: z.boolean() }).meta({ id: "SetPrivateContentBody" });

/**
 * Whether private content can be turned on, and if not why: the first thing in the way. `ready` lists the runners that
 * qualify (private, pinned, with a verified direct address).
 */
export const PrivateContentCheck = z
	.object({
		ok: z.boolean(),
		reason: z.enum(["no_private_runner", "runner_unpinned", "runner_no_direct", "platform_bucket", "github_app_missing", "workspace_not_private"]).nullable(),
		message: z.string().nullable(),
		ready: z.array(z.string()),
	})
	.meta({ id: "PrivateContentCheck" });
export type PrivateContentCheck = z.infer<typeof PrivateContentCheck>;

export const Member = z
	.object({
		userId: z.string(),
		name: z.string(),
		email: z.string(),
		role: OrgRole,
		joinedAt: z.string(),
	})
	.meta({ id: "Member" });
export type Member = z.infer<typeof Member>;

export const UpdateMemberBody = z.object({ role: OrgRole }).meta({ id: "UpdateMemberBody" });

export const Invite = z
	.object({
		id: z.string(),
		/** Null for a shareable link invite. */
		email: z.string().nullable(),
		role: OrgRole,
		workspaceId: z.string().nullable(),
		workspaceRole: WorkspaceRole.nullable(),
		maxUses: z.number().int().nullable(),
		uses: z.number().int(),
		expiresAt: z.string(),
		createdAt: z.string(),
		invitedBy: z.string(),
	})
	.meta({ id: "Invite" });
export type Invite = z.infer<typeof Invite>;

export const CreateInviteBody = z
	.object({
		/** Omit to create a link anyone with it can use. */
		email: Email.optional(),
		role: z.enum(["admin", "member"]).default("member"),
		maxUses: z.number().int().min(1).max(500).optional(),
	})
	.meta({ id: "CreateInviteBody" });

export const CreatedInvite = z
	.object({
		invite: Invite,
		/** Shown once: the token is only stored hashed. */
		url: z.string(),
	})
	.meta({ id: "CreatedInvite" });

export const InvitePreview = z
	.object({
		orgName: z.string(),
		orgSlug: z.string(),
		role: OrgRole,
		email: z.string().nullable(),
		invitedBy: z.string(),
		workspaceName: z.string().nullable(),
	})
	.meta({ id: "InvitePreview" });
export type InvitePreview = z.infer<typeof InvitePreview>;

export const AcceptedInvite = z.object({ org: z.object({ id: z.string(), slug: z.string(), name: z.string() }), workspaceId: z.string().nullable() }).meta({ id: "AcceptedInvite" });

export const StorageProvider = z.enum(["r2", "s3", "gcs", "s3c"]);

/** A bucket workspace files can live in. Connection details are only shown to whoever manages it. */
export const StorageBucket = z
	.object({
		id: z.string(),
		scope: z.enum(["instance", "org"]),
		name: z.string(),
		provider: StorageProvider,
		isDefault: z.boolean(),
		acceptsNew: z.boolean(),
		/** `env`: legacy, never returned after boot (S3_* is account content only). */
		source: z.enum(["env", "legacy", "added"]),
		endpoint: z.string().nullable(),
		region: z.string().nullable(),
		bucket: z.string().nullable(),
		accessKeyId: z.string().nullable(),
		hasSecret: z.boolean(),
		/** How many workspaces are pinned to it (null when the caller does not manage it). */
		workspaces: z.number().int().nullable(),
	})
	.meta({ id: "StorageBucket" });
export type StorageBucket = z.infer<typeof StorageBucket>;

export const CreateStorageBucketBody = z
	.object({
		name: z.string().trim().min(1).max(60),
		provider: StorageProvider,
		endpoint: z.string().trim().max(300).optional(),
		region: z.string().trim().max(60).optional(),
		bucket: z.string().trim().min(3).max(63),
		accessKeyId: z.string().trim().min(1).max(200),
		secretAccessKey: z.string().min(1).max(500),
		isDefault: z.boolean().default(false),
		acceptsNew: z.boolean().default(true),
	})
	.meta({ id: "CreateStorageBucketBody" });

export const UpdateStorageBucketBody = z
	.object({ name: z.string().trim().min(1).max(60), isDefault: z.boolean(), acceptsNew: z.boolean(), accessKeyId: z.string().trim().min(1).max(200), secretAccessKey: z.string().min(1).max(500) })
	.partial()
	.meta({ id: "UpdateStorageBucketBody" });

export const WorkspaceStorage = z
	.object({
		bucket: StorageBucket.nullable(),
		/** The last move to another bucket, if any. */
		migration: z
			.object({ state: z.enum(["copying", "catchup", "done", "failed"]), toBucketId: z.string(), copied: z.number().int(), total: z.number().int(), error: z.string().nullable(), startedAt: z.string(), finishedAt: z.string().nullable() })
			.nullable(),
		/** Buckets it could move to. */
		choices: z.array(StorageBucket),
	})
	.meta({ id: "WorkspaceStorage" });
