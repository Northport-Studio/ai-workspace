/**
 * `.app` bundles (A67): `.yard/apps/<slug>.app/app.yaml` (`yard/app@1`) is one hosted app: what is built and how
 * (the hosting `AppSpec`), from which repository and branch, the address (`<subdomain>.<org's hosting domain>`), who
 * may open it, and what happens to its saved data. `seed/` holds the data a daily reset starts from, `.meta/` its
 * deploys. The `app` table indexes these files; a password is never in the file (its hash is in the table).
 */
import { z } from "zod";
import { AppName, AppSpec } from "../protocol/hosting.ts";
import { ObjectOrigin } from "./bundle.ts";

export const APP_SCHEMA = "yard/app@1";

/** Who may open the app: anyone with its link, members of the org (signed in), or anyone with the password. */
export const AppAccess = z.enum(["link", "org", "password"]).meta({ id: "AppAccess" });
export type AppAccess = z.infer<typeof AppAccess>;

/** What happens to the app's saved data: kept between restarts, reset every day from `seed/`, or none kept. */
export const AppPersistence = z.enum(["keep", "reset_daily", "none"]).meta({ id: "AppPersistence" });
export type AppPersistence = z.infer<typeof AppPersistence>;

/** A subdomain of the org's hosting domain: `remap` of `remap.northport.run`. */
export const AppSubdomain = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, "lower-case letters, digits and dashes, up to 63");

const SeedPath = z
	.string()
	.max(300)
	.refine((p) => !p.startsWith("/") && !p.includes("\0") && !p.includes("\\") && p.split("/").every((part) => part !== "" && part !== "." && part !== ".."), "a path inside the bundle");

export const AppBundle = z
	.object({
		schema: z.literal(APP_SCHEMA),
		name: AppName,
		title: z.string().trim().min(1).max(200).optional(),
		/** What is built: a repository of the project and its branch (null: the default branch). */
		source: z
			.object({
				repo: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/),
				ref: z.string().max(200).nullable().default(null),
			})
			.nullable()
			.default(null),
		/** How it is built and started. */
		build: AppSpec,
		subdomain: AppSubdomain.nullable().default(null),
		access: AppAccess.default("org"),
		persistence: AppPersistence.default("keep"),
		/** `reset_daily`: the data it starts from, inside the bundle (`seed/`). */
		seed: SeedPath.nullable().default(null),
		/** Stops after this many days without a visit. */
		stopAfterDays: z.number().int().min(1).max(365).nullable().default(null),
		/** The machine it runs on (`mch_…`); null: any hosting machine of the project. */
		runsOn: z.string().max(64).nullable().default(null),
		madeBy: ObjectOrigin.optional(),
	})
	.superRefine((app, ctx) => {
		if (app.persistence === "reset_daily" && !app.seed) ctx.addIssue({ code: "custom", path: ["seed"], message: "a daily reset needs seed data (seed: seed)" });
	})
	.meta({ id: "yard/app@1" });
export type AppBundle = z.infer<typeof AppBundle>;
export type AppBundleInput = z.input<typeof AppBundle>;

/** A new app's `app.yaml` content, as data: the defaults filled in. */
export const newAppBundle = (name: string, input: Partial<AppBundleInput> = {}): AppBundle => AppBundle.parse({ schema: APP_SCHEMA, name, build: { kind: "service" }, ...input });
