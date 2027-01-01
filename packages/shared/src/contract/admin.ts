import { z } from "zod";
import { Runner } from "./runner.ts";

export const AdminClaimState = z
	.object({
		/** No admin yet: a signed-in person can claim the instance. */
		open: z.boolean(),
		/** `code`: a code printed to the API's console; `button`: IGNORE_INITIAL_ADMIN lets the first person in. */
		method: z.enum(["code", "button"]),
		/** The caller is an instance admin. */
		isAdmin: z.boolean(),
		/** The caller is the instance owner. */
		isOwner: z.boolean(),
	})
	.meta({ id: "AdminClaimState" });

export const AdminOrg = z
	.object({
		id: z.string(),
		name: z.string(),
		slug: z.string(),
		members: z.number().int(),
		workspaces: z.number().int(),
		runners: z.number().int(),
		createdAt: z.string(),
	})
	.meta({ id: "AdminOrg" });

export const AdminUser = z
	.object({
		id: z.string(),
		name: z.string(),
		email: z.string(),
		isAdmin: z.boolean(),
		/** The instance owner: always an admin, manages the other admins. */
		isOwner: z.boolean(),
		disabled: z.boolean(),
		/** Let in to early access (or never held back); false while the account waits for an admin. */
		approved: z.boolean(),
		sessions: z.number().int(),
		orgs: z.number().int(),
		createdAt: z.string(),
	})
	.meta({ id: "AdminUser" });


export const UpdateAdminUserBody = z
	.object({
		isAdmin: z.boolean().optional(),
		disabled: z.boolean().optional(),
		/** Let someone in to early access. Approval is not taken back; disable the account instead. */
		approved: z.literal(true).optional(),
	})
	.meta({ id: "UpdateAdminUserBody" });

export const AdminRunner = Runner.extend({ org: z.object({ id: z.string(), name: z.string() }).nullable() }).meta({ id: "AdminRunner" });

export const AiUsageGroup = z.enum(["org", "user", "provider", "model", "day"]);

export const EmailEventDto = z
	.object({ id: z.string(), to: z.string(), kind: z.string(), subject: z.string(), transport: z.string(), status: z.enum(["sent", "failed", "logged"]), error: z.string().nullable(), at: z.string() })
	.meta({ id: "EmailEvent" });

export const AuditEventDto = z
	.object({ id: z.string(), actor: z.object({ id: z.string(), name: z.string() }).nullable(), action: z.string(), targetKind: z.string().nullable(), targetId: z.string().nullable(), payload: z.record(z.string(), z.unknown()).nullable(), ip: z.string().nullable(), at: z.string() })
	.meta({ id: "AuditEvent" });

export const AdminSystem = z
	.object({
		version: z.string(),
		migrations: z.number().int(),
		email: z.object({ transport: z.string(), delivers: z.boolean() }),
		storage: z.object({ platformBucket: z.boolean() }),
		githubApp: z.boolean(),
		masterKey: z.enum(["env", "file"]),
		directTickets: z.boolean(),
		/** Early access: new accounts wait for an admin's approval (`signup.requiresApproval`). */
		signupRequiresApproval: z.boolean(),
		/** The instance's stored settings (the `setting` table): each key, its value as short JSON (at most 200 characters), and when it changed. */
		settings: z.array(z.object({ key: z.string(), value: z.string(), updatedAt: z.string() })),
		/** Who runs this instance (`user.isAdmin`/`isOwner`) and the first-admin claim (`admin_claim`). */
		admins: z.object({
			people: z.array(z.object({ id: z.string(), name: z.string(), email: z.string(), isOwner: z.boolean() })),
			/** How a first admin is claimed: a code from the API's console, or a button (IGNORE_INITIAL_ADMIN). */
			claimMethod: z.enum(["code", "button"]),
			/** Claim codes asked for that have not expired. */
			openClaims: z.number().int(),
			lastClaimAt: z.string().nullable(),
		}),
	})
	.meta({ id: "AdminSystem" });

export const UpdateAdminSignupBody = z.object({ requiresApproval: z.boolean() }).meta({ id: "UpdateAdminSignupBody" });

/**
 * An instance setting that used to be only an environment variable (apps/api/src/lib/instance-settings.ts). `value` is
 * written as the variable would be (`on`, `true`, `a,b`); `source` says where the value in force comes from: the
 * variable (it wins over the panel, and the panel cannot change it), the panel, or the default. `restart`: a change
 * takes effect when the API restarts.
 */
