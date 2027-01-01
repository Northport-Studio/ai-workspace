/**
 * The Inbox app (sub-plan W 3.3, steps W27/W30): threads from agents, mentions, reviews, CI, automations and client
 * mail, each person's copy (read, archived, snoozed, filed), the mail inside a thread, and the sources, rules and
 * folders that feed it. Kept apart from `InboxItem`/`Inbox` in `conversation.ts` (the old people-messages inbox).
 */
import { z } from "zod";

export const InboxSourceKind = z.enum(["agent", "mention", "comment", "review", "ci", "automation", "mail", "proposal", "conflict", "follow", "system"]).meta({ id: "InboxThreadSource" });
export type InboxSourceKind = z.infer<typeof InboxSourceKind>;
export const InboxStatus = z.enum(["new", "waiting_us", "waiting_client", "done"]).meta({ id: "InboxStatus" });
export type InboxStatus = z.infer<typeof InboxStatus>;
export const InboxAudience = z.enum(["person", "project", "org"]).meta({ id: "InboxAudience" });
export const InboxReason = z.enum(["owner", "mentioned", "assigned", "subscribed", "rule", "recipient"]).meta({ id: "InboxReason" });
export type InboxReason = z.infer<typeof InboxReason>;

export const InboxOffer = z
	.object({
		id: z.string(),
		kind: z.enum(["approve_diff", "answer", "confirm_proposal", "retry", "open"]),
		label: z.string(),
		/** For `answer`: the choices. */
		options: z.array(z.string()).optional(),
		ref: z.string().optional(),
		doneAt: z.string().nullable().optional(),
		doneBy: z.string().nullable().optional(),
		result: z.string().nullable().optional(),
	})
	.meta({ id: "InboxOffer" });
export type InboxOffer = z.infer<typeof InboxOffer>;

/** Until a time, or until something happens. */
export const SnoozeCondition = z
	.discriminatedUnion("kind", [
		z.object({ kind: z.literal("item_done"), itemId: z.string() }),
		z.object({ kind: z.literal("run_passed"), runId: z.string().optional(), itemId: z.string().optional() }),
		z.object({ kind: z.literal("reply_from"), userId: z.string().optional(), address: z.string().optional() }),
	])
	.meta({ id: "SnoozeCondition" });
export type SnoozeCondition = z.infer<typeof SnoozeCondition>;

export const Snooze = z
	.object({ until: z.iso.datetime({ offset: true }).nullable().optional(), condition: SnoozeCondition.nullable().optional() })
	.refine((s) => !!s.until || !!s.condition, { message: "until or condition" })
	.meta({ id: "Snooze" });
export type Snooze = z.infer<typeof Snooze>;

/** The caller's copy of a thread. */
export const InboxEntry = z
	.object({
		readAt: z.string().nullable(),
		archivedAt: z.string().nullable(),
		folderId: z.string().nullable(),
		snoozedUntil: z.string().nullable(),
		snoozeCondition: SnoozeCondition.nullable(),
		reason: InboxReason,
	})
	.meta({ id: "InboxEntry" });
export type InboxEntry = z.infer<typeof InboxEntry>;

/** The run of the item a thread is about (wave 18): "#1192 gpu-box", how far along, and the diff it made. */
export const InboxRun = z
	.object({
		id: z.string(),
		number: z.number().int(),
		status: z.string(),
		machine: z.string().nullable(),
		/** 0–100 while it runs (from the progress file, else the plan); null otherwise. */
		progress: z.number().int().min(0).max(100).nullable(),
		/** "Running tests · 3 of 5" while it runs. */
		step: z.string().nullable(),
		additions: z.number().int(),
		deletions: z.number().int(),
		/** Files the diff touches ("3 files"); 0 until a runner of 0.74.1 or later measures it. */
		files: z.number().int().default(0),
	})
	.meta({ id: "InboxRun" });
export type InboxRun = z.infer<typeof InboxRun>;

