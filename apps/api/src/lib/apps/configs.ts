/**
 * Saving app configs to a layer (docs/hosting.md, Where settings live): the
 * one implementation the settings routes, the box CLI (`yard app config set`)
 * and the chat's app cards share.
 */
import { RequestError } from "@yard/shared";
import type { AppConfig } from "@yard/shared/contract";
import { AppName, type AppSpec } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { appConfig, repo } from "../../db/schema/index.ts";
import type { Apps } from "./lifecycle.ts";
import { type AppConfigRow, checkSpec, layerOf } from "./resolve.ts";

/** Whose layer a config belongs to. */
export type ConfigOwner = { scope: "org"; orgId: string } | { scope: "workspace"; orgId: string; workspaceId: string } | { scope: "container"; orgId: string; workspaceId: string; containerId: string };

export const ownerWhere = (o: ConfigOwner) =>
	o.scope === "org" ? and(eq(appConfig.scope, "org"), eq(appConfig.orgId, o.orgId)) : o.scope === "workspace" ? and(eq(appConfig.scope, "workspace"), eq(appConfig.workspaceId, o.workspaceId)) : and(eq(appConfig.scope, "container"), eq(appConfig.containerId, o.containerId));

export const findConfig = async (db: Db, o: ConfigOwner, repoId: string, name: string): Promise<AppConfigRow | null> =>
	(await db.select().from(appConfig).where(and(ownerWhere(o), eq(appConfig.repoId, repoId), eq(appConfig.name, name))))[0] ?? null;

/** Creates or replaces one app of a layer, after checking its name and what its kind needs. */
export async function saveConfig(db: Db, o: ConfigOwner, repoId: string, name: string, spec: AppSpec, userId: string): Promise<AppConfigRow> {
	if (!AppName.safeParse(name).success) throw new RequestError(400, "invalid_app", "An app name is lower-case letters, digits and dashes.");
	checkSpec(spec);
	const values = { spec, disabled: spec.disabled, updatedBy: userId, updatedAt: new Date() };
	const existing = await findConfig(db, o, repoId, name);
	const [row] = existing
		? await db.update(appConfig).set(values).where(eq(appConfig.id, existing.id)).returning()
		: await db
				.insert(appConfig)
				.values({ scope: o.scope, orgId: o.orgId, workspaceId: "workspaceId" in o ? o.workspaceId : null, containerId: "containerId" in o ? o.containerId : null, repoId, name, ...values })
				.returning();
	return row!;
}

/** Tells the projects that see a workspace or project layer that it changed (an org layer goes through every workspace that has the repository). */
export function configsChanged(apps: Apps, o: ConfigOwner): void {
	if (o.scope === "workspace") apps.configChanged(o.workspaceId, null);
	else if (o.scope === "container") apps.configChanged(o.workspaceId, o.containerId);
}

export async function configToDto(db: Db, row: AppConfigRow): Promise<AppConfig> {
	const [r] = await db.select({ slug: repo.slug }).from(repo).where(eq(repo.id, row.repoId));
	return { id: row.id, layer: layerOf(row.scope), repo: r?.slug ?? "", repoId: row.repoId, name: row.name, spec: row.spec, disabled: row.disabled, updatedBy: row.updatedBy, updatedAt: row.updatedAt.toISOString() };
}
