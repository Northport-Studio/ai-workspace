import type { ActionSecret, ActionStep, PutActionSecretBody } from "@yard/shared/contract";
import { RequestError } from "@yard/shared";
import { and, eq, inArray } from "drizzle-orm";
import { action, actionSecret, actionVersion, chat, user } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { customerSecretForRunner, deleteCustomerSecret, putCustomerSecret, requireOpener, type SealedForRunner, secretNotSealed } from "../vault.ts";
import type { ActionRow, Actions } from "./index.ts";

type SecretRow = typeof actionSecret.$inferSelect;

/** Where a secret's value is sealed: `action-secret:<id>`, in the org's scope. */
export const actionSecretName = (id: string) => `action-secret:${id}`;

/** Whether a secret's scope reaches a step of an action. */
export function covers(secret: Pick<SecretRow, "scope" | "actionIds" | "stepRef">, row: Pick<ActionRow, "id" | "slug">, stepId: string): boolean {
	if (secret.scope === "workspace") return true;
	if (secret.scope === "actions") return secret.actionIds.includes(row.id);
	return secret.stepRef === `${row.slug}/${stepId}`;
}

/** The narrowest secret of that name that reaches the step: a step's own wins over chosen actions over the workspace's. */
export function pick(secrets: SecretRow[], name: string, row: Pick<ActionRow, "id" | "slug">, stepId: string): SecretRow | null {
	const order = { step: 0, actions: 1, workspace: 2 } as const;
	return secrets.filter((s) => s.name === name && covers(s, row, stepId)).sort((a, b) => order[a.scope] - order[b.scope])[0] ?? null;
}

/**
 * Secrets of actions: names and scopes here, values sealed to the org's vault (decision 22). A step gets a secret only
 * when its manifest lists it and the secret's scope reaches that step; the value goes to the runner in the call's
 * params, sealed, and the runner masks it in the step's log. Values never come back to a browser or an agent.
 */
export class ActionSecrets {
	constructor(
		private readonly deps: AppDeps,
		private readonly actions: Actions,
	) {}

	private async rows(workspaceId: string): Promise<SecretRow[]> {
		return this.deps.db.select().from(actionSecret).where(eq(actionSecret.workspaceId, workspaceId));
	}

	async byId(id: string): Promise<SecretRow | null> {
		const [row] = await this.deps.db.select().from(actionSecret).where(eq(actionSecret.id, id));
		return row ?? null;
	}

	/** Refuses to start a run whose steps need a secret that has no value (or none that reaches them), naming it. */
	async assertReady(row: ActionRow, steps: ActionStep[]): Promise<void> {
		const secrets = await this.rows(row.workspaceId);
		for (const step of steps) {
			for (const name of step.secrets) {
				const s = pick(secrets, name, row, step.id);
				if (!s) throw new RequestError(409, "missing_secret", `${name} is not set for step "${step.name}": add it under Actions › Secrets.`);
				if (s.empty) throw new RequestError(409, "missing_secret", `${name} needs a value before "${step.name}" can run: set it under Actions › Secrets.`);
			}
		}
	}

	/** What a step gets: plain values (a secret stored before the vault) and sealed ones, and the names to mask. */
	async forStep(row: ActionRow, step: ActionStep): Promise<{ env: Record<string, string>; sealed: Record<string, SealedForRunner>; secretNames: string[] }> {
		const env: Record<string, string> = {};
		const sealed: Record<string, SealedForRunner> = {};
		if (!step.secrets.length) return { env, sealed, secretNames: [] };
		const secrets = await this.rows(row.workspaceId);
		let checked = false;
		for (const name of step.secrets) {
			const s = pick(secrets, name, row, step.id);
			if (!s || s.empty) throw new RequestError(409, "missing_secret", `${name} needs a value before "${step.name}" can run.`);
			const found = await customerSecretForRunner(this.deps, "org", s.orgId, actionSecretName(s.id));
			if (!found) throw new RequestError(409, "missing_secret", `${name} needs a value before "${step.name}" can run.`);
			if (found.sealed) {
				if (!checked) {
					await requireOpener(this.deps, s.orgId, await this.actions.runnerOf(row.workspaceId));
					checked = true;
				}
				sealed[name] = found.sealed;
			} else env[name] = found.plain;
		}
		return { env, sealed, secretNames: [...step.secrets] };
	}

	async used(row: ActionRow, step: ActionStep): Promise<void> {
		if (!step.secrets.length) return;
		const secrets = await this.rows(row.workspaceId);
		const ids = step.secrets.map((n) => pick(secrets, n, row, step.id)?.id).filter((x): x is string => !!x);
		if (ids.length) await this.deps.db.update(actionSecret).set({ lastUsedAt: new Date() }).where(inArray(actionSecret.id, ids));
	}

