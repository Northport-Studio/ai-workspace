/**
 * Status pages, incidents, maintenance, subscribers and AI-drafted postmortems
 * (docs/public/features/status-pages.md). Management shapes are for people
 * who can see the page's workspace; the `Public*` shapes are what anyone may
 * read about a published page, and carry nothing about the monitors behind it
 * beyond the component's name.
 */
import { z } from "zod";

export const ComponentState = z.enum(["operational", "degraded", "down", "maintenance", "unknown"]).meta({ id: "ComponentState" });
export const DayState = z.enum(["operational", "degraded", "down", "maintenance", "nodata"]).meta({ id: "StatusDayState" });
export const IncidentStatus = z.enum(["investigating", "identified", "monitoring", "resolved"]).meta({ id: "IncidentStatus" });
export type IncidentStatus = z.infer<typeof IncidentStatus>;
export const IncidentImpact = z.enum(["none", "minor", "major", "critical"]).meta({ id: "IncidentImpact" });
export type IncidentImpact = z.infer<typeof IncidentImpact>;
export const AutoIncidentMode = z.enum(["off", "draft", "publish"]).meta({ id: "AutoIncidentMode" });

const Slug = z
	.string()
	.min(1)
	.max(48)
	.regex(/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/, "Lowercase letters, digits and dashes");
const Ids = z.array(z.string().max(64)).max(100);
const Text = (max: number) => z.string().trim().max(max);

// ---------------------------------------------------------------------------
// Pages and components
// ---------------------------------------------------------------------------

export const StatusComponent = z
	.object({
		id: z.string(),
		pageId: z.string(),
		name: z.string(),
		description: z.string().nullable(),
		position: z.number().int(),
		flowIds: z.array(z.string()),
		cronIds: z.array(z.string()),
		/** Automations (object ids) whose `health` block it shows (A63). */
		automationIds: z.array(z.string()),
		/** What the public page shows for it now. */
		state: ComponentState,
		createdAt: z.string(),
	})
	.meta({ id: "StatusComponent" });
export type StatusComponent = z.infer<typeof StatusComponent>;

export const StatusPage = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		slug: z.string(),
		title: z.string(),
		description: z.string().nullable(),
		published: z.boolean(),
		subscriptionsEnabled: z.boolean(),
		autoIncidentMode: AutoIncidentMode,
		/** `<PUBLIC_API_URL>/status/<slug>`: where the page is read, and what emails, the feed and the badge link to. */
		publicUrl: z.string(),
		components: z.array(StatusComponent),
		/** The worst of what its components collect (`statusPageHealth`), and the message under it: null when all is up. */
		health: z.enum(["up", "degraded", "down", "unknown"]),
		message: z.string().nullable(),
		/** Confirmed subscribers. */
		subscribers: z.number().int(),
		openIncidents: z.number().int(),
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "StatusPage" });
export type StatusPage = z.infer<typeof StatusPage>;

export const StatusPageList = z.object({ pages: z.array(StatusPage) }).meta({ id: "StatusPageList" });

export const CreateStatusPageBody = z
	.object({
		title: Text(120).min(1),
		/** Made from the title when left out. Unique across the instance. */
		slug: Slug.optional(),
		description: Text(2000).nullable().optional(),
		published: z.boolean().optional(),
		subscriptionsEnabled: z.boolean().optional(),
		autoIncidentMode: AutoIncidentMode.optional(),
	})
	.meta({ id: "CreateStatusPageBody" });
export type CreateStatusPageBody = z.infer<typeof CreateStatusPageBody>;

export const PatchStatusPageBody = z
	.object({
		title: Text(120).min(1).optional(),
		slug: Slug.optional(),
		description: Text(2000).nullable().optional(),
		published: z.boolean().optional(),
		subscriptionsEnabled: z.boolean().optional(),
		autoIncidentMode: AutoIncidentMode.optional(),
	})
	.meta({ id: "PatchStatusPageBody" });
export type PatchStatusPageBody = z.infer<typeof PatchStatusPageBody>;