export const InstanceSetting = z
	.object({
		key: z.string(),
		label: z.string(),
		description: z.string(),
		kind: z.enum(["switch", "choice", "list", "text"]),
		options: z.array(z.string()).nullable(),
		value: z.string(),
		source: z.enum(["env", "panel", "default"]),
		restart: z.boolean(),
		updatedAt: z.string().nullable(),
	})
	.meta({ id: "InstanceSetting" });
export type InstanceSetting = z.infer<typeof InstanceSetting>;
export const InstanceSettings = z.object({ settings: z.array(InstanceSetting) }).meta({ id: "InstanceSettings" });
export type InstanceSettings = z.infer<typeof InstanceSettings>;
/** `value` as the variable would be written; empty: back to the default. */
export const UpdateInstanceSettingBody = z.object({ value: z.string().max(2000) }).meta({ id: "UpdateInstanceSettingBody" });

/**
 * Admin insights: every number for a period (`days`, ending now) next to the same number for the period it is
 * compared with (`previous`: the days just before; `year`: the same days a year earlier). Days are UTC calendar days,
 * today included; a 1-day period is the last 24 hours, by the hour. The comparison period is cut to the same length
 * as the part of the period that has passed, so a half-done today is read against a half day.
 */
export const AdminInsightCompare = z.enum(["previous", "year"]);
export const AdminInsightQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(30), compare: AdminInsightCompare.default("previous") });

export const AdminInsightRange = z
	.object({
		from: z.string(),
		to: z.string(),
		previousFrom: z.string(),
		previousTo: z.string(),
		/** How the series are cut: by the hour (a 1-day period) or by the day. */
		bucket: z.enum(["hour", "day"]),
		/** Where each bucket of the period starts, oldest first; the comparison's buckets line up with them by index. */
		buckets: z.array(z.string()),
	})
	.meta({ id: "AdminInsightRange" });

/** A number this period and in the period it is compared with. */
export const AdminInsightPair = z.object({ current: z.number(), previous: z.number() }).meta({ id: "AdminInsightPair" });
/** A series per bucket of `AdminInsightRange.buckets`, this period and the one compared with. */
export const AdminInsightSeries = z.object({ current: z.array(z.number()), previous: z.array(z.number()) }).meta({ id: "AdminInsightSeries" });

export const AdminInsightsOverview = z
	.object({
		range: AdminInsightRange,
		/** People who ran at least one agent turn. */
		activePeople: AdminInsightPair,
		people: z.number().int(),
		turns: AdminInsightPair,
		/** What the agent CLIs reported; turns without a cost count as nothing. */
		costUsd: AdminInsightPair,
		failedTurns: AdminInsightPair,
		newOrgs: AdminInsightPair,
		orgs: z.number().int(),
		series: z.object({ turns: AdminInsightSeries, people: AdminInsightSeries, costUsd: AdminInsightSeries, failedTurns: AdminInsightSeries }),
		/** Organizations whose agent turns moved most, either way. */
		changes: z.array(z.object({ id: z.string(), name: z.string(), turns: z.number().int(), previousTurns: z.number().int() })),
		/** What waits for an admin, with the reason for each. */
		needs: z.object({
			runners: z.object({ offline: z.array(z.object({ id: z.string(), name: z.string(), lastSeenAt: z.string().nullable() })), total: z.number().int(), pendingDevices: z.number().int(), pendingPromotions: z.number().int() }),
			waiting: z.object({ count: z.number().int(), oldestAt: z.string().nullable() }),
			feedback: z.object({ open: z.number().int(), lastDay: z.number().int() }),
			failedEmails: z.object({ lastDay: z.number().int(), error: z.string().nullable() }),
		}),
	})
	.meta({ id: "AdminInsightsOverview" });

export const AiUsageTotals = z
	.object({ turns: z.number().int(), inputTokens: z.number(), outputTokens: z.number(), cacheReadTokens: z.number(), cacheWriteTokens: z.number(), costUsd: z.number(), errors: z.number().int() })
	.meta({ id: "AiUsageTotals" });

export const AiUsageInsightRow = z
	.object({
		key: z.string(),
		label: z.string(),
		/** A second line: the agent a model ran in. */
		detail: z.string().nullable(),
		current: AiUsageTotals,
		previous: AiUsageTotals,
		/** Turns whose tool reported no cost. */
		uncostedTurns: z.number().int(),
	})
	.meta({ id: "AiUsageInsightRow" });