	async list(workspaceId: string): Promise<ActionSecret[]> {
		const { db } = this.deps;
		const rows = await this.rows(workspaceId);
		const actions = await db.select().from(action).where(eq(action.workspaceId, workspaceId));
		const versionIds = actions.map((a) => a.currentVersionId).filter((x): x is string => !!x);
		const versions = versionIds.length ? await db.select().from(actionVersion).where(inArray(actionVersion.id, versionIds)) : [];
		const userIds = [...new Set(rows.map((r) => r.setBy).filter((x): x is string => !!x))];
		const names = new Map(userIds.length ? (await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, userIds))).map((u) => [u.id, u.name]) : []);
		const chatIds = [...new Set(rows.map((r) => r.askedByChatId).filter((x): x is string => !!x))];
		const chats = new Map(chatIds.length ? (await db.select({ id: chat.id, title: chat.blockTitle }).from(chat).where(inArray(chat.id, chatIds))).map((c) => [c.id, c.title ?? "a chat"]) : []);
		return rows
			.sort((a, b) => a.name.localeCompare(b.name))
			.map((s) => ({
				id: s.id,
				name: s.name,
				scope: s.scope,
				actionIds: s.actionIds,
				stepRef: s.stepRef,
				empty: s.empty,
				usedBy: actions.flatMap((a) => {
					const m = versions.find((v) => v.id === a.currentVersionId)?.manifest;
					return (m?.steps ?? []).filter((st) => st.secrets.includes(s.name) && covers(s, a, st.id)).map((st) => ({ actionId: a.id, title: a.title, stepId: st.id }));
				}),
				askedBy: s.askedByChatId ? { chatId: s.askedByChatId, title: chats.get(s.askedByChatId) ?? "a chat" } : null,
				setBy: s.setBy ? (names.get(s.setBy) ?? null) : null,
				updatedAt: s.updatedAt.toISOString(),
				lastUsedAt: s.lastUsedAt?.toISOString() ?? null,
			}));
	}

	/**
	 * Sets a secret, or only names it (no value: "Needs a value"). The value comes sealed from the browser; a plain one
	 * is refused once customer secrets must be sealed.
	 */
	async put(ws: { id: string; orgId: string }, body: PutActionSecretBody, by: { userId: string | null; chatId?: string | null }, existing?: SecretRow): Promise<SecretRow> {
		const { db } = this.deps;
		if (body.scope === "step" && !/^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/.test(body.stepRef ?? "")) throw new RequestError(400, "invalid_scope", "Name the step as <action>/<step>.");
		if (body.scope === "actions" && !body.actionIds.length) throw new RequestError(400, "invalid_scope", "Choose the actions that get it.");
		if (body.actionIds.length) {
			const found = await db.select({ id: action.id }).from(action).where(and(eq(action.workspaceId, ws.id), inArray(action.id, body.actionIds)));
			if (found.length !== new Set(body.actionIds).size) throw new RequestError(404, "action_not_found", "There is no such action here.");
		}
		const given = !!body.sealed || body.value !== undefined;
		if (body.value !== undefined && !body.sealed && this.deps.env.CUSTOMER_SECRETS_SEALED) throw secretNotSealed();
		if (body.sealed) await this.deps.vaults.requireVault(ws.orgId);
		const stepRef = body.scope === "step" ? body.stepRef! : null;
		const values = { name: body.name, scope: body.scope, actionIds: body.scope === "actions" ? body.actionIds : [], stepRef, ...(given ? { empty: false, setBy: by.userId } : {}), updatedAt: new Date() };
		let row: SecretRow | undefined;
		if (existing) [row] = await db.update(actionSecret).set(values).where(eq(actionSecret.id, existing.id)).returning();
		else {
			const [same] = await db.select().from(actionSecret).where(and(eq(actionSecret.workspaceId, ws.id), eq(actionSecret.name, body.name), eq(actionSecret.scope, body.scope)));
			if (same && (same.stepRef ?? null) === stepRef) {
				if (!given) return same;
				[row] = await db.update(actionSecret).set(values).where(eq(actionSecret.id, same.id)).returning();
			} else [row] = await db.insert(actionSecret).values({ orgId: ws.orgId, workspaceId: ws.id, empty: !given, askedByChatId: given ? null : (by.chatId ?? null), ...values }).returning();
		}
		if (given) await putCustomerSecret(this.deps, "org", ws.orgId, actionSecretName(row!.id), ws.orgId, { sealed: body.sealed, value: body.value ?? null });
		this.actions.changed(ws.id, null);
		return row!;
	}

	async remove(row: SecretRow): Promise<void> {
		await deleteCustomerSecret(this.deps, "org", row.orgId, actionSecretName(row.id));
		await this.deps.db.delete(actionSecret).where(eq(actionSecret.id, row.id));
		this.actions.changed(row.workspaceId, null);
	}
}
