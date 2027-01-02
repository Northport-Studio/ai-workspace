/**
 * `yard research …` in a box (wave 17): the research library as the box's project sees it (its own research, what is
 * shared with it, the org's; research others keep from agents is left out), for the person the box acts for. `show`
 * records a use with the turn's run; `new` and `update` file and revise research; `example add` has the runner copy
 * a folder of the project home into a `.yexample` bundle (the API never reads the files).
 */
import { canEditWorkspace, RequestError, type WorkspaceRole } from "@yard/shared";
import { ResearchCategory, ResearchCreate, ResearchExampleCreate, type ResearchListQuery, ResearchShareBody, ResearchSourceInput } from "@yard/shared/contract";
import type { BoxCliOp } from "@yard/shared/protocol";
import { and, eq, or } from "drizzle-orm";
import type { z } from "zod";
import { project, research, user, type ResearchRow } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { attachChat, researchTarget } from "../chat/attach.ts";
import { itemOfKey } from "../made-by.ts";
import { ensureObject, objectOfKey } from "../objects.ts";
import type { WorkspaceRow } from "../workspace-scope.ts";
import { exampleDto, projectLibrary, researchAccess, researchDetail } from "./library.ts";
import { addExample, createResearch, patchResearch, recordUse, replaceSources, shareResearch } from "./write.ts";

type ResearchOp = Extract<BoxCliOp, { op: `research.${string}` }>;
export const isResearchOp = (request: BoxCliOp): request is ResearchOp => request.op.startsWith("research.");

interface Caller {
	workspace: WorkspaceRow;
	role: WorkspaceRole;
	userId: string;
	kind: "turn" | "terminal";
	/** The turn's id when `kind` is `turn`: the run a use is recorded with. */
	ref: string;
	container: string | null;
}

/**
 * `schema` read from what the box sent (an `example.json`, a `--source`): a 400 that says what is wrong, not the
 * "something went wrong" a thrown ZodError becomes in `box.call`.
 */
function valid<S extends z.ZodType>(schema: S, value: unknown, what = "the request"): z.output<S> {
	const parsed = schema.safeParse(value);
	if (parsed.success) return parsed.data;
	const issue = parsed.error.issues[0];
	const where = issue?.path.length ? ` (${issue.path.join(".")})` : "";
	throw new RequestError(400, "invalid_request", `${what[0]!.toUpperCase()}${what.slice(1)} is not valid${where}: ${issue?.message ?? "check it"}.`);
}

const short = (r: { id: string; title: string; layer: string; category: string; version: number; stale: boolean; via?: string; summary: string | null; madeIn: { key: string | null; name: string } | null }) => ({
	id: r.id,
	title: r.title,
	layer: r.layer,
	category: r.category,
	version: r.version,
	stale: r.stale,
	via: r.via ?? null,
	summary: r.summary,
	madeIn: r.madeIn?.key ?? r.madeIn?.name ?? null,
});