/** Remote-run minutes this calendar month (UTC) and the one before, with the organizations that used most this month. */
export const AdminRunMinutes = z
	.object({
		/** `YYYY-MM`. */
		period: z.string(),
		minutes: z.number().int(),
		/** The part that ran on a box. */
		boxMinutes: z.number().int(),
		previous: z.object({ period: z.string(), minutes: z.number().int(), boxMinutes: z.number().int() }),
		orgs: z.array(z.object({ id: z.string(), name: z.string(), minutes: z.number().int(), boxMinutes: z.number().int(), previousMinutes: z.number().int() })),
	})
	.meta({ id: "AdminRunMinutes" });

export const AdminUsageInsights = z
	.object({
		range: AdminInsightRange,
		total: z.object({ current: AiUsageTotals, previous: AiUsageTotals }),
		rows: z.array(AiUsageInsightRow),
		/** Per bucket: the biggest four by cost, then the rest as `other`, for the stacked chart; `all` is every turn, both periods. */
		series: z.object({
			keys: z.array(z.object({ key: z.string(), label: z.string() })),
			costUsd: z.array(z.array(z.number())),
			turns: z.array(z.array(z.number())),
			tokens: z.array(z.array(z.number())),
			all: z.object({ costUsd: AdminInsightSeries, turns: AdminInsightSeries, tokens: AdminInsightSeries, cacheHitRate: AdminInsightSeries }),
		}),
		/** Agents that report no cost, and their turns in the period. */
		uncosted: z.array(z.object({ provider: z.string(), label: z.string(), turns: z.number().int() })),
		/** Remote-run minutes (`run_minute_usage`). They are counted by calendar month, not by the period. */
		runMinutes: AdminRunMinutes,
	})
	.meta({ id: "AdminUsageInsights" });

export const AiUsageCompareSide = z
	.object({
		key: z.string(),
		label: z.string(),
		current: AiUsageTotals,
		previous: AiUsageTotals,
		/** Organizations using it (people, when organizations are compared). */
		reach: z.number().int(),
		/** How much of its turns the biggest three of those make. */
		topShare: z.number(),
		turns: AdminInsightSeries,
	})
	.meta({ id: "AiUsageCompareSide" });

export const AdminUsageCompare = z.object({ range: AdminInsightRange, a: AiUsageCompareSide, b: AiUsageCompareSide }).meta({ id: "AdminUsageCompare" });

export const AdminOrgActivity = AdminOrg.extend({
	/** Members who ran an agent turn in the period. */
	activePeople: z.number().int(),
	turns: z.number().int(),
	previousTurns: z.number().int(),
	costUsd: z.number(),
	/** Agent turns per day over the last 14 days, oldest first. */
	daily: z.array(z.number().int()),
	lastActiveAt: z.string().nullable(),
}).meta({ id: "AdminOrgActivity" });

export const AdminOrgsInsights = z
	.object({
		range: AdminInsightRange,
		orgs: z.array(AdminOrgActivity),
		newOrgs: AdminInsightPair,
		/** Organizations that ran an agent turn. */
		activeOrgs: AdminInsightPair,
	})
	.meta({ id: "AdminOrgsInsights" });

/** Sign-up to the second week, for the people who joined in a period. */
export const SignupFunnel = z
	.object({ signedUp: z.number().int(), inWorkspace: z.number().int(), ranAgent: z.number().int(), cameBack: z.number().int() })
	.meta({ id: "SignupFunnel" });

export const AdminPeopleInsights = z
	.object({
		range: AdminInsightRange,
		people: z.number().int(),
		newAccounts: AdminInsightPair,
		/** People who ran an agent turn in the last 7 days of each period. */
		weeklyActive: AdminInsightPair,
		/** Of the people who joined in each period, the share who ran an agent within 7 days; null when nobody joined. */
		ranAgentWeek1: z.object({ current: z.number().nullable(), previous: z.number().nullable() }),
		waiting: z.number().int(),
		/** New accounts per week (weeks start Monday, UTC): the last 12 and the 12 before them. */
		signupsPerWeek: z.object({ weeks: z.array(z.string()), current: z.array(z.number().int()), previous: z.array(z.number().int()) }),
		funnel: z.object({ current: SignupFunnel, previous: SignupFunnel }),
		/** The last 7 weeks of joiners: how many of them ran an agent in each week since (index 0: the week they joined). */
		cohorts: z.array(z.object({ week: z.string(), people: z.number().int(), active: z.array(z.number().int()) })),
	})
	.meta({ id: "AdminPeopleInsights" });
