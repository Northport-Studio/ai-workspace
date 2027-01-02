/**
 * Project templates and New project (plan O, O4). A template says what a new project starts with: its parts, the
 * repositories it suggests, seed automations and seed items. The built-ins live here and are kept as rows
 * (`org_id` null, fixed ids) so `project.template_id` can name them; an org's own are made from the dialog or with
 * "Save as template".
 *
 * `createProject` makes the project, its key, its repositories (`project_repo`, `cloning`), its grants and its seed
 * items in one transaction, so a failure leaves nothing behind. The runner is only asked after the commit: the home is
 * set up, then each repository is cloned (`Repos.sync`); a clone that fails marks its row `error` ("clone failed")
 * and the project stays as it is. Grants reuse today's tables: machines in `workspace_runner`, the caller's own agent
 * accounts in `agent_account_project` (A12: nobody grants another person's account), and the org's secrets as
 * `secret_name` rows of the project over the same sealed rows (no sealed row is read or written).
 */
import { PROJECT_PARTS, type CreateProjectInput, type CreateProjectResult, type ProjectPart, type ProjectTemplate } from "@yard/shared/contract";
import { RequestError, slugify } from "@yard/shared";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { agentAccount, agentAccountProject, item, project, projectRepo, projectTemplate, repo, secretName, workspaceRunner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { allocateItemNumber } from "./items/numbers.ts";
import { deriveKey, isUniqueViolation, KEY_PATTERN, nextFreeKey, takenKeys } from "./project-key.ts";
import { seedTemplateSite } from "./template-sites.ts";

type TemplateRow = typeof projectTemplate.$inferSelect;
type Seed = Omit<typeof projectTemplate.$inferInsert, "orgId" | "createdBy" | "createdAt">;

const ALL_PARTS: ProjectPart[] = [...PROJECT_PARTS];

/** The built-in templates (plan O §3.6). Their ids never change: projects made from them name them. */
export const BUILTIN_TEMPLATES: readonly Seed[] = [
	{ id: "ptp_builtin_blank", slug: "blank", name: "Blank", description: "Every part, nothing in it yet.", parts: ALL_PARTS.filter((p) => p !== "photos"), repos: [], automations: [], items: [] },
	{
		id: "ptp_builtin_game_nightly",
		slug: "game-nightly",
		name: "Game with nightly builds",
		description: "A game repository with a nightly build automation and a first milestone.",
		parts: ["items", "docs", "files", "prototypes", "channel", "automations", "app"],
		repos: [{ kind: "new", name: "game" }],
		automations: [{ name: "Nightly build", flow: "name: Nightly build\non:\n  schedule: \"0 3 * * *\"\nsteps:\n  - run: build\n" }],
		items: [
			{ title: "Playable first level", kind: "goal" },
			{ title: "Set up the nightly build", kind: "task" },
		],
	},
	{
		id: "ptp_builtin_client_website",
		slug: "client-website",
		name: "Client website",
		description: "The Northport Studio site to start from: a static page for a client, hosted as an app, with a contact form.",
		parts: ["items", "docs", "files", "prototypes", "channel", "app"],
		repos: [{ kind: "new", name: "site" }],
		automations: [],
		items: [
			{ title: "Agree the site map with the client", kind: "task" },
			{ title: "First version live", kind: "goal" },
		],
	},
	{
		id: "ptp_builtin_client_project",
		slug: "client-project",
		name: "Client project (no code)",
		description: "Items, docs, files and a channel for work with a client, without repositories.",
		parts: ["items", "docs", "files", "channel"],
		repos: [],
		automations: [],
		items: [{ title: "Kick-off with the client", kind: "task" }],
	},
];

/** The built-ins that come with a seed site: the folder under `templates/` (its `template.json`) written into the new home. */
export const TEMPLATE_SITES: Readonly<Record<string, string>> = { ptp_builtin_client_website: "client-website" };

/** Writes the built-ins as rows (and brings changed ones up to date). Idempotent; cheap enough to run before a list. */
export async function ensureBuiltinTemplates(db: Db): Promise<void> {
	for (const t of BUILTIN_TEMPLATES) {
		await db
			.insert(projectTemplate)
			.values({ ...t, orgId: null })
			.onConflictDoUpdate({ target: projectTemplate.id, set: { slug: t.slug, name: t.name, description: t.description ?? "", parts: t.parts, repos: t.repos ?? [], automations: t.automations ?? [], items: t.items ?? [] } });
	}
}

export const templateDto = (r: TemplateRow): ProjectTemplate => ({
	id: r.id,
	orgId: r.orgId,
	builtIn: r.orgId === null,
	slug: r.slug,
	name: r.name,
	description: r.description,
	parts: r.parts.filter((p): p is ProjectPart => (PROJECT_PARTS as readonly string[]).includes(p)),
	repos: r.repos,
	automations: r.automations,
	items: r.items.map((i) => ({ title: i.title, ...(i.kind === "task" || i.kind === "goal" ? { kind: i.kind } : {}), ...(i.body ? { body: i.body } : {}) })),
	createdAt: r.createdAt.toISOString(),
});

/** The built-ins, then the org's own by name. */
export async function listTemplates(db: Db, orgId: string): Promise<TemplateRow[]> {
	await ensureBuiltinTemplates(db);
	const rows = await db.select().from(projectTemplate).where(or(isNull(projectTemplate.orgId), eq(projectTemplate.orgId, orgId)));
	const order = new Map(BUILTIN_TEMPLATES.map((t, i) => [t.id, i]));
	return rows.sort((a, b) => (a.orgId === null) !== (b.orgId === null) ? (a.orgId === null ? -1 : 1) : a.orgId === null ? order.get(a.id)! - order.get(b.id)! : a.name.localeCompare(b.name));
}

/** A template the org may use: a built-in or its own. Another org's reads as not found. */
export async function templateFor(db: Db, orgId: string, id: string): Promise<TemplateRow> {
	if (id.startsWith("ptp_builtin_")) await ensureBuiltinTemplates(db);
	const [row] = await db.select().from(projectTemplate).where(and(eq(projectTemplate.id, id), or(isNull(projectTemplate.orgId), eq(projectTemplate.orgId, orgId))));
	if (!row) throw new RequestError(404, "template_not_found");
	return row;
}

/** An org template; a slug the org has already gets `-2`, `-3`. */
export async function createTemplate(db: Db, orgId: string, by: string, input: { name: string; slug?: string; description: string; parts: string[]; repos: TemplateRow["repos"]; automations: TemplateRow["automations"]; items: TemplateRow["items"] }): Promise<TemplateRow> {
	const base = input.slug ?? (slugify(input.name, 50) || "template");
	const taken = new Set((await db.select({ slug: projectTemplate.slug }).from(projectTemplate).where(eq(projectTemplate.orgId, orgId))).map((r) => r.slug));
	let slug = base;
	for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
	const [row] = await db
		.insert(projectTemplate)
		.values({ orgId, slug, name: input.name, description: input.description, parts: [...new Set(input.parts)], repos: input.repos, automations: input.automations, items: input.items, createdBy: by })
		.returning();
	return row!;
}

/** "Save as template": the project's parts, and its repositories as worktrees of them on the branch it reads them at. */
export async function templateFromProject(db: Db, projectId: string, by: string, input: { name: string; slug?: string; description: string }): Promise<TemplateRow> {
	const [p] = await db.select({ orgId: project.orgId, parts: project.parts }).from(project).where(eq(project.id, projectId));
	if (!p) throw new RequestError(404, "project_not_found");
	const repos = await db.select({ fullName: repo.fullName, branch: projectRepo.branch, readOnly: projectRepo.readOnly }).from(projectRepo).innerJoin(repo, eq(repo.id, projectRepo.repoId)).where(eq(projectRepo.workspaceId, projectId));
	return createTemplate(db, p.orgId, by, {
		...input,
		parts: p.parts,
		repos: repos.map((r) => ({ kind: "worktree" as const, name: r.fullName, ...(r.branch ? { base: r.branch } : {}) })),
		automations: [],
		items: [],
	});
}

export type CreateProjectDeps = Pick<AppDeps, "db" | "workspaces" | "links" | "repos" | "storage" | "crew" | "env">;

export interface CreatedProject {
	row: typeof project.$inferSelect;
	result: Omit<CreateProjectResult, "project">;
	repoIds: string[];
	/** The template's seed site (`TEMPLATE_SITES`), written once the home is set up. */
	site: string | null;
}

/**
 * The transaction of New project. Validates everything first (each grant must be the org's, or the caller's own
 * account), then writes it all at once. A key that is taken answers 409 `key_taken` and nothing is made.
 */
export async function createProjectRows(
	deps: Pick<CreateProjectDeps, "db" | "workspaces" | "storage">,
	orgId: string,
	userId: string,
	input: CreateProjectInput,
	/** More rows of the same transaction (Duplicate project: settings, views, items), written before it commits. */
	extra?: (tx: Db, row: typeof project.$inferSelect) => Promise<void>,
): Promise<CreatedProject> {
	const { db } = deps;
	const template = input.templateId ? await templateFor(db, orgId, input.templateId) : null;
	const parts = [...new Set(input.parts ?? (template ? templateDto(template).parts : ALL_PARTS))];
	const home = await deps.workspaces.usableRunner(orgId, input.runnerId, userId);

	const machineIds = [...new Set(input.grants.machines.filter((id) => id !== home.id))];
	for (const id of machineIds) await deps.workspaces.usableRunner(orgId, id, userId);
	const accountIds = [...new Set(input.grants.agentAccounts)];
	const accounts = accountIds.length ? await db.select({ id: agentAccount.id, provider: agentAccount.provider }).from(agentAccount).where(and(inArray(agentAccount.id, accountIds), eq(agentAccount.userId, userId))) : [];
	if (accounts.length !== accountIds.length) throw new RequestError(404, "agent_account_not_found", "Only your own agent accounts can be given to a project.");
	const secretIds = [...new Set(input.grants.secrets)];
	const secrets = secretIds.length ? await db.select().from(secretName).where(and(inArray(secretName.id, secretIds), eq(secretName.orgId, orgId), isNull(secretName.projectId))) : [];
	if (secrets.length !== secretIds.length) throw new RequestError(404, "secret_not_found");
	const repoIds = [...new Set(input.repos.map((r) => r.repoId))];
	const repos = repoIds.length ? await db.select({ id: repo.id }).from(repo).where(and(inArray(repo.id, repoIds), eq(repo.orgId, orgId))) : [];
	if (repos.length !== repoIds.length) throw new RequestError(404, "repo_not_found");

	const wanted = input.key?.trim().toUpperCase();
	if (wanted && !KEY_PATTERN.test(wanted)) throw new RequestError(400, "invalid_key", "A key is 2 to 6 capital letters or digits, starting with a letter.");
	const taken = await takenKeys(db, orgId);
	if (wanted && taken.has(wanted)) throw new RequestError(409, "key_taken", `The key ${wanted} is taken; ${nextFreeKey(wanted, taken)} is free.`);
	const key = wanted ?? nextFreeKey(deriveKey(input.name), taken);
	const slug = await deps.workspaces.freeSlug(orgId, input.name);
	const storageBucketId = (await deps.storage.defaultBucketRow(orgId))?.id ?? null;
	const seedItems = template && parts.includes("items") ? template.items : [];

	try {
		return await db.transaction(async (tx) => {
			const t = tx as unknown as Db;
			const [row] = await t
				.insert(project)
				.values({ orgId, runnerId: home.id, name: input.name, slug, key, colour: input.colour ?? "blue", templateId: template?.id ?? null, parts, createdBy: userId, storageBucketId })
				.returning();
			const id = row!.id;
			if (machineIds.length) await t.insert(workspaceRunner).values(machineIds.map((runnerId) => ({ workspaceId: id, runnerId, addedBy: userId, source: "settings" as const })));
			if (accounts.length) await t.insert(agentAccountProject).values(accounts.map((a, position) => ({ accountId: a.id, workspaceId: id, userId, provider: a.provider, position })));
			if (secrets.length)
				await t.insert(secretName).values(secrets.map((s) => ({ orgId, projectId: id, name: s.name, sealedScope: s.sealedScope, sealedOwner: s.sealedOwner, sealedName: s.sealedName, visibility: s.visibility })));
			const mainId = input.repos.find((r) => r.main)?.repoId ?? input.repos[0]?.repoId;
			const seen = new Set<string>();
			for (const r of input.repos) {
				if (seen.has(r.repoId)) continue;
				seen.add(r.repoId);
				await t.insert(projectRepo).values({ workspaceId: id, repoId: r.repoId, status: "cloning", branch: r.branch ?? null, isMain: r.repoId === mainId });
			}
			for (const s of seedItems) {
				const number = await allocateItemNumber(t, id);
				await t.insert(item).values({ orgId, projectId: id, number, title: s.title, kind: s.kind === "goal" ? "goal" : "task", body: s.body ?? null, createdBy: userId });
			}
			if (extra) await extra(t, row!);
			const [fresh] = await t.select().from(project).where(eq(project.id, id));
			return {
				row: fresh!,
				repoIds: [...seen],
				site: (template && TEMPLATE_SITES[template.id]) ?? null,
				result: {
					parts,
					templateId: template?.id ?? null,
					repos: [...seen].map((repoId) => ({ repoId, status: "cloning" as const })),
					grants: { machines: machineIds.length, agentAccounts: accounts.length, secrets: secrets.length },
					items: seedItems.length,
				},
			};
		});
	} catch (err) {
		// Another project took the key or the slug between the check and the insert.
		if (isUniqueViolation(err)) throw new RequestError(409, "key_taken", "That key or name was just taken; try again.");
		throw err;
	}
}

/**
 * After the commit: the home is set up on its computer, then each repository is cloned. A clone that fails is marked on
 * its row (`Repos.sync` records it); a home that could not be set up marks every repository still cloning as failed.
 */
export async function finishProject(deps: Pick<CreateProjectDeps, "db" | "workspaces" | "repos" | "links">, row: typeof project.$inferSelect, repoIds: string[], userId: string, site: string | null = null): Promise<void> {
	await deps.workspaces.provision(row);
	const [ws] = await deps.db.select({ status: project.status }).from(project).where(eq(project.id, row.id));
	const cloning = and(eq(projectRepo.workspaceId, row.id), eq(projectRepo.status, "cloning"));
	if (ws?.status !== "ready") {
		await deps.db.update(projectRepo).set({ status: "error", error: "Clone failed: the project's computer could not set it up.", errorAt: new Date() }).where(cloning);
		return;
	}
	if (site && row.runnerId)
		await seedTemplateSite(deps.links, row.runnerId, row.id, site).catch((err: unknown) =>
			console.warn(JSON.stringify({ tag: "template_site_failed", workspaceId: row.id, site, error: err instanceof Error ? err.message : String(err) })),
		);
	if (!repoIds.length) return;
	const rows = await deps.db.select().from(repo).where(inArray(repo.id, repoIds));
	for (const r of rows) {
		await deps.repos.sync(row, r, userId).catch(async (err: unknown) => {
			const error = `Clone failed: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300);
			await deps.db.update(projectRepo).set({ status: "error", error, errorAt: new Date() }).where(and(cloning, eq(projectRepo.repoId, r.id)));
		});
	}
}