export const InboxThread = z
	.object({
		id: z.string(),
		orgId: z.string(),
		projectId: z.string().nullable(),
		source: InboxSourceKind,
		sourceRef: z.string().nullable(),
		subject: z.string(),
		preview: z.string(),
		status: InboxStatus,
		ownerId: z.string().nullable(),
		aboutItemId: z.string().nullable(),
		replyDueAt: z.string().nullable(),
		audience: InboxAudience,
		offers: z.array(InboxOffer),
		links: z.array(z.string()),
		labels: z.array(z.string()),
		conversationId: z.string().nullable(),
		lastActivityAt: z.string(),
		settledAt: z.string().nullable(),
		createdAt: z.string(),
		/** Null when the caller has no copy (they see it through the project or org). */
		entry: InboxEntry.nullable(),
		/** The latest run of the item it is about, in lists; absent elsewhere. */
		run: InboxRun.nullable().optional(),
	})
	.meta({ id: "InboxThread" });
export type InboxThread = z.infer<typeof InboxThread>;

export const MailAttachment = z
	.object({ name: z.string(), size: z.number().int(), type: z.string(), path: z.string().nullable(), stored: z.boolean(), linkedItemId: z.string().nullable().optional() })
	.meta({ id: "MailAttachment" });

export const InboxMessage = z
	.object({
		id: z.string(),
		threadId: z.string(),
		kind: z.enum(["mail_in", "mail_out", "event"]),
		fromAddr: z.string().nullable(),
		fromName: z.string().nullable(),
		toAddrs: z.array(z.string()),
		ccAddrs: z.array(z.string()),
		subject: z.string().nullable(),
		messageId: z.string().nullable(),
		inReplyTo: z.string().nullable(),
		bodyText: z.string(),
		/** Sanitised on arrival: no scripts, no remote images. */
		bodyHtml: z.string().nullable(),
		attachments: z.array(MailAttachment),
		event: z.record(z.string(), z.unknown()).nullable(),
		scheduledSendAt: z.string().nullable(),
		sentAt: z.string().nullable(),
		authorId: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "InboxMessage" });
export type InboxMessage = z.infer<typeof InboxMessage>;

export const InboxThreadDetail = z.object({ thread: InboxThread, messages: z.array(InboxMessage) }).meta({ id: "InboxThreadDetail" });
export type InboxThreadDetail = z.infer<typeof InboxThreadDetail>;

/** `view`: inbox (default: not archived, not snoozed), unread, archived, snoozed, waiting-us, waiting-client, all. */
export const InboxQuery = z
	.object({
		view: z.enum(["inbox", "unread", "archived", "snoozed", "waiting-us", "waiting-client", "all", "sent"]).default("inbox"),
		/** Filter tokens: `source:mail`, `project:<id>`, `status:new`, `owner:me`, `folder:<id>`, free text. */
		q: z.string().max(500).optional(),
		folder: z.string().optional(),
		cursor: z.string().optional(),
		limit: z.coerce.number().int().min(1).max(200).default(50),
	})
	.meta({ id: "InboxQuery" });
export type InboxQuery = z.infer<typeof InboxQuery>;

export const InboxList = z
	.object({ threads: z.array(InboxThread), unread: z.number().int(), nextCursor: z.string().nullable(), invalid: z.array(z.string()) })
	.meta({ id: "InboxList" });
export type InboxList = z.infer<typeof InboxList>;

export const InboxThreadPatch = z
	.object({
		status: InboxStatus.optional(),
		ownerId: z.string().nullable().optional(),
		replyDueAt: z.iso.datetime({ offset: true }).nullable().optional(),
		aboutItemId: z.string().nullable().optional(),
		projectId: z.string().nullable().optional(),
		labels: z.array(z.string().max(40)).max(20).optional(),
	})
	.meta({ id: "InboxThreadPatch" });
export type InboxThreadPatch = z.infer<typeof InboxThreadPatch>;

export const InboxFolderTarget = z.object({ folderId: z.string().nullable() }).meta({ id: "InboxFolderTarget" });

export const InboxBulk = z
	.object({
		threadIds: z.array(z.string()).min(1).max(500),
		action: z.enum(["read", "unread", "archive", "unarchive", "snooze", "unsnooze", "folder", "delete", "status"]),
		snooze: Snooze.optional(),
		folderId: z.string().nullable().optional(),
		status: InboxStatus.optional(),
	})
	.meta({ id: "InboxBulk" });
export type InboxBulk = z.infer<typeof InboxBulk>;

export const InboxBulkResult = z.object({ changed: z.number().int(), skipped: z.array(z.string()) }).meta({ id: "InboxBulkResult" });

