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

export const PreviewPort = BoxPort.extend({
	/** The private address of this port: opening it needs a Yard sign-in with access to the project. */
	url: z.string(),
}).meta({ id: "PreviewPort" });
export type PreviewPort = z.infer<typeof PreviewPort>;

export const PreviewPorts = z
	.object({
		/** False when this Yard has no preview domain set up (`PREVIEW_DOMAIN`): ports are listed, but nothing opens. */
		enabled: z.boolean(),
		/** False when the project's box is not running: nothing listens. */
		running: z.boolean(),
		ports: z.array(PreviewPort),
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