/** Overview: the summary and the headings; details: the doc; deep: the doc, and the caller also gets examples and uses. */
function atDepth(markdown: string | null, depth: "overview" | "details" | "deep"): string | null {
	if (markdown === null || depth !== "overview") return markdown;
	return markdown
		.split("\n")
		.filter((line) => /^#{1,3}\s/.test(line))
		.join("\n");
}

export async function researchBoxOp(deps: AppDeps, caller: Caller, request: ResearchOp): Promise<unknown> {
	const { db } = deps;
	const ws = caller.workspace;
	const [me] = await db.select().from(user).where(eq(user.id, caller.userId));
	if (!me) throw new RequestError(401, "session_expired");
	const who = { userId: caller.userId };
	const runId = caller.kind === "turn" ? caller.ref : undefined;
	const view = { projectId: ws.id, orgId: ws.orgId, role: caller.role, caller: who, forAgent: true };
	const library = (q: ResearchListQuery) => projectLibrary(db, view, q);
	const mayChange = () => {
		if (!canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", "You have view-only access to this project.");
	};

	/** A research doc the project sees, by id or title. */
	const one = async (ref: string): Promise<ResearchRow> => {
		const all = (await library({})).rows;
		const byId = all.find((s) => s.row.id === ref);
		if (byId) return byId.row;
		const lower = ref.toLowerCase();
		const exact = all.filter((s) => s.row.title.toLowerCase() === lower);
		const found = exact.length ? exact : all.filter((s) => s.row.title.toLowerCase().includes(lower));
		if (found.length === 1) return found[0]!.row;
		if (!found.length) throw new RequestError(404, "research_not_found", `No research "${ref}" here (yard research search finds it).`);
		throw new RequestError(409, "ambiguous", `"${ref}" names ${found.length} research docs: ${found.slice(0, 5).map((s) => `${s.row.id} ${s.row.title}`).join("; ")}. Use the id.`);
	};
	const accessOf = async (row: ResearchRow) => {
		const access = await researchAccess(db, who, row, ws.id);
		if (!access) throw new RequestError(404, "research_not_found", "That research is not open to this project.");
		return access;
	};
	/** The turn's chat is the research's from now on: the chat shows it as a card, and the research page leads to it. */
	const attach = async (row: ResearchRow, verb: "made" | "attached") => {
		const id = runId ? deps.chats.chatOfTurn(runId) : null;
		const chat = id ? await deps.chats.byId(id) : null;
		if (chat && row.objectId && row.homeProjectId === ws.id) await attachChat(deps, chat, researchTarget(row, row.objectId, ws.id), { userId: caller.userId, verb });
	};
	const sourcesOf = (list: { title: string; url?: string; kind?: string }[] | undefined) => (list ?? []).map((s) => valid(ResearchSourceInput, s, "a --source"));

	switch (request.op) {
		case "research.search":
		case "research.list": {
			const scope = request.op === "research.list" ? ({ mine: "mine", shared: "withShared", org: "org" } as const)[request.scope ?? "mine"] : undefined;
			// `list` is this project's own unless --scope says otherwise (as `yard research --help` says); `search` all.
			const out = await library({ q: request.op === "research.search" ? request.query : undefined, layer: request.layer, category: request.category, scope, limit: 50 });
			return { research: out.research.map(short), counts: out.counts };
		}
		case "research.show": {
			const row = await one(request.ref);
			const access = await accessOf(row);
			const detail = await researchDetail(deps, access, who);
			const depth = request.depth ?? "details";
			const useId = await recordUse(deps, row, { projectId: ws.id, runId });
			return {
				research: short(detail),
				pinnedVersion: detail.pinnedVersion ?? null,
				newerVersion: detail.newerVersion ?? false,
				markdown: atDepth(detail.markdown, depth),
				sources: detail.sources,
				examples: depth === "overview" ? [] : detail.exampleList.map((e) => ({ id: e.id, kind: e.kind, title: e.title, path: e.path, status: e.status })),
				related: depth === "deep" ? detail.related : [],
				useId,
			};
		}
		case "research.new": {
			mayChange();
			const body = valid(ResearchCreate, {
				title: request.title,
				layer: request.layer,
				category: request.category,
				tags: request.tags ?? [],
				scope: request.scope ?? "project",
				summary: request.summary,
				markdown: request.markdown,
				sources: request.sources ?? [],
				refreshDays: request.refreshDays,
			});
			const row = await createResearch(deps, ws, body, me, runId ? "agent" : me.id);
			await attach(row, "made");
			return { research: short({ ...row, stale: false, via: row.scope === "org" ? "org" : "own", madeIn: null }) };
		}
		case "research.update": {
			const row = await one(request.ref);
			const access = await accessOf(row);
			if (!access.canEdit) throw new RequestError(403, "forbidden", "This project can read that research but not change it.");
			let next = await patchResearch(deps, row, { markdown: request.markdown, newVersion: true, ...(request.category !== undefined ? { category: valid(ResearchCategory, request.category, "the --category") } : {}), ...(request.summary !== undefined ? { summary: request.summary } : {}) }, me);
			if (request.sources) next = await replaceSources(deps, next, sourcesOf(request.sources));
			await attach(next, "attached");
			return { research: short({ ...next, stale: false, via: access.via, madeIn: null }) };
		}
		case "research.cite": {
			const row = await one(request.ref);
			await accessOf(row);
			let objectId: string | null = null;
			if (request.item) {
				const made = await itemOfKey(db, { user: me }, ws.orgId, request.item);
				objectId = await ensureObject(db, { kind: "item", refId: made.id, orgId: made.orgId, projectId: made.projectId, title: `${made.key} ${made.title}` });
			} else if (request.file) {
				const path = request.file.replace(/^\.\//, "");
				objectId = await objectOfKey(db, ws.id, `file:${path}`);
			}
			const useId = await recordUse(deps, row, { projectId: ws.id, runId, objectId: objectId ?? undefined });
			return { useId, research: row.id, objectId };
		}
		case "research.share": {
			const row = await one(request.ref);
			const access = await accessOf(row);
			if (!access.homeEdit) throw new RequestError(403, "forbidden", "Only editors of the project it lives in can share it.");
			const ids: string[] = [];
			for (const name of request.projects ?? []) {
				const [p] = await db
					.select({ id: project.id })
					.from(project)
					.where(and(eq(project.orgId, ws.orgId), or(eq(project.id, name), eq(project.slug, name.toLowerCase()), eq(project.key, name.toUpperCase()))));
				if (!p) throw new RequestError(404, "project_not_found", `No project ${name} in this org.`);
				ids.push(p.id);
			}
			const next = await shareResearch(deps, row, valid(ResearchShareBody, { scope: request.scope, projects: ids.map((projectId) => ({ projectId, versionMode: request.pinned ? "pinned" : "latest" })) }));
			return { research: next.id, scope: next.scope, projects: ids.length };
		}
		case "research.example.add": {
			const row = await one(request.ref);
			const access = await accessOf(row);
			if (!access.canEdit) throw new RequestError(403, "forbidden", "This project can read that research but not add examples to it.");
			const made = await addExample(
				deps,
				row,
				valid(ResearchExampleCreate, {
					kind: request.kind,
					title: request.title,
					entry: request.entry,
					viewer: request.viewer,
					params: request.params,
					measurements: request.measurements,
					citations: request.citations,
					from: { projectId: ws.id, dir: request.dir.replace(/^\.\//, "").replace(/\/+$/, "") },
				}, "the example (its example.json)"),
				runId ? "agent" : me.id,
				runId ? { run: runId } : undefined,
				async (projectId) => projectId === ws.id,
			);
			return { example: exampleDto(made) };
		}
	}
}
