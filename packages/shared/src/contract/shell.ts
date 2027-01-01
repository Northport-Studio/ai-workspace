/**
 * The app shell (plan F36–F38): the person's frame preferences (`prefs.shell`), the sidebar's counts
 * (`GET /orgs/{org}/counts`) and the `counts` realtime event on `org:<id>`.
 *
 * Scope: a project key (`ACME`) or `all`, the second segment of `/[org]/[scope]/[app]`; an org-wide app has no scope.
 */
import { z } from "zod";

/** `all` or a project key (`ProjectKey`, `^[A-Z][A-Z0-9]{1,5}$`). */
export const ShellScope = z
	.string()
	.regex(/^(all|[A-Z][A-Z0-9]{1,5})$/)
	.meta({ id: "ShellScope" });
export type ShellScope = z.infer<typeof ShellScope>;

const Px = z.number().int().min(0).max(4000);

/** A right panel's state, per app (`items`, `docs`, …): open, which tab, how wide. */
export const ShellRightPanel = z.object({ open: z.boolean(), tab: z.string().max(60).nullable(), width: Px }).partial().meta({ id: "ShellRightPanel" });
export type ShellRightPanel = z.infer<typeof ShellRightPanel>;

/**
 * `prefs.shell`. Saved as a section of the person's preferences: each key given is merged into the stored one, and
 * the per-key records (`rightPanel`, `lastScope`, `runLocation`) are merged key by key.
 */
export const ShellPrefs = z
	.object({
		/** The new shell (`shell=pane`) is on for this person. Off until F47 turns it on for everyone. */
		v2: z.boolean(),
		/** Rail apps the person took off the rail ("Hide from rail"), by place id. */
		rail: z.object({ hidden: z.array(z.string().max(80)).max(60) }).partial(),
		sidebarOpen: z.boolean(),
		sidebarWidth: Px,
		rightPanel: z.record(z.string().max(80), ShellRightPanel).refine((r) => Object.keys(r).length <= 60, "at most 60 apps"),
		bottomOpen: z.boolean(),
		bottomHeight: Px,
		statusBar: z.boolean(),
		/** The scope last opened, per org id. */
		lastScope: z.record(z.string().max(60), ShellScope).refine((r) => Object.keys(r).length <= 200, "at most 200 orgs"),
		/** Where "Run" goes by default, per project id: a runner id or `cloud`. */
		runLocation: z.record(z.string().max(60), z.string().max(60)).refine((r) => Object.keys(r).length <= 500, "at most 500 projects"),
	})
	.partial()
	.meta({ id: "ShellPrefs" });
export type ShellPrefs = z.infer<typeof ShellPrefs>;

/** `GET /orgs/{org}/counts?scope=&app=`: one app's counts, or every app's when `app` is left out. */
export const CountsQuery = z
	.object({
		scope: ShellScope.default("all"),
		app: z.string().max(40).optional(),
	})
	.meta({ id: "CountsQuery" });
export type CountsQuery = z.infer<typeof CountsQuery>;

/**
 * Counts by place and view: `{ items: { "": 12, mine: 3 }, inbox: { "": 4 } }`. The empty key is the app's own
 * count (the rail's badge); the others are its sidebar views. An app that is not built yet counts 0.
 */
export const Counts = z.record(z.string(), z.record(z.string(), z.number().int().min(0))).meta({ id: "Counts" });
export type Counts = z.infer<typeof Counts>;

export const CountsResponse = z.object({ scope: ShellScope, counts: Counts }).meta({ id: "CountsResponse" });
export type CountsResponse = z.infer<typeof CountsResponse>;

/** The `counts` event on `org:<id>`: one count moved. Sent at most once a second per org and count. */
export const CountsEvent = z
	.object({ orgId: z.string(), scope: ShellScope, app: z.string(), view: z.string(), n: z.number().int().min(0) })
	.meta({ id: "CountsEvent" });
export type CountsEvent = z.infer<typeof CountsEvent>;
