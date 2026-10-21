/**
 * Private previews of servers running in a project's box (docs/previews.md): a port the box listens on, opened from
 * Yard at `<port>-<project>.<preview domain>` behind Yard's sign-in, through the API and the runner's link.
 */
import { z } from "zod";

/** A TCP port something in a box listens on, as the runner read it from `/proc/net/tcp` inside the box. */
export const BoxPort = z
	.object({
		port: z.number().int().min(1).max(65535),
		/** What it is bound to: `0.0.0.0`, `::`, `127.0.0.1`, `::1` or another address of the box. Every one of them opens. */
		address: z.string().max(64),
		/** The listening process (its pid inside the box), and its parents up to the box's init, nearest first. */
		pid: z.number().int().nullable(),
		ancestors: z.array(z.number().int()).max(64),
		/** Its command line, cut to 300 characters. */
		command: z.string().max(300),
	})
	.meta({ id: "BoxPort" });
export type BoxPort = z.infer<typeof BoxPort>;

export const PublishVisibility = z.enum(["team", "public"]).meta({ id: "PublishVisibility" });
export type PublishVisibility = z.infer<typeof PublishVisibility>;

/** When a published port is unpublished by itself: its process ends, the box stops, or only when a person does it. */
export const PublishUntil = z.enum(["process", "box", "manual"]).meta({ id: "PublishUntil" });
export type PublishUntil = z.infer<typeof PublishUntil>;

/** A port published on a hosting runner (docs/previews.md, Publishing a port): an address of its own, for the team or anyone. */
const PublishedPortShape = z.object({
	port: z.number().int(),
	/** `https://<host>`. */
	url: z.string(),
	host: z.string(),
	/** The label part of the host and the domain it is under. */
	label: z.string(),
	domain: z.string(),
	/** A free name on the public edge. */
	edge: z.boolean(),
	visibility: PublishVisibility,
	until: PublishUntil,
	runner: z.object({ id: z.string(), name: z.string() }),
	publishedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
	publishedAt: z.string(),
	/** The command that listened when it was published. */
	command: z.string().nullable(),
});
export const PublishedPort = PublishedPortShape.meta({ id: "PublishedPort" });
export type PublishedPort = z.infer<typeof PublishedPort>;

/** Why a project's ports cannot be published, said in the dialog. */
export const PublishBlocked = z.enum(["viewer", "no_hosting_runner", "hosting_down", "no_domain", "runner_update"]).meta({ id: "PublishBlocked" });
export type PublishBlocked = z.infer<typeof PublishBlocked>;

/** Whether, where and under which names the ports of a project can be published. */
export const PublishOptions = z
	.object({
		possible: z.boolean(),
		reason: z.enum(PublishBlocked.options).nullable(),
		/** The reason, for people to read. */
		message: z.string().nullable(),
		/** The runner that holds the box, when it has hosting on. */
		runner: z
			.object({
				id: z.string(),
				name: z.string(),
				/** Its verified domains, the default first. */
				domains: z.array(z.string()),
				/** The edge's domain when the runner gives out free names and an edge is online. */
				edgeDomain: z.string().nullable(),
				/** Apps and published ports it serves now, and how many it may. */
				apps: z.number().int(),
				maxApps: z.number().int(),
			})
			.nullable(),
	})
	.meta({ id: "PublishOptions" });
export type PublishOptions = z.infer<typeof PublishOptions>;

export const PublishPortBody = z
	.object({
		/** One DNS label. */
		label: z
			.string()
			.min(1)
			.max(63)
			.regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, "Lower-case letters, digits and dashes; no dash at either end"),
		/** One of the runner's domains, or its edge domain. */
		domain: z.string().min(1).max(253),
		visibility: PublishVisibility.default("team"),
		until: PublishUntil.default("process"),
	})
	.meta({ id: "PublishPortBody" });
export type PublishPortBody = z.infer<typeof PublishPortBody>;

/** A label the dialog proposes for a port under a domain (an edge name is made once and kept). */
export const PublishLabel = z.object({ label: z.string(), domain: z.string(), edge: z.boolean() }).meta({ id: "PublishLabel" });
export type PublishLabel = z.infer<typeof PublishLabel>;

export const PreviewPort = BoxPort.extend({
	/** The private address of this port: opening it needs a Yard sign-in with access to the project. */
	url: z.string(),
	/** Its address on a hosting runner while it is published. */
	// The shape, not the component: `.nullable()` on a component makes the component itself nullable in the document.
	published: PublishedPortShape.nullable(),
	/** The address the dialog proposes under each domain on offer: the one it had last time first, so it comes back. */
	proposals: z.array(PublishLabel),
}).meta({ id: "PreviewPort" });
export type PreviewPort = z.infer<typeof PreviewPort>;

export const PreviewPorts = z
	.object({
		/** False when this Yard has no preview domain set up (`PREVIEW_DOMAIN`): ports are listed, but nothing opens. */
		enabled: z.boolean(),
		/** False when the project's box is not running: nothing listens. */
		running: z.boolean(),
		ports: z.array(PreviewPort),
		publishing: PublishOptions,
		/** Published ports that do not listen right now (`until: manual` while the box is stopped, or a process that is restarting). */
		published: z.array(PublishedPort),
	})
	.meta({ id: "PreviewPorts" });
export type PreviewPorts = z.infer<typeof PreviewPorts>;

/** A signed address that opens one port for the caller: it sets a cookie on that port's host only and goes on to `url`. */
export const PreviewOpen = z
	.object({
		url: z.string(),
		/** Open this (a tab, or an iframe's `src`): it signs the browser in to the host and redirects to `url`. */
		redirect: z.string(),
		expiresAt: z.string(),
	})
	.meta({ id: "PreviewOpen" });
export type PreviewOpen = z.infer<typeof PreviewOpen>;

export const PreviewOpenBody = z
	.object({
		/** Where to land on the server; `/` when left out. */
		path: z
			.string()
			.max(2000)
			.regex(/^\/(?!\/)/, "A path starts with one /")
			.optional(),
	})
	.meta({ id: "PreviewOpenBody" });

