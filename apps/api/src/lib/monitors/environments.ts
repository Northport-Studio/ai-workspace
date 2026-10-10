import { RequestError } from "@yard/shared";
import type { MonitorEnvironment } from "@yard/shared/contract";
import { and, asc, eq, inArray } from "drizzle-orm";
import { monitorEnvironment, monitorEnvVar } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";

export type EnvironmentRow = typeof monitorEnvironment.$inferSelect;
type VarRow = typeof monitorEnvVar.$inferSelect;

/** The name a secret variable is sealed under (org scope). */
export const envSecretName = (varId: string) => `monitor-env:${varId}`;

/** An environment as the API shows it: a secret's value is never returned, only that it is set. */
export function environmentDto(row: EnvironmentRow, vars: VarRow[]): MonitorEnvironment {
	return {
		id: row.id,
		workspaceId: row.workspaceId,
		name: row.name,
		isDefault: row.isDefault,
		vars: vars
			.filter((v) => v.environmentId === row.id)
			.sort((a, b) => a.name.localeCompare(b.name))
			.map((v) => ({ name: v.name, secret: v.secret, value: v.secret ? null : (v.value ?? ""), updatedAt: v.updatedAt.toISOString() })),
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString(),
	};
}

export async function listEnvironments(deps: Pick<AppDeps, "db">, workspaceId: string): Promise<MonitorEnvironment[]> {
	const rows = await deps.db.select().from(monitorEnvironment).where(eq(monitorEnvironment.workspaceId, workspaceId)).orderBy(asc(monitorEnvironment.createdAt));
	const vars = rows.length ? await deps.db.select().from(monitorEnvVar).where(inArray(monitorEnvVar.environmentId, rows.map((r) => r.id))) : [];
	return rows.map((r) => environmentDto(r, vars));
}

export async function getEnvironment(deps: Pick<AppDeps, "db">, id: string): Promise<MonitorEnvironment | null> {
	const [row] = await deps.db.select().from(monitorEnvironment).where(eq(monitorEnvironment.id, id));
	if (!row) return null;
	return environmentDto(row, await deps.db.select().from(monitorEnvVar).where(eq(monitorEnvVar.environmentId, id)));
}

/** The environment a flow runs with: its own, else the workspace's default, else none. */
export async function environmentFor(deps: Pick<AppDeps, "db">, workspaceId: string, environmentId: string | null): Promise<EnvironmentRow | null> {
	if (environmentId) {
		const [row] = await deps.db.select().from(monitorEnvironment).where(and(eq(monitorEnvironment.id, environmentId), eq(monitorEnvironment.workspaceId, workspaceId)));
		if (row) return row;
	}
	const [fallback] = await deps.db.select().from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, workspaceId), eq(monitorEnvironment.isDefault, true)));
	return fallback ?? null;
}

/**
 * The values a run gets: plain values as stored, secrets unsealed. They go to the runner in the call's params and
 * nowhere else; `secretNames` tells the box which values to mask in what it sends back.
 */
export async function resolveEnvironment(deps: Pick<AppDeps, "db" | "secrets">, orgId: string, env: EnvironmentRow | null): Promise<{ values: Record<string, string>; secretNames: string[] }> {
	if (!env) return { values: {}, secretNames: [] };
	const vars = await deps.db.select().from(monitorEnvVar).where(eq(monitorEnvVar.environmentId, env.id));
	const values: Record<string, string> = {};
	const secretNames: string[] = [];
	for (const v of vars) {
		if (v.secret) {
			const value = await deps.secrets.get("org", orgId, envSecretName(v.id));
			if (value === null) continue;
			values[v.name] = value;
			secretNames.push(v.name);
		} else {
			values[v.name] = v.value ?? "";
		}
	}
	return { values, secretNames };
}

/** Sets one variable; a secret sent with `value: null` keeps the stored one. */
export async function putVariable(
	deps: Pick<AppDeps, "db" | "secrets">,
	env: EnvironmentRow,
	input: { name: string; value: string | null; secret: boolean; userId: string },
): Promise<void> {
	const { db, secrets } = deps;
	const [old] = await db.select().from(monitorEnvVar).where(and(eq(monitorEnvVar.environmentId, env.id), eq(monitorEnvVar.name, input.name)));
	if (input.secret && input.value === null && !old?.secret) throw new RequestError(400, "invalid_env", `Give ${input.name} a value.`);
	if (!input.secret && input.value === null) throw new RequestError(400, "invalid_env", `Give ${input.name} a value.`);
	const values = { value: input.secret ? null : input.value, secret: input.secret, updatedBy: input.userId, updatedAt: new Date() };
	const [row] = old
		? await db.update(monitorEnvVar).set(values).where(eq(monitorEnvVar.id, old.id)).returning()
		: await db.insert(monitorEnvVar).values({ environmentId: env.id, name: input.name, ...values }).returning();
	if (input.secret && input.value !== null) await secrets.put("org", env.orgId, envSecretName(row!.id), input.value);
	if (!input.secret && old?.secret) await secrets.delete("org", env.orgId, envSecretName(old.id));
	await db.update(monitorEnvironment).set({ updatedAt: new Date() }).where(eq(monitorEnvironment.id, env.id));
}

export async function deleteVariable(deps: Pick<AppDeps, "db" | "secrets">, env: EnvironmentRow, name: string): Promise<boolean> {
	const [old] = await deps.db.delete(monitorEnvVar).where(and(eq(monitorEnvVar.environmentId, env.id), eq(monitorEnvVar.name, name))).returning();
	if (!old) return false;
	if (old.secret) await deps.secrets.delete("org", env.orgId, envSecretName(old.id));
	return true;
}

/** Removes an environment with its sealed secrets. Flows that used it fall back to the default. */
export async function deleteEnvironment(deps: Pick<AppDeps, "db" | "secrets">, env: EnvironmentRow): Promise<void> {
	const vars = await deps.db.select().from(monitorEnvVar).where(eq(monitorEnvVar.environmentId, env.id));
	for (const v of vars) if (v.secret) await deps.secrets.delete("org", env.orgId, envSecretName(v.id));
	await deps.db.delete(monitorEnvironment).where(eq(monitorEnvironment.id, env.id));
}