export const CreateStatusComponentBody = z
	.object({
		name: Text(120).min(1),
		description: Text(500).nullable().optional(),
		position: z.number().int().min(0).max(10_000).optional(),
		/** Flows and cron monitors of the page's own workspace. */
		flowIds: Ids.optional(),
		cronIds: Ids.optional(),
		/** Automations of the page's own project with a `health` block, or heartbeats (object ids). */
		automationIds: Ids.optional(),
	})
	.meta({ id: "CreateStatusComponentBody" });
export type CreateStatusComponentBody = z.infer<typeof CreateStatusComponentBody>;

export const PatchStatusComponentBody = CreateStatusComponentBody.partial().meta({ id: "PatchStatusComponentBody" });
export type PatchStatusComponentBody = z.infer<typeof PatchStatusComponentBody>;

// ---------------------------------------------------------------------------
// Incidents
// ---------------------------------------------------------------------------

export const IncidentUpdate = z
	.object({ id: z.string(), status: IncidentStatus, body: z.string(), createdBy: z.string().nullable(), createdAt: z.string() })
	.meta({ id: "IncidentUpdate" });
export type IncidentUpdate = z.infer<typeof IncidentUpdate>;

export const Incident = z
	.object({
		id: z.string(),
		pageId: z.string(),
		pageSlug: z.string(),
		pageTitle: z.string(),
		workspaceId: z.string(),
		title: z.string(),
		status: IncidentStatus,
		impact: IncidentImpact,
		componentIds: z.array(z.string()),
		/** A draft is not on the public page and nobody is emailed about it. */
		published: z.boolean(),
		autoCreated: z.boolean(),
		/** `flow:<id>` / `cron:<id>` still failing (auto-incidents). */
		autoMonitorKeys: z.array(z.string()),
		/** Every monitor recovered: resolving is proposed, a person confirms. */
		resolveProposedAt: z.string().nullable(),
		/** For the team only: which monitors fired. */
		internalNote: z.string().nullable(),
		startedAt: z.string(),
		resolvedAt: z.string().nullable(),
		updates: z.array(IncidentUpdate),
		hasPostmortem: z.boolean(),
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "Incident" });
export type Incident = z.infer<typeof Incident>;

export const IncidentList = z.object({ incidents: z.array(Incident) }).meta({ id: "IncidentList" });

export const CreateIncidentBody = z
	.object({
		title: Text(200).min(1),
		/** The first update, shown on the page and emailed when published. */
		body: Text(10_000).min(1),
		status: IncidentStatus.optional(),
		impact: IncidentImpact.optional(),
		componentIds: Ids.optional(),
		/** Default true; false keeps it as a draft. */
		published: z.boolean().optional(),
		startedAt: z.iso.datetime({ offset: true }).optional(),
	})
	.meta({ id: "CreateIncidentBody" });
export type CreateIncidentBody = z.infer<typeof CreateIncidentBody>;

export const PatchIncidentBody = z
	.object({
		title: Text(200).min(1).optional(),
		status: IncidentStatus.optional(),
		impact: IncidentImpact.optional(),
		componentIds: Ids.optional(),
		published: z.boolean().optional(),
		internalNote: Text(10_000).nullable().optional(),
		startedAt: z.iso.datetime({ offset: true }).optional(),
		/** Keep it open although its monitors recovered. */
		dismissResolveProposal: z.literal(true).optional(),
	})
	.meta({ id: "PatchIncidentBody" });
export type PatchIncidentBody = z.infer<typeof PatchIncidentBody>;

export const CreateIncidentUpdateBody = z.object({ status: IncidentStatus, body: Text(10_000).min(1) }).meta({ id: "CreateIncidentUpdateBody" });
export type CreateIncidentUpdateBody = z.infer<typeof CreateIncidentUpdateBody>;

export const PostmortemActionItem = z
	.object({ title: Text(500).min(1), owner: Text(200).nullable().default(null), dueDate: z.string().max(32).nullable().default(null), done: z.boolean().default(false) })
	.meta({ id: "PostmortemActionItem" });