export const InboxOfferAction = z.object({ answer: z.string().max(4000).optional() }).meta({ id: "InboxOfferAction" });
export const InboxOfferResult = z.object({ thread: InboxThread, offer: InboxOffer }).meta({ id: "InboxOfferResult" });

/** "Reply tomorrow 08:00", "Send build when green". */
export const ScheduledSend = z
	.object({ at: z.iso.datetime({ offset: true }).nullable().optional(), condition: z.object({ kind: z.literal("run_passed"), runId: z.string().optional(), itemId: z.string().optional() }).nullable().optional() })
	.meta({ id: "ScheduledSend" });
export type ScheduledSend = z.infer<typeof ScheduledSend>;

export const InboxReply = z
	.object({
		body: z.string().trim().min(1).max(100_000),
		/** Defaults to the last sender. */
		to: z.array(z.email()).max(50).optional(),
		cc: z.array(z.email()).max(50).optional(),
		schedule: ScheduledSend.optional(),
		/** Sets the thread's status after sending; default `waiting_client`. */
		status: InboxStatus.optional(),
	})
	.meta({ id: "InboxReply" });
export type InboxReply = z.infer<typeof InboxReply>;

export const InboxItemFromThread = z
	.object({ projectId: z.string().optional(), title: z.string().trim().min(1).max(300).optional() })
	.meta({ id: "InboxItemFromThread" });
export const InboxItemCreated = z.object({ itemId: z.string(), key: z.string(), thread: InboxThread }).meta({ id: "InboxItemCreated" });

export const InboxLinks = z.object({ add: z.array(z.string().max(400)).max(50).default([]), remove: z.array(z.string().max(400)).max(50).default([]) }).meta({ id: "InboxLinks" });

// ---- Sources, rules, folders (W30) ----

export const InboxSource = z
	.object({
		id: z.string(),
		orgId: z.string(),
		kind: z.enum(["mail", "github_reviews", "ci", "automation"]),
		name: z.string(),
		address: z.string().nullable(),
		projectId: z.string().nullable(),
		enabled: z.boolean(),
		/** The webhook path with its token: only in the answer that made or rotated it. */
		hookUrl: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "InboxSource" });
export type InboxSource = z.infer<typeof InboxSource>;

export const InboxSourceCreate = z
	.object({
		kind: z.enum(["mail", "github_reviews", "ci", "automation"]).default("mail"),
		name: z.string().trim().min(1).max(80),
		/** For mail: the local part (`support` → `support@<INBOUND_MAIL_DOMAIN>`), or a full forwarding address. */
		address: z.string().trim().min(1).max(200).optional(),
		projectId: z.string().nullable().optional(),
	})
	.meta({ id: "InboxSourceCreate" });
export type InboxSourceCreate = z.infer<typeof InboxSourceCreate>;

export const InboxSourcePatch = z
	.object({ name: z.string().trim().min(1).max(80).optional(), projectId: z.string().nullable().optional(), enabled: z.boolean().optional(), rotateToken: z.boolean().optional() })
	.meta({ id: "InboxSourcePatch" });
export type InboxSourcePatch = z.infer<typeof InboxSourcePatch>;

export const InboxSourceList = z.object({ sources: z.array(InboxSource), domain: z.string().nullable() }).meta({ id: "InboxSourceList" });

export const InboxRuleMatch = z
	.object({
		senderDomain: z.string().max(200).optional(),
		sender: z.string().max(200).optional(),
		to: z.string().max(200).optional(),
		source: InboxSourceKind.optional(),
		projectId: z.string().optional(),
		subjectContains: z.string().max(200).optional(),
		hasAttachment: z.boolean().optional(),
	})
	.meta({ id: "InboxRuleMatch" });
export type InboxRuleMatch = z.infer<typeof InboxRuleMatch>;

export const InboxRuleActions = z
	.object({
		fileIntoProject: z.string().optional(),
		owner: z.string().optional(),
		folder: z.string().optional(),
		label: z.string().max(40).optional(),
		replyDueHours: z.number().int().min(1).max(24 * 60).optional(),
		markRead: z.boolean().optional(),
		skipInbox: z.boolean().optional(),
		email: z.email().optional(),
	})
	.meta({ id: "InboxRuleActions" });
