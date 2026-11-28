/**
 * The public edge (docs/hosting.md, Free subdomains): what Admin → Public
 * hosting shows and changes, and an org's traffic through the edge.
 */
import { z } from "zod";
import { EdgeLimits, HostedInstanceState } from "../protocol/hosting.ts";

/** An org's free names and traffic through the edge this month (UTC). */
export const EdgeOrgUsage = z
	.object({
		month: z.string(),
		bytes: z.number(),
		requests: z.number(),
		limitBytes: z.number(),
		labels: z.number().int(),
		labelLimit: z.number().int(),
	})
	.meta({ id: "EdgeOrgUsage" });
export type EdgeOrgUsage = z.infer<typeof EdgeOrgUsage>;

export const PublicLabel = z
	.object({
		label: z.string(),
		url: z.string(),
		org: z.object({ id: z.string(), name: z.string(), slug: z.string() }),
		project: z.object({ id: z.string(), slug: z.string(), title: z.string() }),
		repo: z.string(),
		app: z.string(),
		port: z.string(),
		/** The instance's state, or null when the app is not started. */
		state: HostedInstanceState.nullable(),
		visibility: z.enum(["team", "public", "link"]).nullable(),
		runner: z.object({ id: z.string(), name: z.string(), mode: z.enum(["proxy", "tunnel"]) }).nullable(),
		suspendedAt: z.string().nullable(),
		suspendedReason: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "PublicLabel" });
export type PublicLabel = z.infer<typeof PublicLabel>;

export const PublicHostingOrg = z
	.object({
		id: z.string(),
		name: z.string(),
		slug: z.string(),
		suspendedAt: z.string().nullable(),
		suspendedReason: z.string().nullable(),
		usage: EdgeOrgUsage,
	})
	.meta({ id: "PublicHostingOrg" });
export type PublicHostingOrg = z.infer<typeof PublicHostingOrg>;

export const PublicHostingOverview = z
	.object({
		/** The edge runner, or null while no official runner is the edge. */
		edge: z.object({ id: z.string(), name: z.string(), online: z.boolean(), domain: z.string().nullable(), tunnels: z.number().int().nullable() }).nullable(),
		limits: EdgeLimits,
		labels: z.array(PublicLabel),
		orgs: z.array(PublicHostingOrg),
	})
	.meta({ id: "PublicHostingOverview" });
export type PublicHostingOverview = z.infer<typeof PublicHostingOverview>;

export const SuspendBody = z.object({ reason: z.string().trim().min(1).max(500) }).meta({ id: "SuspendBody" });
/** Only the limits sent change (no defaults here: a missing one keeps its value). */
export const PutEdgeLimitsBody = z
	.object({
		ipPerMinute: z.number().int().min(1).max(1_000_000),
		labelPerMinute: z.number().int().min(1).max(10_000_000),
		streamsPerTunnel: z.number().int().min(1).max(256),
		tunnelsPerMinute: z.number().int().min(1).max(1000),
		orgMonthlyBytes: z.number().int().min(0),
		orgLabels: z.number().int().min(0).max(10_000),
		maxBodyBytes: z.number().int().min(1024).max(1024 ** 3),
	})
	.partial()
	.meta({ id: "PutEdgeLimitsBody" });