const PostmortemFields = {
	summary: Text(20_000).nullable(),
	impact: Text(20_000).nullable(),
	rootCause: Text(20_000).nullable(),
	contributingFactors: Text(20_000).nullable(),
	resolution: Text(20_000).nullable(),
	lessons: Text(20_000).nullable(),
	actionItems: z.array(PostmortemActionItem).max(100),
};

export const Postmortem = z
	.object({
		incidentId: z.string(),
		...PostmortemFields,
		/** On the public incident page once a person publishes it. */
		published: z.boolean(),
		updatedBy: z.string().nullable(),
		updatedAt: z.string().nullable(),
		/** The postmortem with the incident's timeline, for "Copy as Markdown". */
		markdown: z.string(),
	})
	.meta({ id: "Postmortem" });
export type Postmortem = z.infer<typeof Postmortem>;

export const PutPostmortemBody = z
	.object({
		summary: PostmortemFields.summary.optional(),
		impact: PostmortemFields.impact.optional(),
		rootCause: PostmortemFields.rootCause.optional(),
		contributingFactors: PostmortemFields.contributingFactors.optional(),
		resolution: PostmortemFields.resolution.optional(),
		lessons: PostmortemFields.lessons.optional(),
		actionItems: PostmortemFields.actionItems.optional(),
		published: z.boolean().optional(),
	})
	.meta({ id: "PutPostmortemBody" });
export type PutPostmortemBody = z.infer<typeof PutPostmortemBody>;

// ---------------------------------------------------------------------------
// Maintenance
// ---------------------------------------------------------------------------

export const MaintenanceWindow = z
	.object({
		id: z.string(),
		pageId: z.string(),
		componentIds: z.array(z.string()),
		title: z.string(),
		body: z.string().nullable(),
		startsAt: z.string(),
		endsAt: z.string(),
		state: z.enum(["scheduled", "in_progress", "completed"]),
		createdAt: z.string(),
	})
	.meta({ id: "MaintenanceWindow" });
export type MaintenanceWindow = z.infer<typeof MaintenanceWindow>;

export const MaintenanceList = z.object({ maintenance: z.array(MaintenanceWindow) }).meta({ id: "MaintenanceList" });

export const CreateMaintenanceBody = z
	.object({
		title: Text(200).min(1),
		body: Text(10_000).nullable().optional(),
		componentIds: Ids.optional(),
		startsAt: z.iso.datetime({ offset: true }),
		endsAt: z.iso.datetime({ offset: true }),
	})
	.meta({ id: "CreateMaintenanceBody" });
export type CreateMaintenanceBody = z.infer<typeof CreateMaintenanceBody>;

export const PatchMaintenanceBody = CreateMaintenanceBody.partial().meta({ id: "PatchMaintenanceBody" });
export type PatchMaintenanceBody = z.infer<typeof PatchMaintenanceBody>;

// ---------------------------------------------------------------------------
// Subscribers
// ---------------------------------------------------------------------------

export const StatusSubscriber = z
	.object({ id: z.string(), email: z.string(), confirmed: z.boolean(), confirmedAt: z.string().nullable(), createdAt: z.string() })
	.meta({ id: "StatusSubscriber" });
export const StatusSubscriberList = z.object({ subscribers: z.array(StatusSubscriber) }).meta({ id: "StatusSubscriberList" });

// ---------------------------------------------------------------------------
// AI drafts
// ---------------------------------------------------------------------------

export const EvidenceItem = z
	.object({ id: z.string(), sourceType: z.string(), sourceId: z.string(), occurredAt: z.string(), title: z.string(), detail: z.unknown() })
	.meta({ id: "IncidentEvidenceItem" });
export type EvidenceItem = z.infer<typeof EvidenceItem>;

export const CitedClaim = z.object({ text: z.string(), citations: z.array(z.string()) }).meta({ id: "CitedClaim" });
export type CitedClaim = z.infer<typeof CitedClaim>;