export type InboxRuleActions = z.infer<typeof InboxRuleActions>;

export const InboxRule = z
	.object({ id: z.string(), orgId: z.string(), name: z.string(), position: z.number().int(), match: InboxRuleMatch, actions: InboxRuleActions, enabled: z.boolean(), createdAt: z.string() })
	.meta({ id: "InboxRule" });
export type InboxRule = z.infer<typeof InboxRule>;

export const InboxRuleCreate = z
	.object({ name: z.string().trim().max(80).default(""), match: InboxRuleMatch, actions: InboxRuleActions, enabled: z.boolean().default(true), position: z.number().int().min(0).optional() })
	.meta({ id: "InboxRuleCreate" });
export type InboxRuleCreate = z.infer<typeof InboxRuleCreate>;

export const InboxRulePatch = z
	.object({ name: z.string().trim().max(80).optional(), match: InboxRuleMatch.optional(), actions: InboxRuleActions.optional(), enabled: z.boolean().optional(), position: z.number().int().min(0).optional() })
	.meta({ id: "InboxRulePatch" });

export const InboxRuleList = z.object({ rules: z.array(InboxRule) }).meta({ id: "InboxRuleList" });

/** Which rules a sample message would meet, and what they would do. */
export const InboxRuleTest = z
	.object({
		orgId: z.string(),
		sample: z.object({ from: z.string().max(200), to: z.string().max(200).optional(), subject: z.string().max(500).default(""), source: InboxSourceKind.default("mail"), hasAttachment: z.boolean().default(false), projectId: z.string().optional() }),
		/** Test these rules instead of the saved ones. */
		rules: z.array(InboxRuleCreate).max(100).optional(),
	})
	.meta({ id: "InboxRuleTest" });
export type InboxRuleTest = z.infer<typeof InboxRuleTest>;

export const InboxRuleTestResult = z
	.object({ matched: z.array(z.object({ id: z.string().nullable(), name: z.string(), position: z.number().int() })), actions: InboxRuleActions })
	.meta({ id: "InboxRuleTestResult" });

export const InboxFolder = z.object({ id: z.string(), orgId: z.string(), userId: z.string().nullable(), name: z.string(), position: z.number().int(), shared: z.boolean() }).meta({ id: "InboxFolder" });
export type InboxFolder = z.infer<typeof InboxFolder>;
export const InboxFolderCreate = z.object({ name: z.string().trim().min(1).max(60), shared: z.boolean().default(false) }).meta({ id: "InboxFolderCreate" });
export const InboxFolderList = z.object({ folders: z.array(InboxFolder) }).meta({ id: "InboxFolderList" });
export const InboxFolderPatch = z.object({ name: z.string().trim().min(1).max(60).optional(), position: z.number().int().min(0).optional() }).meta({ id: "InboxFolderPatch" });
export type InboxFolderPatch = z.infer<typeof InboxFolderPatch>;

/** Run rules (the saved ones, or a draft) over the org's recent threads: which threads each would catch. */
export const InboxRulePreview = z
	.object({ orgId: z.string(), rules: z.array(InboxRuleCreate).max(100).optional(), limit: z.number().int().min(1).max(200).default(50) })
	.meta({ id: "InboxRulePreview" });
export type InboxRulePreview = z.infer<typeof InboxRulePreview>;

export const InboxRulePreviewMatch = z
	.object({ threadId: z.string(), subject: z.string(), from: z.string(), source: InboxSourceKind, lastActivityAt: z.string(), rules: z.array(z.object({ id: z.string().nullable(), name: z.string(), position: z.number().int() })), actions: InboxRuleActions })
	.meta({ id: "InboxRulePreviewMatch" });
export type InboxRulePreviewMatch = z.infer<typeof InboxRulePreviewMatch>;

export const InboxRulePreviewResult = z.object({ scanned: z.number().int(), matches: z.array(InboxRulePreviewMatch) }).meta({ id: "InboxRulePreviewResult" });
export type InboxRulePreviewResult = z.infer<typeof InboxRulePreviewResult>;

/** The thread's internal chat (a conversation of kind `inbox`, made on first use). */
export const InboxChat = z.object({ conversationId: z.string(), threadId: z.string() }).meta({ id: "InboxChat" });
export type InboxChat = z.infer<typeof InboxChat>;