/** A draft after `validateDraft`: every claim cites evidence that exists; observations and hypotheses apart. */
export const IncidentDraftContent = z
	.object({
		observations: z.array(CitedClaim),
		hypotheses: z.array(CitedClaim),
		summary: z.string().optional(),
		impact: z.string().optional(),
		rootCause: z.string().optional(),
		contributingFactors: z.string().optional(),
		resolution: z.string().optional(),
		lessons: z.string().optional(),
		actionItems: z.array(z.object({ title: z.string(), owner: z.string().nullable(), dueDate: z.string().nullable(), done: z.boolean() })).optional(),
		/** An `update` draft: the public update message, and the status it moves the incident to. */
		update: z.string().optional(),
		nextStatus: IncidentStatus.optional(),
	})
	.meta({ id: "IncidentDraftContent" });
export type IncidentDraftContent = z.infer<typeof IncidentDraftContent>;

export const IncidentDraftKind = z.enum(["brief", "postmortem", "update"]).meta({ id: "IncidentDraftKind" });
export type IncidentDraftKind = z.infer<typeof IncidentDraftKind>;
export const IncidentDraftStatus = z.enum(["pending", "ready", "error", "reviewed", "applied", "discarded"]).meta({ id: "IncidentDraftStatus" });

export const IncidentDraft = z
	.object({
		id: z.string(),
		incidentId: z.string(),
		evidenceId: z.string(),
		kind: IncidentDraftKind,
		status: IncidentDraftStatus,
		draft: IncidentDraftContent.nullable(),
		/** Claims dropped because they cited no valid evidence. */
		dropped: z.number().int(),
		error: z.string().nullable(),
		agent: z.string().nullable(),
		model: z.string().nullable(),
		requestedBy: z.string().nullable(),
		reviewedBy: z.string().nullable(),
		reviewedAt: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "IncidentDraft" });
export type IncidentDraft = z.infer<typeof IncidentDraft>;

export const IncidentDraftList = z.object({ drafts: z.array(IncidentDraft) }).meta({ id: "IncidentDraftList" });
export const IncidentDraftDetail = IncidentDraft.extend({ evidence: z.array(EvidenceItem) }).meta({ id: "IncidentDraftDetail" });
export type IncidentDraftDetail = z.infer<typeof IncidentDraftDetail>;

export const CreateIncidentDraftBody = z.object({ kind: IncidentDraftKind }).meta({ id: "CreateIncidentDraftBody" });

/** The postmortem fields a draft can fill. */
export const DraftField = z.enum(["summary", "impact", "rootCause", "contributingFactors", "resolution", "lessons", "actionItems"]).meta({ id: "IncidentDraftField" });
export type DraftField = z.infer<typeof DraftField>;
export const ApplyIncidentDraftBody = z.object({ fields: z.array(DraftField).min(1) }).meta({ id: "ApplyIncidentDraftBody" });
/** Accept an `update` draft: posts it as an incident update, with the person's edits when they made any. */
export const AcceptIncidentDraftBody = z.object({ status: IncidentStatus.optional(), body: Text(10_000).min(1).optional() }).meta({ id: "AcceptIncidentDraftBody" });
export type AcceptIncidentDraftBody = z.infer<typeof AcceptIncidentDraftBody>;

// ---------------------------------------------------------------------------
// Public answers: nothing about monitors beyond a component's name
// ---------------------------------------------------------------------------

export const PublicComponent = z
	.object({
		id: z.string(),
		name: z.string(),
		description: z.string().nullable(),
		state: ComponentState,
		uptime30d: z.number().nullable(),
		uptime90d: z.number().nullable(),
		/** 90 days, oldest first (UTC dates). */
		days: z.array(z.object({ date: z.string(), state: DayState })),
	})
	.meta({ id: "PublicStatusComponent" });
export type PublicComponent = z.infer<typeof PublicComponent>;

export const PublicIncidentUpdate = z.object({ id: z.string(), status: IncidentStatus, body: z.string(), createdAt: z.string() }).meta({ id: "PublicIncidentUpdate" });

export const PublicPostmortem = z
	.object({
		summary: z.string().nullable(),
		impact: z.string().nullable(),
		rootCause: z.string().nullable(),
		contributingFactors: z.string().nullable(),
		resolution: z.string().nullable(),
		lessons: z.string().nullable(),
		actionItems: z.array(z.object({ title: z.string(), done: z.boolean() })),
		updatedAt: z.string().nullable(),
	})
	.meta({ id: "PublicPostmortem" });

export const PublicIncident = z
	.object({
		id: z.string(),
		title: z.string(),
		status: IncidentStatus,
		impact: IncidentImpact,
		componentIds: z.array(z.string()),
		startedAt: z.string(),
		resolvedAt: z.string().nullable(),
		/** Newest first. */
		updates: z.array(PublicIncidentUpdate),
		postmortem: PublicPostmortem.nullable(),
	})
	.meta({ id: "PublicIncident" });
export type PublicIncident = z.infer<typeof PublicIncident>;

export const PublicMaintenance = z
	.object({ id: z.string(), title: z.string(), body: z.string().nullable(), componentIds: z.array(z.string()), startsAt: z.string(), endsAt: z.string(), active: z.boolean() })
	.meta({ id: "PublicMaintenance" });
export type PublicMaintenance = z.infer<typeof PublicMaintenance>;

export const PublicPageInfo = z
	.object({ slug: z.string(), title: z.string(), description: z.string().nullable(), url: z.string(), subscriptionsEnabled: z.boolean() })
	.meta({ id: "PublicStatusPageInfo" });

export const PublicStatusPage = z
	.object({
		page: PublicPageInfo,
		state: ComponentState,
		/** What is wrong, said by component name ("API is down."); null when nothing is. */
		message: z.string().nullable().default(null),
		updatedAt: z.string(),
		components: z.array(PublicComponent),
		/** Published incidents not resolved yet. */
		incidents: z.array(PublicIncident),
		/** Published incidents resolved in the last 7 days. */
		recent: z.array(PublicIncident),
		/** In progress or upcoming. */
		maintenance: z.array(PublicMaintenance),
	})
	.meta({ id: "PublicStatusPage" });
export type PublicStatusPage = z.infer<typeof PublicStatusPage>;

export const PublicStatusHistory = z
	.object({
		page: PublicPageInfo,
		components: z.array(z.object({ id: z.string(), name: z.string() })),
		incidents: z.array(PublicIncident),
		maintenance: z.array(PublicMaintenance),
	})
	.meta({ id: "PublicStatusHistory" });
export type PublicStatusHistory = z.infer<typeof PublicStatusHistory>;

export const PublicIncidentDetail = z
	.object({ page: PublicPageInfo, components: z.array(z.object({ id: z.string(), name: z.string() })), incident: PublicIncident })
	.meta({ id: "PublicIncidentDetail" });
export type PublicIncidentDetail = z.infer<typeof PublicIncidentDetail>;

export const StatusSummary = z
	.object({
		page: z.object({ title: z.string(), url: z.string() }),
		status: ComponentState,
		description: z.string(),
		updatedAt: z.string(),
		components: z.array(z.object({ name: z.string(), state: ComponentState, uptime30d: z.number().nullable(), uptime90d: z.number().nullable() })),
		activeIncidents: z.array(z.object({ title: z.string(), status: IncidentStatus, impact: IncidentImpact, startedAt: z.string(), url: z.string() })),
		nextMaintenance: z.object({ title: z.string(), startsAt: z.string(), endsAt: z.string() }).nullable(),
	})
	.meta({ id: "StatusSummary" });
export type StatusSummary = z.infer<typeof StatusSummary>;

export const StatusSubscribeBody = z.object({ email: z.email().max(254) }).meta({ id: "StatusSubscribeBody" });
export const StatusSubscriptionAnswer = z
	.object({ ok: z.literal(true), page: z.object({ slug: z.string(), title: z.string(), url: z.string() }), message: z.string() })
	.meta({ id: "StatusSubscriptionAnswer" });
export type StatusSubscriptionAnswer = z.infer<typeof StatusSubscriptionAnswer>;
