import { entityChanged, entityRemoved } from "./entities/systems.ts";
import { noteProjectState } from "./subscriptions.ts";
import type { ContextEntity, SetupFailureDetail } from "@yard/shared/contract";
import { compareVersions, containerBranch, followUpDir, mainWorktreeSlug, criteriaAreas, criterionKey, isValidContainerSlug, progressFinished, projectHref, RequestError, slugify, titleFromInstructions } from "@yard/shared";
import type { ProjectPlan } from "@yard/shared/protocol";
import { attachmentsOf } from "./container-attachments.ts";
import { SINGLE_FRAME_FILE_BYTES } from "./file-stream.ts";
import { docHome, docsPlace, sheetPlace } from "./sheets.ts";
import { addBlock, Block, keepsDocs, DEFAULT_HEIGHT, DEFAULT_WIDTH, pageBlockIds, pageFragment, placeInDoc, readDocs, deleteBlocks, docIds, parseDocId, emptySpot, getBlock, getDoc, hasNoteText, noteFragmentName, readBlocks, readEdges, SPEC_FRAGMENT, specLinks, specSummary, updateBlock, pendingComments, prototypeBrief, titleOfBlock } from "@yard/shared/canvas";
import { buildConflictPrompt, nextActivity, resetSteps, type AgentActivity } from "@yard/shared/chat";
import { type AgentChoice, type AgentTodo, type ChatActivity, type ChatBackgroundProcess, type ChatGitEvent, type Container, type ContainerArchive, type ContainerOutputs, type ContainerReport, type ContainerStatus, type ContainerStatusEvent, type FileConflict, type MergeOutputsResult, type CriteriaBreakdown, type OpenCriterion, type ProjectProgress, waitsOn } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown, referencesToGithub, sameMarkdown, titleFromMarkdown } from "@yard/shared/doc";
import { byTab, givenOfSheet } from "./chat/context.ts";
import { workspaceHost } from "./chat/context-host.ts";
import { entitiesOfBody, placeFieldsOf } from "./chat/entities/of-body.ts";
import { trackGiven } from "./container-attachments.ts";
import { mergeManifest, projectContextOf } from "./project-plan.ts";
import { resolveContext } from "@yard/shared/entity";
import { and, asc, count, eq, gte, inArray, isNull, isNotNull, desc, ne, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type * as Y from "yjs";
import { CreateContainerBody } from "@yard/shared/contract";
import { syncLinks } from "./links.ts";
import { appConfig, chat, chatMessage, container, containerCheck, containerCriterion, containerRepo, org, repo, user, workspace, workspaceRepo, type CommitShas, notification } from "../db/schema/index.ts";
import { type CriterionLine, criteriaLines, setCriterion, tickByText, ticksToReapply } from "./criteria.ts";
import { pullHead, pullsRepo, readOnlyError } from "./repos.ts";
import type { AppDeps } from "../deps.ts";
import { CARRY_ON_MARK, type ChatRow, type TurnEnd } from "./chat/engine.ts";
import type { TurnMode } from "../db/schema/index.ts";
import { containerStatusInfo, criteriaHolding, criteriaRanked, criteriaSentence } from "@yard/shared/ui/app/container-status.ts";
import { findPull, getPull, markPullReady, mergePull, openPull, pullBody, pullMergeability, setPullBody, withBaseResults, withOpenCriteria, withRelatedPulls, type Mergeable, updatePull } from "./github/pulls.ts";
import { buildNamePrompt, canName, namedBranch, suggestName, uniqueBranch, type NameInput } from "./naming.ts";
import { followUpEntries, markMergedFrom, markStartedFrom } from "./feedback-inbox.ts";
import { notify, settle, subjects } from "./notify.ts";
import { BLOCK_FAILURES } from "./test-baselines.ts";
import { provisionInput } from "./workspaces.ts";
import { checkParent, childCountsOf, liftChildren, openChildren } from "./sub-projects.ts";
import type { WorkspaceRow } from "./workspace-scope.ts";


/** Runners from this version apply a context plan (`container.applyPlan`, `plan` on `container.create`): linking copies a doc and what it depends on, and the manifest. */
export const MIN_PLAN_VERSION = "0.39.0";
/** The runner that moves a follow-up branch. */
const MIN_FOLLOW_UP_VERSION = "0.43.0";
export type ContainerRow = typeof container.$inferSelect;

/** What a project cut off mid-setup by a restart says. It is set up again by itself once its runner is back. */
const INTERRUPTED = "Yard restarted while this project was being set up. It continues when the computer is back; Retry if it does not.";
/** The live line reaches the pages at most this often. */
const ACTIVITY_MS = 1_000;
/** A project created without starting starts once its spec.md has been left alone this long after an edit. */
const SPEC_EDIT_START_MS = 5_000;
type UserRef = { id: string; name: string; email: string };

/** The only stage changes that exist. Anything else is refused. */
const TRANSITIONS: Record<ContainerStatus, ContainerStatus[]> = {
	creating: ["draft", "ready"],
	// Done from a draft: a project worked on through chat only, marked done by a person or (at its turn's end) its agent.
	draft: ["ready", "done"],
	ready: ["draft", "done"],
	done: ["ready", "draft"],
};

export function assertTransition(from: ContainerStatus, to: ContainerStatus): void {
	if (!TRANSITIONS[from].includes(to)) throw new RequestError(409, "invalid_transition", `A project that is ${from} cannot become ${to}.`);
}

/** JSON with object keys sorted: Postgres `jsonb` does not keep the order they were written in. */
const stableJson = (value: unknown): string => JSON.stringify(value, (_key, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));

/** Whether two parsed progress files say the same (a stored one may be null or missing, and its keys in another order). */
export const sameProgress = (a: ProjectProgress | null | undefined, b: ProjectProgress | null | undefined): boolean => stableJson(a ?? null) === stableJson(b ?? null);

/** What is kept of a check's output, and how many checks per project. */
const CHECK_TAIL = 4096;
const CHECKS_KEPT = 20;

/** At most this many open criteria are kept, each cut to this many characters. */
const OPEN_ITEMS = 20;
const OPEN_CHARS = 200;
const clip = (text: string) => (text.length > OPEN_CHARS ? `${text.slice(0, OPEN_CHARS - 1).trimEnd()}…` : text);

/** The order open criteria are kept and named in: must-haves first, so they are never the ones cut off. */
const RANK = { must: 0, should: 1, nice: 2 } as const;

/** What `countCriteria` returns. */
export interface CountedCriteria {
	done: number;
	total: number;
	skipped: number;
	open: OpenCriterion[];
	openKeys: Set<string>;
	skippedKeys: Set<string>;
	breakdown: CriteriaBreakdown;
}

/**
 * Ticked and total acceptance criteria: the task-list items in a spec, not those in a fenced code block (an example
 * of a file the spec describes). `open` is the text of each unticked one (without its priority mark and trailing tags),
 * with the reason the agent gave in an `Open: …` sub-bullet under it (see the implement prompt), when there is one, its
 * priority, area and tags: must-haves first, then shoulds, then nice-to-haves, each in the spec's order.
 * `skipped` holds the keys (`criterionKey`) of the criteria someone skipped: an unticked one among them is counted in
 * `skipped` and `skippedKeys`, not in `open` or `openKeys`; a ticked one is met. `breakdown` counts them by priority,
 * area and tag (`criteriaAreas`).
 */
export function countCriteria(spec: string, skipped: Iterable<string> = []): CountedCriteria {
	let done = 0;
	let total = 0;
	const open: OpenCriterion[] = [];
	/** Every unticked criterion, past the ones kept in `open` too (`criterionKey`). */
	const openKeys = new Set<string>();
	const skips = new Set(skipped);
	const skippedKeys = new Set<string>();
	const metas = criteriaAreas(spec);
	const states: ("met" | "open" | "skipped")[] = [];
	/** The unticked item whose sub-bullets are being read, and how deep it is indented. */
	let last: { item: OpenCriterion; indent: number } | null = null;
	/** The fence of the code block being skipped (```` ``` ```` or `~~~`, maybe longer), null outside one. */
	let fence: string | null = null;
	for (const line of spec.split("\n")) {
		const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fence) {
			if (marker && marker[0] === fence[0] && marker.length >= fence.length && !line.trim().slice(marker.length).trim()) fence = null;
			continue;
		}
		if (marker) {
			fence = marker;
			last = null;
			continue;
		}
		const item = /^(\s*)[-*+] \[( |x|X)\]\s*(.*)$/.exec(line);
		if (item) {
			const meta = metas[total];
			total++;
			last = null;
			if (item[2] !== " ") {
				done++;
				states.push("met");
				continue;
			}
			if (skips.has(criterionKey(item[3]!))) {
				skippedKeys.add(criterionKey(item[3]!));
				states.push("skipped");
				continue;
			}
			states.push("open");
			openKeys.add(criterionKey(item[3]!));
			const entry: OpenCriterion = { text: clip(meta?.text ?? item[3]!.trim()), reason: null, blocked: null, priority: meta?.priority ?? "must", area: meta?.area ?? null, tags: meta?.tags ?? [] };
			open.push(entry);
			last = { item: entry, indent: item[1]!.length };
			continue;
		}
		if (!last || !line.trim()) continue;
		const sub = /^(\s*)[-*+] (?:\*\*|__)?Open:(?:\*\*|__)?\s*(.*)$/i.exec(line);
		if (sub && sub[1]!.length > last.indent) {
			if (!last.item.reason) last.item.reason = clip(sub[2]!.replace(/^(\*\*|__)\s*/, "").trim()) || null;
		} else if ((/^\s*/.exec(line)?.[0].length ?? 0) <= last.indent) last = null;
	}
	const kept = open
		.map((item, i) => ({ item, i }))
		.sort((a, b) => RANK[a.item.priority ?? "must"] - RANK[b.item.priority ?? "must"] || a.i - b.i)
		.slice(0, OPEN_ITEMS)
		.map(({ item }) => item);
	return { done, total, skipped: skippedKeys.size, open: kept, openKeys, skippedKeys, breakdown: criteriaBreakdown(metas, states) };
}

/** A spec's criteria counted by priority, area and tag, from `criteriaAreas` and each one's state. */
export function criteriaBreakdown(metas: { area: string | null; priority: "must" | "should" | "nice"; tags: string[] }[], states: ("met" | "open" | "skipped")[]): CriteriaBreakdown {
	const count = () => ({ done: 0, total: 0, skipped: 0 });
	const priorities = { must: count(), should: count(), nice: count() };
	const areas = new Map<string | null, CriteriaBreakdown["areas"][number]>();
	const tags = new Map<string, { tag: string; open: number; total: number }>();
	metas.forEach((meta, i) => {
		const state = states[i] ?? "open";
		const p = priorities[meta.priority];
		p.total++;
		if (state === "met") p.done++;
		if (state === "skipped") p.skipped++;
		const area = areas.get(meta.area) ?? { name: meta.area, done: 0, total: 0, skipped: 0, mustOpen: 0 };
		area.total++;
		if (state === "met") area.done++;
		if (state === "skipped") area.skipped++;
		if (state === "open" && meta.priority === "must") area.mustOpen++;
		areas.set(meta.area, area);
		for (const name of meta.tags) {
			const tag = tags.get(name) ?? { tag: name, open: 0, total: 0 };
			tag.total++;
			if (state === "open") tag.open++;
			tags.set(name, tag);
		}
	});
	return { marked: metas.some((meta) => meta.priority !== "must"), priorities, areas: [...areas.values()], tags: [...tags.values()].sort((a, b) => a.tag.localeCompare(b.tag)) };
}

/** An open criterion stored before priorities came in: a must-have, outside any area, without tags. */
const withCriterionDefaults = (item: OpenCriterion) => ({ ...item, blocked: item.blocked ?? null, priority: item.priority ?? "must", area: item.area ?? null, tags: item.tags ?? [] });

/** The keys (`criterionKey`) of a project's skipped criteria, for `countCriteria`. */
const skippedKeysOf = (row: Pick<ContainerRow, "criteriaSkipped">) => (row.criteriaSkipped ?? []).map((item) => criterionKey(item.text));

/** A criterion left open only because the base branch fails too: recorded by `yard tests compare --for`, or said in its `Open:` reason. */
export const isBlockedCriterion = (item: OpenCriterion) => !!item.blocked || /blocked by (the )?base branch/i.test(item.reason ?? "");

/** How a criterion blocked by its base branch is named: `blocked by base branch (3 failures on main)`. */
export const blockedText = (b: { count: number; branch: string }) => `blocked by base branch (${b.count} ${b.count === 1 ? "failure" : "failures"} on ${b.branch})`;

/** What the "is done" notification says when criteria are still open: which ones, and what to do. */
export function openCriteriaText(open: OpenCriterion[], count: number): string {
	const listed = open.slice(0, 3).map((item) => {
		const why = item.blocked ? blockedText(item.blocked) : item.reason;
		return `“${item.text}”${why ? ` (${why})` : ""}`;
	});
	const more = count > listed.length ? `, and ${count - listed.length} more` : "";
	return `The agent finished, but ${count === 1 ? "a criterion is" : "criteria are"} not ticked: ${listed.join("; ")}${more}. Continue working on ${count === 1 ? "it" : "them"}, or accept the project as it is before merging.`;
}

/**
 * The title of the notification sent when the agent finishes: "is done" only when no criterion that holds the merge
 * is open (every one, or every must-have of a spec that ranks them); with some open, `“X” finished · 10/11 · 1 criterion open`.
 */
/** A pull request's title in a chain of follow-ups: `[2/3] Title`. */
function partTitle(title: string, link: { part: number | null; repoId: string }, rows: { link: { part: number | null; repoId: string } }[]): string {
	if (!link.part) return title;
	const total = rows.filter((r) => r.link.repoId === link.repoId && r.link.part).length;
	return total > 1 ? `[${link.part}/${total}] ${title}` : title;
}

export function finishedTitle(title: string, criteria: { done: number; total: number; skipped?: number; breakdown?: CriteriaBreakdown | null }): string {
	const open = criteriaHolding(criteria);
	if (open === 0) return `“${title}” is done`;
	if (criteriaRanked(criteria)) return `“${title}” finished · ${criteria.done}/${criteria.total} · ${open} ${open === 1 ? "must-have" : "must-haves"} open`;
	return `“${title}” finished · ${criteria.done}/${criteria.total} · ${open} ${open === 1 ? "criterion" : "criteria"} open`;
}

/** What "Continue working" on the open criteria asks of the agent. */
export function openCriteriaMessage(open: OpenCriterion[]): string {
	const listed = open
		.map((item) => `- ${item.text}${item.blocked ? `\n  (${blockedText(item.blocked)}: Yard re-checks it when ${item.blocked.branch} moves; do not chase those failures)` : item.reason ? `\n  (it was left open: ${item.reason})` : ""}`)
		.join("\n");
	return `Work on the acceptance criteria that are still open in spec.md:\n\n${listed}\n\nTick each one as soon as it is met and verified, with \`yard criteria tick <n> --note "<how>"\` (\`yard criteria\` lists the numbers; ticking \`- [x]\` in spec.md by hand still counts), and run the checks that verify it with \`yard check -- <command>\`. If one still cannot be met or verified, leave it unticked, update its reason with \`yard criteria open <n> "<reason>"\`, and say so in your summary.`;
}

/** How many times in a row an agent that stopped early is asked to carry on without ticking a criterion in between. */
export const MAX_CARRY_ONS = 2;

/** What an agent that stopped early with criteria open is told in the turn that carries on. */
export function carryOnMessage(open: OpenCriterion[]): string {
	return `${CARRY_ON_MARK} Ending a turn ends the work: Yard does not wait for a "still waiting" reply, and background subagents that were still running ended with it. Check git status and git log in the worktrees and what your subagents left, finish what is left without redoing what is done, and bring \`.yard/progress.md\` up to date. Do not end this turn until every criterion is ticked or left open with a reason, or the progress file says \`state: blocked\` with your question.\n\n${openCriteriaMessage(open)}`;
}

/** The same value reads the same whatever order its keys are in: a jsonb column gives them back in an order of its own. */
const canonical = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) => (item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : item));

/**
 * A project's setup failure as a person reads it: the step that failed, then why. Causes Yard knows are said in plain
 * words with what to do; anything else keeps the runner's own message.
 */
export function setupErrorText(step: string, err: unknown): string {
	const code = (err as { code?: string } | null)?.code;
	const message = err instanceof Error ? err.message : String(err);
	const detail = (err as { detail?: SetupFailureDetail } | null)?.detail;
	// git's own words, quoted after any sentence Yard puts in their place: a guess must never hide what git said.
	const said = gitLine(detail?.output) ?? (code?.startsWith("git_lfs_") ? message.replace(/^git \S+ failed: /, "").slice(0, 300) : null);
	const quoting = (text: string) => (said && !text.includes(said) ? `${text} (git said: ${said})` : text);
	// Stopped by the runner's time limit: what a killed git printed last says nothing about why.
	if (code === "git_timeout") return `${step}: ${message} A very large checkout can take that long; retry, and if it happens again send the Details.`;
	if (code === "home_missing" || /files are missing on its (runner|computer)/i.test(message)) return `${step}: this workspace's files are missing on its computer. Reset them from the workspace's page (Reset workspace files), then retry.`;
	if (code === "runner_offline" || /(runner|computer) is offline|(runner|computer) disconnected/i.test(message)) return `${step}: the computer went offline. Retry once it is back.`;
	if (code === "agent_not_connected" || /(claude|codex|cursor-agent)(\.exe)?['"]?: (command )?not found|no agent cli/i.test(message)) return `${step}: no agent CLI is installed on the computer. Install Claude Code or Codex there (yard runner doctor --fix), then retry.`;
	// Git LFS failures by what git-lfs said (runner 0.55.0+): "install git-lfs" only when it is really missing.
	if (code === "git_lfs_missing") return quoting(`${step}: git-lfs is not installed where Yard runs git on the computer${detail?.path ? " (its PATH is under Details)" : ""}. Install it on the computer (with Git for Windows' Git LFS, or winget install --id GitHub.GitLFS -e, brew install git-lfs, apt install git-lfs), then retry.`);
	if (code === "git_lfs_auth") return quoting(`${step}: GitHub refused the Git LFS download for this repository. Check that Yard's GitHub access covers it, then retry.`);
	if (code === "git_lfs_not_found") return quoting(`${step}: some Git LFS files of this repository are not on GitHub (they were pushed without their LFS objects). Push them from a machine that has them (git lfs push --all origin), then retry.`);
	if (code === "git_lfs_other") return quoting(`${step}: Git LFS could not check out the files.`);
	return quoting(`${step}: ${message}`);
}

/** A direct checkout on the workspace branch itself (`main`): only a person's Push to main pushes it. */
export function onWorkspaceBranch(link: { mode: string; directBranch: string | null }): boolean {
	return link.mode === "direct" && link.directBranch !== "new";
}

/** A push the remote refused (branch protection, newer commits there), as git words it, rather than a broken one. */
export function pushRefused(message: string): boolean {
	return /\[(remote )?rejected\]|protected branch|GH0\d\d|declined|pre-receive hook/i.test(message);
}

/** The line of git's output that says what went wrong: the last `fatal:` or `error:` line, else the last line. */
export function gitLine(output: string | undefined): string | null {
	const lines = (output ?? "")
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
	return ([...lines].reverse().find((line) => /^(fatal|error):/i.test(line)) ?? lines.at(-1))?.slice(0, 300) ?? null;
}

/** A setup failure's detail as stored: at most 8 KB, the output cut from its start (git's last lines matter most). */
export function storedDetail(detail: SetupFailureDetail | undefined): SetupFailureDetail | null {
	if (!detail) return null;
	const out = { ...detail };
	while (JSON.stringify(out).length > 8192 && out.output) out.output = out.output.slice(Math.ceil(out.output.length / 4));
	if (JSON.stringify(out).length > 8192) out.path = out.path?.slice(0, 1000);
	return out;
}

/**
 * Task containers: an isolated directory, box and set of worktrees per task,
 * with a spec the agent drafts and then implements, or (`direct`) with no
 * spec, worked on as soon as it is set up. This class owns the
 * rows and the stage machine; the runner owns the files.
 */
export class Containers {
	private readonly refreshing = new Map<string, ReturnType<typeof setTimeout>>();
	/** Runners that answered that they cannot scan a project's checkouts (an older build); said once each. */
	private readonly scanUnsupported = new Set<string>();
	/** `<containerId>:<repoId>` checkouts of read-only repositories already reported as not adopted. */
	private readonly adoptRefused = new Set<string>();
	/** `<runnerId>:<workspaceId>` pairs already reported as missing on their runner. */
	private readonly missingOnRunner = new Set<string>();
	private prSweep: ReturnType<typeof setInterval> | null = null;
	private retentionSweep: ReturnType<typeof setInterval> | null = null;
	/** A pull request of a project changed state (opened, merged, closed). */
	readonly prChanged: ((row: ContainerRow) => void)[] = [];
	/** Container documents edited a moment ago, waiting for the edits to pause (`startOnSpecEdit`). */
	private readonly specEdits = new Map<string, ReturnType<typeof setTimeout>>();
	/** spec.md of a container document as it was when Yard itself added to its canvas (`yard project note|message`): that edit starts nothing. */
	private readonly specAtOwnEdit = new Map<string, string>();
	/** What each running agent is doing right now. Live only: gone when the turn ends, never stored. */
	private readonly activity = new Map<string, { now: AgentActivity; sentAt: number; timer: ReturnType<typeof setTimeout> | null }>();
	/** What each project being set up is doing now (`provision`), and the clone it waits for. Live only: gone once it is set up, never stored. */
	private readonly setupSteps = new Map<string, { text: string; workspaceId: string; clone?: string }>();
	/** Background work still running per project, as last told by its chats: what `container.status` carries. */
	private readonly backgrounds = new Map<string, ChatBackgroundProcess[]>();
	/** The task of each running agent's plan that is in progress (its working step), to see when the next one begins. Gone with the activity. */
	private readonly workingStep = new Map<string, string | null>();
	/** Who pushed a project's branch from Yard just now (`<container>:<repo>`), so the push line the next measure finds names them. */
	private readonly pushers = new Map<string, { name: string; at: number }>();
	/** Each project is measured by one refresh at a time (`refresh`). */
	private readonly measures = new Map<string, Promise<unknown>>();
	/** Per project, how many times in a row its agent was asked to carry on, and the criteria ticked when last asked. */
	private readonly carryOns = new Map<string, { count: number; done: number }>();
	/** Each project's spec criteria are read by one refresh at a time (`readCriteria`). */
	private readonly criteriaReads = new Map<string, Promise<unknown>>();
	/** Each project's pull request descriptions are rewritten one run at a time (`syncCriteriaPulls`, `syncTestPulls`). */
	private readonly criteriaPulls = new Map<string, Promise<void>>();

	constructor(private readonly deps: AppDeps) {}

	async byId(id: string): Promise<ContainerRow | null> {
		return (await this.deps.db.select().from(container).where(and(eq(container.id, id), isNull(container.deletedAt))))[0] ?? null;
	}

	async bySlug(workspaceId: string, slug: string): Promise<ContainerRow | null> {
		return (await this.deps.db.select().from(container).where(and(eq(container.workspaceId, workspaceId), eq(container.slug, slug), isNull(container.deletedAt))))[0] ?? null;
	}

	/** Open containers. Closed ones are listed separately. */
	async list(workspaceId: string): Promise<ContainerRow[]> {
		const rows = await this.deps.db.select().from(container).where(and(eq(container.workspaceId, workspaceId), isNull(container.deletedAt), isNull(container.closedAt))).orderBy(container.createdAt);
		return Promise.all(rows.map((row) => this.withoutFrame(row)));
	}

	async listClosed(workspaceId: string): Promise<ContainerRow[]> {
		return this.deps.db.select().from(container).where(and(eq(container.workspaceId, workspaceId), isNull(container.deletedAt), isNotNull(container.closedAt))).orderBy(desc(container.closedAt));
	}

	/** The project's repositories with their branch and pull request rows. */
	reposOf(containerId: string) {
		return this.repoRows(containerId);
	}

	/**
	 * A project's worktrees in the order they deploy (those with no number after, by name; a follow-up after what it
	 * follows). `repo.slug` is the checkout's directory: a follow-up's differs from the repository's (`mainWorktreeSlug`).
	 */
	private async repoRows(containerId: string) {
		return (await this.repoRowsOf([containerId])).get(containerId) ?? [];
	}

	/** `repoRows` of many projects in one query, by project. */
	private async repoRowsOf(containerIds: readonly string[]) {
		const byContainer = new Map<string, { link: typeof containerRepo.$inferSelect; repo: typeof repo.$inferSelect }[]>();
		if (!containerIds.length) return byContainer;
		const rows = await this.deps.db.select({ link: containerRepo, repo }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(inArray(containerRepo.containerId, [...containerIds])).orderBy(sql`${containerRepo.deployOrder} nulls last`, repo.slug, sql`${containerRepo.part} nulls first`);
		for (const { link, repo: r } of rows) {
			const list = byContainer.get(link.containerId) ?? [];
			list.push({ link, repo: link.dir ? { ...r, slug: link.dir } : r });
			byContainer.set(link.containerId, list);
		}
		return byContainer;
	}

	async toDto(row: ContainerRow): Promise<Container> {
		return (await this.toDtos([row]))[0]!;
	}

	/**
	 * The `Container` of each row, in order. Each thing a project shows beside its row is read for all of them in one
	 * query, not one per project: listing a workspace's hundreds of projects stays a dozen queries.
	 */
	async toDtos(rows: readonly ContainerRow[]): Promise<Container[]> {
		if (!rows.length) return [];
		const { db, chats } = this.deps;
		const ids = rows.map((r) => r.id);
		const creatorIds = [...new Set(rows.flatMap((r) => (r.createdBy ? [r.createdBy] : [])))];
		const [reposOf, creators, backgrounds, criteria, childCounts, places, apps, attachments] = await Promise.all([
			this.repoRowsOf(ids),
			creatorIds.length ? db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, creatorIds)) : [],
			chats.containerBackgrounds(ids),
			this.storedCriteriaOf(ids),
			childCountsOf(db, ids),
			this.deps.mergeQueue.placesOf(rows),
			db.select({ containerId: appConfig.containerId, n: count() }).from(appConfig).where(and(eq(appConfig.scope, "container"), inArray(appConfig.containerId, ids), eq(appConfig.disabled, false))).groupBy(appConfig.containerId),
			attachmentsOf(db, ids),
		]);
		const primaries = new Map<string, ChatRow>();
		for (const workspaceId of new Set(rows.map((r) => r.workspaceId))) for (const [id, c] of await chats.primaries(workspaceId, rows.filter((r) => r.workspaceId === workspaceId))) primaries.set(id, c);
		const appCounts = new Map(apps.map((a) => [a.containerId, a.n]));
		const creatorOf = new Map(creators.map((u) => [u.id, u]));
		return Promise.all(rows.map((row) => this.dtoOf(row, { repos: reposOf.get(row.id) ?? [], creator: row.createdBy ? creatorOf.get(row.createdBy) : undefined, background: backgrounds.get(row.id) ?? [], criteria: criteria.get(row.id) ?? { ticks: [], lastCheck: null }, chatId: primaries.get(row.id)!.id, childCount: childCounts.get(row.id) ?? { open: 0, total: 0 }, mergeQueue: places.get(row.id) ?? null, projectApps: appCounts.get(row.id) ?? 0, attachments: attachments.get(row.id) ?? [] })));
	}

	private async dtoOf(
		row: ContainerRow,
		read: { repos: Awaited<ReturnType<Containers["repoRows"]>>; creator: { id: string; name: string } | undefined; background: ChatBackgroundProcess[]; criteria: Pick<Container["criteria"], "ticks" | "lastCheck">; chatId: string; childCount: Container["childCount"]; mergeQueue: Container["mergeQueue"]; projectApps: number; attachments: Container["attachments"] },
	): Promise<Container> {
		const { repos, creator } = read;
		return {
			id: row.id,
			workspaceId: row.workspaceId,
			slug: row.slug,
			title: row.title,
			instructions: row.instructions,
			flow: row.flow,
			checkoutMode: row.checkoutMode ?? null,
			status: row.status,
			agentState: row.agentState,
			error: row.error,
			errorAuth: row.errorAuth,
			errorDetail: row.errorDetail ?? null,
			activity: this.activityOf(row),
			setup: this.setupOf(row),
			plan: row.plan,
			background: read.background,
			testRuns: await this.deps.testRuns.forContainer(row.workspaceId, row.id),
			progress: row.progress ?? null,
			reportAt: row.report ? (row.reportAt?.toISOString() ?? null) : null,
			criteria: { done: row.criteriaDone, total: row.criteriaTotal, open: row.criteriaOpen.map(withCriterionDefaults), skipped: row.criteriaSkipped ?? [], breakdown: row.criteriaBreakdown ?? null, acceptedAt: row.criteriaAcceptedAt?.toISOString() ?? null, ...read.criteria },
			chatId: read.chatId,
			blockId: row.blockId,
			links: row.links,
			chatLogBlockId: row.chatLogBlockId,
			specBlockId: row.specBlockId,
			sourceSheetId: row.sourceSheetId,
			sourceDocId: row.sourceDocId,
			linkedItems: row.linkedItems ?? [],
			context: row.context ?? [],
			closedAt: row.closedAt?.toISOString() ?? null,
			parentId: row.parentId ?? null,
			childCount: read.childCount,
			unstarted: row.unstarted,
			convertedAt: row.convertedAt?.toISOString() ?? null,
			agent: { provider: row.provider, model: row.model, effort: row.effort },
			limits: { cpus: row.limitCpus, memoryMb: row.limitMemoryMb, shmMb: row.shmMb },
			verificationDepth: row.verificationDepth ?? null,
			mergeQueue: read.mergeQueue,
			review: row.review ? (({ fingerprint: _read, ...shown }) => shown)(row.review) : null,
			repos: repos.map(({ link, repo: r }) => ({
				repoId: r.id,
				slug: r.slug,
				linkId: link.id,
				repoSlug: mainWorktreeSlug(r.slug),
				deployOrder: link.deployOrder,
				followsId: link.followsId,
				part: link.part,
				autoRebase: link.autoRebase,
				fullName: r.fullName,
				mode: link.mode,
				directBranch: link.directBranch ?? null,
				branch: link.branch,
				base: link.base,
				additions: link.stats?.additions ?? 0,
				deletions: link.stats?.deletions ?? 0,
				commits: link.stats?.commits ?? 0,
				dirty: link.stats?.dirty ?? 0,
				pushed: link.stats?.pushed ?? false,
				unpushed: link.stats?.unpushed ?? 0,
				aheadBase: link.stats?.aheadBase ?? 0,
				behindBase: link.stats?.behindBase ?? 0,
				upstreamBehind: link.stats?.upstreamBehind ?? 0,
				operation: link.stats?.operation ?? null,
				conflicted: link.stats?.conflicted ?? [],
				worktreeRemoved: !!link.stats?.removed,
				checkedOut: !!link.stats && !link.stats.removed,
				pr: link.prNumber && link.prUrl && link.prState ? { number: link.prNumber, url: link.prUrl, state: link.prState, mergeable: link.prState === "open" ? (link.prMergeable ?? "unknown") : "unknown", draft: link.prState === "open" && link.prDraft } : null,
			})),
			additions: row.additions,
			deletions: row.deletions,
			projectApps: read.projectApps,
			attachments: read.attachments,
			createdBy: creator ?? null,
			createdAt: row.createdAt.toISOString(),
			updatedAt: row.updatedAt.toISOString(),
		};
	}

	/** Tells everyone in the workspace to read the project again (its place in the merge queue changed). */
	announceRow(row: ContainerRow): void {
		this.announce(row);
	}

	private announce(row: ContainerRow, deleted = false, tick = false): void {
		const background = this.backgrounds.get(row.id);
		const payload: ContainerStatusEvent = { workspaceId: row.workspaceId, containerId: row.id, slug: row.slug, status: row.status, agentState: row.agentState, error: row.error, errorAuth: row.errorAuth, errorDetail: row.errorDetail ?? null, activity: this.activityOf(row), setup: this.setupOf(row), ...(background ? { background } : {}), ...(tick ? { tick: true } : {}), ...(deleted ? { deleted: true } : {}), ...(row.closedAt ? { closed: true } : {}) };
		this.deps.broker.publish(`ws:${row.workspaceId}`, "container.status", payload);
		// The project entity changed (renamed, its state): search finds it by its title and slug, open tabs hear
		// `entity.changed`; a tick changes nothing they read. A deleted project also leaves every link it was on.
		if (!tick)
			void (
				deleted
					? entityRemoved(this.deps, row.workspaceId, `project:${row.id}`)
					: entityChanged(this.deps, { workspaceId: row.workspaceId, id: `project:${row.id}`, event: "component.set", search: { title: row.title, body: row.slug, updatedAt: row.updatedAt } })
			).catch(() => {});
		// The project settling into a state is news for its owner and contributors (their unread dots).
		if (!tick && !deleted)
			void noteProjectState(this.deps.db, row)
				.then((news) => news && this.deps.broker.publish(`ws:${row.workspaceId}`, "unread.changed", { workspaceId: row.workspaceId, keys: [`project:${row.id}`] }))
				.catch(() => {});
	}

	/** The step setup is at, while the project is set up: a clone it waits for says how far it is ("Cloning acme/web (42%)"). */
	private setupOf(row: ContainerRow): string | null {
		const step = row.status === "creating" ? this.setupSteps.get(row.id) : undefined;
		if (!step) return null;
		const clone = step.clone ? this.deps.repos.progressOf(row.workspaceId, step.clone) : null;
		return clone ? `${step.text} (${clone.phase === "lfs" ? "LFS files, " : clone.phase === "checkout" ? "checking out, " : ""}${clone.percent}%)` : step.text;
	}

	/** Setup moved on to `text` (null: it is over): everyone looking at the project hears it at once. */
	private async setupAt(row: ContainerRow, text: string | null, clone?: string): Promise<void> {
		if (text) this.setupSteps.set(row.id, { text, workspaceId: row.workspaceId, ...(clone ? { clone } : {}) });
		else if (!this.setupSteps.delete(row.id)) return;
		const now = await this.byId(row.id).catch(() => null);
		// Only the step moved: a tick. Past setup (draft, ready) the event that moved it on said there is no step already.
		if (now?.status === "creating") this.announce(now, false, true);
	}

	/** The live line of a project whose agent runs. */
	private activityOf(row: ContainerRow): AgentActivity | null {
		return row.agentState === "running" ? (this.activity.get(row.id)?.now ?? null) : null;
	}

	/** A step of the project's turn started or finished: everyone looking at the project hears it, at most once per `ACTIVITY_MS`. */
	private onActivity(containerId: string, step: ChatActivity): void {
		const entry = this.activity.get(containerId) ?? { now: nextActivity(null, step), sentAt: 0, timer: null };
		entry.now = nextActivity(this.activity.has(containerId) ? entry.now : null, step);
		this.activity.set(containerId, entry);
		this.tickActivity(containerId, entry);
	}

	/** Announces the project's activity, at most once per `ACTIVITY_MS`. */
	private tickActivity(containerId: string, entry: { now: AgentActivity; sentAt: number; timer: ReturnType<typeof setTimeout> | null }): void {
		if (entry.timer) return;
		const send = () => {
			entry.timer = null;
			entry.sentAt = Date.now();
			void this.byId(containerId)
				.then((row) => {
					if (row && row.agentState === "running" && this.activity.get(containerId) === entry) this.announce(row, false, true);
				})
				.catch(() => {});
		};
		const wait = entry.sentAt + ACTIVITY_MS - Date.now();
		if (wait <= 0) send();
		else entry.timer = setTimeout(send, wait);
	}

	private clearActivity(containerId: string): void {
		const entry = this.activity.get(containerId);
		if (entry?.timer) clearTimeout(entry.timer);
		this.activity.delete(containerId);
		this.workingStep.delete(containerId);
	}

	/** The plan changed: when another task is now in progress, the steps listed so far belonged to the one before and are dropped. */
	private onPlan(containerId: string, todos: AgentTodo[]): void {
		const task = todos.find((todo) => todo.status === "in_progress")?.text.trim() || null;
		const before = this.workingStep.get(containerId);
		this.workingStep.set(containerId, task);
		if (before === undefined || before === task) return;
		const entry = this.activity.get(containerId);
		if (!entry || entry.now.steps.length === 0) return;
		entry.now = resetSteps(entry.now)!;
		this.tickActivity(containerId, entry);
	}

	private async set(id: string, values: Partial<ContainerRow>, options: { quiet?: boolean } = {}): Promise<ContainerRow> {
		// A new error (or none) is not a sign-in problem unless it says so.
		if ("error" in values && !("errorAuth" in values)) values = { ...values, errorAuth: false };
		// The detail belongs to the error it came with: a new error (or none) without one clears it.
		if ("error" in values && !("errorDetail" in values)) values = { ...values, errorDetail: null };
		const before = values.status ? (await this.deps.db.select({ status: container.status }).from(container).where(eq(container.id, id)))[0]?.status : undefined;
		const [row] = await this.deps.db.update(container).set(values).where(eq(container.id, id)).returning();
		if (!row) throw new RequestError(404, "container_not_found");
		if (!options.quiet) this.announce(row);
		if (values.status && before !== row.status) {
			for (const hook of this.statusHooks) void hook(row, before ?? null).catch((err) => console.error(JSON.stringify({ tag: "project_status_hook_failed", containerId: row.id, error: String(err) })));
		}
		return row;
	}

	/** Called when a project's status changes (mods' `on: [project.ready]` actions, `lib/mods/project-events.ts`). Never awaited by the change. */
	readonly statusHooks: ((row: ContainerRow, before: ContainerRow["status"] | null) => Promise<void>)[] = [];

	/** The workspace's reviewer on the project's diff (`DiffReviewer`): stored and told to everyone with the project open. */
	setReview(id: string, review: ContainerRow["review"]): Promise<ContainerRow> {
		return this.set(id, { review });
	}

	private async workspaceOf(row: ContainerRow): Promise<WorkspaceRow> {
		return (await this.deps.db.select().from(workspace).where(eq(workspace.id, row.workspaceId)))[0]!;
	}

	/** The workspace's runner, or a 409 when it cannot be reached. */
	private runnerOf(ws: WorkspaceRow): string {
		if (ws.status !== "ready" || !ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline, so it is read-only.");
		return ws.runnerId;
	}

	/** A slug no live project of the workspace has, for a project made elsewhere (`convertOldChats`). */
	freeSlugFor(workspaceId: string, title: string): Promise<string> {
		return this.freeSlug(workspaceId, title);
	}

	private async freeSlug(workspaceId: string, title: string): Promise<string> {
		const base = slugify(title, 24) || "task";
		for (let i = 0; i < 50; i++) {
			const candidate = i === 0 ? base : `${base}-${i + 1}`;
			if (isValidContainerSlug(candidate) && !(await this.bySlug(workspaceId, candidate))) return candidate;
		}
		return `task-${Date.now().toString(36)}`;
	}

	/** Where in the web app a container is, for notifications. */
	async href(row: ContainerRow): Promise<string> {
		const [place] = await this.deps.db.select({ ws: workspace.slug, org: org.slug }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(eq(workspace.id, row.workspaceId));
		return place ? projectHref(place.org, place.ws, row.slug) : "/app";
	}

	// ---- direct checkouts --------------------------------------------------------------

	/** The open project holding a workspace's clone directly (`workspace_repo.direct_container_id`); a closed or deleted holder holds nothing. */
	async directHolder(workspaceId: string, repoId: string): Promise<{ id: string; title: string; slug: string } | null> {
		const [held] = await this.deps.db
			.select({ id: container.id, title: container.title, slug: container.slug, closedAt: container.closedAt, deletedAt: container.deletedAt })
			.from(workspaceRepo)
			.innerJoin(container, eq(container.id, workspaceRepo.directContainerId))
			.where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.repoId, repoId)));
		return held && !held.closedAt && !held.deletedAt ? { id: held.id, title: held.title, slug: held.slug } : null;
	}

	/** Takes a clone for a project: true when it is now this project's (it was free, held by it already, or held by one that is gone). */
	async claimDirect(workspaceId: string, repoId: string, containerId: string): Promise<boolean> {
		const holder = await this.directHolder(workspaceId, repoId);
		if (holder && holder.id !== containerId) return false;
		const [current] = await this.deps.db.select({ id: workspaceRepo.directContainerId }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.repoId, repoId)));
		// Compare-and-set on what was read, so two projects taking a free clone at once cannot both have it.
		const taken = await this.deps.db
			.update(workspaceRepo)
			.set({ directContainerId: containerId })
			.where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.repoId, repoId), current?.id ? eq(workspaceRepo.directContainerId, current.id) : isNull(workspaceRepo.directContainerId)))
			.returning({ id: workspaceRepo.repoId });
		return taken.length > 0;
	}

	/** A project lets go of every clone it holds directly (closing, deleting, or a failed create). */
	async releaseDirect(containerId: string): Promise<void> {
		await this.deps.db.update(workspaceRepo).set({ directContainerId: null }).where(eq(workspaceRepo.directContainerId, containerId));
	}

	// ---- creating ----------------------------------------------------------------------

	async create(ws: WorkspaceRow, creator: UserRef, body: z.infer<typeof CreateContainerBody>, opts: { /** spec.md starts as the instructions, the draft people see before the project starts (`yard project create`). */ instructionsAsSpec?: boolean; /** The caller made each `base` on GitHub itself just now (a goal's base branches): not checked again. */ basesMade?: boolean; /** Asked from a box (`yard project create`, `yard goal project add`): GitHub is read with the installation's token only, never the person's (`repos.boxReadToken`). */ fromBox?: boolean } = {}): Promise<ContainerRow> {
		const { db, rooms, chats, agents } = this.deps;
		const runnerId = this.runnerOf(ws);
		const start = body.start !== false;
		// Fail now, not after the container exists, when nobody could write the spec. A project that is not started
		// needs no agent yet: whoever starts it is asked then.
		if (start) await agents.resolve(creator.id, body, await agents.defaultsFor(ws));

		const mounted = await db.select({ repo, status: workspaceRepo.status, error: workspaceRepo.error, branch: workspaceRepo.branch, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		type Chosen = { repoId: string; mode: "worktree" | "readonly" | "direct"; row: (typeof mounted)[number]["repo"]; from: string; pull?: Awaited<ReturnType<typeof getPull>>; branch?: string };
		// "Checkout": the project's own choice, else the workspace's. It is kept on the project, so a later change of the setting leaves it as it is.
		const checkoutMode = body.checkoutMode ?? ws.checkoutMode;
		const directBranch = body.directBranch ?? "workspace";
		const chosen: Chosen[] = [];
		for (const r of body.repos) {
			const found = mounted.find((m) => m.repo.id === r.repoId);
			if (!found) throw new RequestError(404, "repo_not_found", "That repository is not mounted in this workspace.");
			if (found.status === "error") throw new RequestError(409, "repo_not_ready", `${found.repo.fullName} could not be cloned${found.error ? `: ${found.error}` : ""}. Fetch it again in Settings → Repositories.`);
			if (found.status !== "ready") throw new RequestError(409, "repo_not_ready", `${found.repo.fullName} is still being cloned. It can be chosen once the clone has finished (Settings → Repositories shows how far it is).`);
			// A project starts from the branch the workspace reads the repository at (or the one asked for), and its pull
			// request goes back to it. One made from a pull request works on that pull request's own branch.
			// A read-only repository is only ever checked out for reading.
			const mode = found.readOnly ? ("readonly" as const) : r.mode;
			const pull = r.pull ? await this.pullToWorkOn(ws, creator, found.repo, found.branch ?? found.repo.defaultBranch, r.pull, mode, opts.fromBox) : undefined;
			const workspaceBranch = found.branch ?? found.repo.defaultBranch;
			// A read-only checkout of another branch: only read, so any branch on `origin` will do (the workspace's, or
			// one another project works on). It is checked out detached at that branch, with no branch of its own.
			if (mode === "readonly" && r.branch) {
				const reading = await this.readOnlyBranch(ws, creator, found.repo, workspaceBranch, r.branch, opts.fromBox);
				chosen.push({ repoId: r.repoId, mode, row: found.repo, from: reading });
				continue;
			}
			// An existing branch of the remote: worked on as it is, its pull request going back to the workspace's branch.
			const branch = r.branch ? await this.branchToWorkOn(ws, creator, found.repo, workspaceBranch, r.branch, mode, opts.fromBox) : undefined;
			// Another branch to start a new one from: it must be on `origin`, and its pull request goes back into it.
			const base = r.base && !pull ? (opts.basesMade ? r.base : await this.baseToStartFrom(ws, creator, found.repo, workspaceBranch, r.base, opts.fromBox)) : undefined;
			chosen.push({ repoId: r.repoId, mode, row: found.repo, from: pull?.base ?? base ?? workspaceBranch, ...(pull ? { pull } : {}), ...(branch ? { branch } : {}) });
		}

		// What the project is made from, resolved like any context (`resolveContext`): the selected blocks of the sheet it
		// was made on, blocks picked on other tabs, and what the request gives as things and files. The project itself is
		// not a block on the canvas: it is listed in the sidebar, and what it links is kept on its row. The repositories
		// its context reads are checked out in it, or the agent is told about a directory that is not there.
		const place = await sheetPlace(db, creator.id, ws.id, body.sheetId ?? null);
		if (!place) throw new RequestError(404, "sheet_not_found");
		// Blocks named with their tab (`blocks`, or given as things): those of this tab are given like `blockIds`, the others from their own tab.
		// The stored thing it was started from (a `jira.issue`) is context like any other.
		const fromContext = body.from ? [{ kind: body.from.kind as NonNullable<typeof body.context>[number]["kind"], id: body.from.id }] : [];
		const asked = placeFieldsOf({ contextBlockIds: body.blockIds, blocks: body.blocks, context: body.context || fromContext.length ? [...(body.context ?? []), ...fromContext] : undefined });
		const picked = byTab(place.sheetId, asked.contextBlockIds ?? [], asked.blocks);
		for (const tab of picked.others) if (!(await sheetPlace(db, creator.id, ws.id, tab.sheetId))) throw new RequestError(404, "sheet_not_found", "One of the blocks is on a tab that is gone, or that you may not open.");
		const docsHome = await docsPlace(db, creator.id, ws.id, place.sheetId);
		const host = workspaceHost(this.deps, { runnerId, userId: creator.id, workspaceId: ws.id }, { home: place.sheetId, docSheets: [...new Set([docsHome?.sheetId ?? null, null])], repos: mounted.map((m) => ({ repoId: m.repo.id, slug: m.repo.slug })) });
		const homeSnap = await host.sheet(place.sheetId);
		const blocks = homeSnap ? [...homeSnap.blocks.values()] : [];
		// "Write spec" on a spec block: its text is the project's spec, and the blocks it is connected to are context.
		const specBlock = body.specBlockId ? blocks.find((b) => b.id === body.specBlockId) : undefined;
		const markdown = specBlock?.type === "spec" ? (homeSnap?.notes.get(specBlock.id) ?? "") : "";
		const spec = body.specBlockId ? (specBlock?.type === "spec" ? { markdown, title: specSummary(markdown).title || specBlock.title, project: specBlock.containerId ?? null } : ("missing" as const)) : null;
		if (spec === "missing") throw new RequestError(404, "spec_block_not_found", "That spec is not on this tab any more.");
		// One project per spec block. A block that still names a project that was deleted is a draft again.
		if (spec?.project && (await this.byId(spec.project))) throw new RequestError(409, "spec_has_project", "This spec already has a project. Open it from the spec block.");
		const about = specBlock?.type === "spec" ? specLinks(homeSnap!.specLinkRows, specBlock.id) : [];
		// The doc it was started from is one of the workspace's, in a document the creator may open.
		if (body.docId) {
			const home = await docHome(db, rooms, runnerId, ws.id, body.docId);
			if (!home || !(await sheetPlace(db, creator.id, ws.id, home.sheetId))) throw new RequestError(404, "doc_not_found", "That doc is not in this workspace.");
		}
		// A spec block is never linked as context.
		const given = givenOfSheet(blocks, place.sheetId, [...picked.own, ...about], { everything: false }).filter((g) => g.ref.id !== body.specBlockId);
		const lookup = await host.lookup();
		for (const ref of entitiesOfBody({ others: picked.others, contextDocs: asked.contextDocs, contextCanvases: asked.contextCanvases, monitorIds: asked.monitorIds, context: asked.context, contextPaths: body.contextPaths }, { lookup })) given.push({ ref });
		const resolved = await projectContextOf(await resolveContext(given, host), host, { leaveOut: new Set(body.specBlockId ? [body.specBlockId] : []) });
		const linkable = resolved.linked;
		const named: NameInput["context"] = resolved.named;
		const briefs = resolved.briefs;
		const prototypeTitle = resolved.prototypeTitle;
		const pickedElsewhere = resolved.plan.blocks.filter((g) => g.sheet !== place.sheetId).reduce((n, g) => n + g.ids.length, 0) + resolved.plan.files.length;
		const repoIds = new Set(resolved.repos.flatMap((slug) => mounted.find((m) => m.repo.slug === slug)?.repo.id ?? []));
		// Named by the context but not chosen: a worktree, like the dialog's default. One still cloning is cloned by
		// `provision`'s sync before the project is set up; one whose clone failed is left out.
		for (const repoId of repoIds) {
			if (chosen.some((r) => r.row.id === repoId)) continue;
			const found = mounted.find((m) => m.repo.id === repoId);
			if (!found || found.status === "error") continue;
			chosen.push({ repoId, mode: found.readOnly ? "readonly" : "worktree", row: found.repo, from: found.branch ?? found.repo.defaultBranch });
		}
		// Direct mode: a writable checkout that starts from the workspace branch is the repository's own checkout instead of a
		// worktree. One on a pull request, an existing branch or another base still gets a worktree: the clone stays on the
		// workspace branch. One project holds a clone at a time; a second is refused with the holder's name.
		if (checkoutMode === "direct") {
			for (const r of chosen) {
				if (r.mode !== "worktree" || r.pull || r.branch || r.from !== (mounted.find((m) => m.repo.id === r.row.id)?.branch ?? r.row.defaultBranch)) continue;
				const holder = await this.directHolder(ws.id, r.row.id);
				if (holder) throw new RequestError(409, "repo_held_direct", `${r.row.slug} is checked out directly by “${holder.title}”. Use a worktree for this project, or wait.`);
				r.mode = "direct";
			}
		}

		// What a person wrote, then what each linked prototype still asks for (its folder is copied into the project by the runner).
		const instructions = [body.instructions?.trim() ?? "", ...briefs].filter(Boolean).join("\n\n").slice(0, 20_000);
		// With no text the agent works from the context alone, so there has to be some.
		if (start && !instructions.trim() && linkable.length === 0 && pickedElsewhere === 0 && chosen.length === 0 && !spec?.markdown.trim()) throw new RequestError(400, "nothing_to_work_from", "Write what the project is for, or link at least one block or repository.");
		// With nothing written, a project made from a prototype is called what the prototype is.
		const title = body.title ?? (spec?.title.slice(0, 80) || titleFromInstructions(body.instructions?.trim() || prototypeTitle || instructions));
		// A sub-project: its parent is checked against this workspace before anything is made.
		const parentId = body.parentId ? (await checkParent(db, ws.id, body.parentId)).id : null;
		const slug = await this.freeSlug(ws.id, title);
		const [row] = await db
			.insert(container)
			.values({ workspaceId: ws.id, slug, title, instructions, parentId, flow: body.flow, checkoutMode, provider: body.provider ?? null, model: body.model ?? null, effort: body.effort ?? null, createdBy: creator.id, unstarted: !start, sourceSheetId: place.sheetId, sourceDocId: body.docId ?? null, linkedItems: (body.linkedItems ?? []).filter((item, at, all) => all.findIndex((other) => other.kind === item.kind && other.id === item.id) === at), specBlockId: spec ? body.specBlockId! : null })
			.returning();
		if (chosen.length) {
			await db.insert(containerRepo).values(
				chosen.map((r) => ({
					containerId: row!.id,
					repoId: r.row.id,
					mode: r.mode,
					...(r.mode === "direct" ? { directBranch } : {}),
					// A pull request's own branch, or an existing one asked for, so pushing updates it; else the project's `<slug>`
					// (renamed once it has an AI name). The runner checks an existing branch out tracking `origin`, with its commits.
					// Direct mode works on the workspace branch itself, or on `ctr/<slug>` made in the same checkout.
					branch: r.mode === "worktree" || (r.mode === "direct" && directBranch === "new") ? (r.pull?.branch ?? r.branch ?? containerBranch(slug)) : r.from,
					base: `origin/${r.from}`,
					...(r.pull ? { prNumber: r.pull.number, prUrl: r.pull.url, prState: "open" as const } : {}),
				})),
			);
		}
		// The clones it checks out directly are its own from now on. Another project that took one since the check above wins.
		for (const r of chosen.filter((c) => c.mode === "direct")) {
			if (await this.claimDirect(ws.id, r.row.id, row!.id)) continue;
			const holder = await this.directHolder(ws.id, r.row.id);
			await this.releaseDirect(row!.id);
			await db.delete(container).where(eq(container.id, row!.id));
			throw new RequestError(409, "repo_held_direct", `${r.row.slug} is checked out directly by “${holder?.title ?? "another project"}”. Use a worktree for this project, or wait.`);
		}
		await chats.ensure(ws.id, row!.id, creator.id);
		// Started from a doc: the project links to it (`started_from`), with the passage it was started from.
		if (body.docId) {
			const key = `project:${row!.id}`;
			await syncLinks(db, { workspaceId: ws.id, originKey: `${key}#started_from`, fromKey: key, targets: [{ key: `doc:${body.docId}`, relation: "started_from", quote: body.fromQuote?.trim() || null }], userId: creator.id });
		} else if (body.from) {
			const key = `project:${row!.id}`;
			await syncLinks(db, { workspaceId: ws.id, originKey: `${key}#started_from`, fromKey: key, targets: [{ key: `${body.from.kind}:${body.from.id}`, relation: "started_from" }], userId: creator.id });
		}

		const saved = await this.set(row!.id, { links: linkable, context: resolved.plan.manifest });
		// From now on the block mirrors the project: its spec and its status are the project's.
		if (spec) await rooms.edit(place.docId, runnerId, (doc) => void updateBlock(doc, body.specBlockId!, { containerId: saved.id, slug: saved.slug } as Parameters<typeof updateBlock>[2])).catch((err) => console.error(JSON.stringify({ tag: "spec_block_mark_failed", containerId: saved.id, error: String(err) })));
		// The chat card it was proposed on says so. A source that is not a spec action of this workspace changes nothing.
		if (body.fromChat) await chats.specCreated(ws.id, body.fromChat, row!.id).catch((err) => console.error(JSON.stringify({ tag: "spec_created_mark_failed", error: String(err) })));
		// Messages sent while it is set up wait for its worktrees: the first turn always has them.
		chats.holdForSetup(saved.id);
		void this.provision(saved, ws, creator, { plan: resolved.plan, attachments: body.attachments, choice: body, sheet: place.sheetId, start, spec: spec?.markdown ?? (opts.instructionsAsSpec ? instructions : undefined), naming: { context: named, keepTitle: !!body.title || !!spec?.title }, fromBox: opts.fromBox });
		return saved;
	}

	/**
	 * The open pull request a project is to work on, checked: from this repository (a fork's branch is not in
	 * `origin`), and its branch not checked out anywhere else in the workspace, since git checks a branch out in one
	 * place only. The refusal names the project that has it.
	 */
	private async pullToWorkOn(ws: WorkspaceRow, actor: UserRef, r: typeof repo.$inferSelect, workspaceBranch: string, number: number, mode: "worktree" | "readonly", fromBox = false): Promise<Awaited<ReturnType<typeof getPull>>> {
		const { env, repos } = this.deps;
		if (mode !== "worktree") throw new RequestError(400, "pr_needs_worktree", "A project works on a pull request in a worktree, not a read-only checkout.");
		const token = fromBox ? await repos.boxReadToken(ws.orgId, r.fullName) : await repos.readToken(ws.orgId, actor.id, r.fullName);
		if (!token) throw new RequestError(412, "github_not_connected", `Yard cannot read ${r.fullName} on GitHub for you. Connect GitHub under Account first.`);
		const pull = await getPull(env, token, r.fullName, number);
		if (pull.state !== "open") throw new RequestError(409, "pr_not_open", `${r.fullName}#${number} is ${pull.state}. Only an open pull request can start a project.`);
		if (pull.fork) throw new RequestError(409, "pr_from_fork", `${r.fullName}#${number} comes from a fork: its branch is not in this repository, so a project cannot push to it.`);
		if (pull.branch === workspaceBranch) throw new RequestError(409, "branch_checked_out", `${pull.branch} is the branch the workspace reads ${r.fullName} at. Switch the repository block to another branch first.`);
		const other = await this.branchHolder(ws.id, r.id, pull.branch);
		if (other) throw new RequestError(409, "branch_in_use", `“${other.title}” already works on ${pull.branch} (${r.fullName}#${number}). A branch can be checked out in one project only: open that project, or close it first.`);
		return pull;
	}

	/**
	 * The open project that has `branch` of a repository checked out as a worktree, other than `except`. A closed
	 * project is not one: closing removes its worktrees, so its branch is free for another project (reopening it
	 * checks again).
	 */
	private async branchHolder(workspaceId: string, repoId: string, branch: string, except?: string): Promise<{ title: string } | undefined> {
		const [other] = await this.deps.db
			.select({ title: container.title })
			.from(containerRepo)
			.innerJoin(container, eq(container.id, containerRepo.containerId))
			.where(
				and(
					eq(containerRepo.repoId, repoId),
					eq(containerRepo.branch, branch),
					eq(containerRepo.mode, "worktree"),
					eq(container.workspaceId, workspaceId),
					isNull(container.deletedAt),
					isNull(container.closedAt),
					except ? ne(container.id, except) : undefined,
				),
			);
		return other;
	}

	/**
	 * An existing branch a project is to work on, checked as a pull request's is: a worktree, not the branch the
	 * workspace reads the repository at, not checked out by another project, and on `origin` now (asked of the runner,
	 * which fetches first).
	 */
	private async branchToWorkOn(ws: WorkspaceRow, actor: UserRef, r: typeof repo.$inferSelect, workspaceBranch: string, branch: string, mode: "worktree" | "readonly", fromBox = false): Promise<string> {
		if (mode !== "worktree") throw new RequestError(400, "branch_needs_worktree", "A project works on an existing branch in a worktree, not a read-only checkout.");
		if (branch === workspaceBranch) throw new RequestError(409, "branch_checked_out", `${branch} is the branch the workspace reads ${r.fullName} at. Start a new branch from it instead, or switch the repository block to another branch first.`);
		const other = await this.branchHolder(ws.id, r.id, branch);
		if (other) throw new RequestError(409, "branch_in_use", `“${other.title}” already works on ${branch} of ${r.fullName}. A branch can be checked out in one project only: open that project, or close it first.`);
		if (!(await this.onOrigin(ws, actor, r, branch, fromBox))) throw new RequestError(404, "branch_not_found", `${r.fullName} has no branch called ${branch} on GitHub.`);
		return branch;
	}

	/**
	 * A branch a read-only checkout reads instead of the workspace's: on `origin` now. Nothing is checked out on it, so
	 * the workspace's own branch, or one another project works on, is as good as any.
	 */
	private async readOnlyBranch(ws: WorkspaceRow, actor: UserRef, r: typeof repo.$inferSelect, workspaceBranch: string, branch: string, fromBox = false): Promise<string> {
		if (branch === workspaceBranch) return branch;
		if (!(await this.onOrigin(ws, actor, r, branch, fromBox))) throw new RequestError(404, "branch_not_found", `${r.fullName} has no branch called ${branch} on GitHub.`);
		return branch;
	}

	/** Whether `branch` is on the repository's `origin` now (asked of the runner, which fetches first). */
	private async onOrigin(ws: WorkspaceRow, actor: UserRef, r: typeof repo.$inferSelect, branch: string, fromBox = false): Promise<boolean> {
		const { links, repos } = this.deps;
		// Asked from a box: the installation's token only. The fetch goes to the stored URL, never to `origin`.
		const token = fromBox ? await repos.boxReadToken(ws.orgId, r.fullName) : await repos.readToken(ws.orgId, actor.id, r.fullName);
		const runnerId = this.runnerOf(ws);
		if (!links.isOnline(runnerId)) throw new RequestError(409, "runner_offline", "The workspace's computer is offline, so the branch cannot be checked. Try again once it is back.");
		const found = await links.call(runnerId, "repo.branches", { workspaceId: ws.id, slug: r.slug, auth: token ? { token, url: r.cloneUrl } : undefined }, { timeoutMs: 6 * 60_000 });
		return found.branches.includes(branch);
	}

	/**
	 * A branch a project's new branch starts from instead of the workspace's: on `origin` now (asked of the runner, which
	 * fetches first). The workspace's own branch needs no check.
	 */
	private async baseToStartFrom(ws: WorkspaceRow, actor: UserRef, r: typeof repo.$inferSelect, workspaceBranch: string, base: string, fromBox = false): Promise<string> {
		if (base === workspaceBranch) return base;
		if (!(await this.onOrigin(ws, actor, r, base, fromBox))) throw new RequestError(404, "branch_not_found", `No branch ${base} on ${r.fullName} to start from.`);
		return base;
	}

	/** Builds the container on the runner, names it, then asks the agent for the spec (unless it is not to start). Runs in the background. */
	private async provision(row: ContainerRow, ws: WorkspaceRow, creator: UserRef, input: { /** Made from an old chat: when, to put back if setting it up fails. */ convertedAt?: Date | null; /** What it is made from (`projectContextOf`): its blocks, files and manifest. */ plan: ProjectPlan; attachments: string[]; choice: AgentChoice; sheet?: string | null; start?: boolean; /** The Markdown `spec.md` starts with (a project made from a spec block). */ spec?: string; naming?: { context: NameInput["context"]; keepTitle: boolean }; fromBox?: boolean }): Promise<void> {
		const { links, repos, chats } = this.deps;
		// What setup is doing, so a failure says where it failed ("Cloning northport/game: …").
		let step = "Setting up";
		const at = (text: string, clone?: string) => {
			step = text;
			return this.setupAt(row, text, clone);
		};
		try {
			const runnerId = this.runnerOf(ws);
			const rows = await this.repoRows(row.id);
			// Branch from what is on GitHub now, not from whenever the clone was last fetched.
			for (const { repo: r } of rows) {
				const [held] = await this.deps.db.select({ status: workspaceRepo.status }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.repoId, r.id)));
				await at(held?.status === "ready" ? `Fetching the latest ${r.fullName}` : `Cloning ${r.fullName}`, mainWorktreeSlug(r.slug));
				await repos.sync(ws, r, creator.id, { fromBox: input.fromBox });
				// A clone that failed fails setup here, with its own reason, rather than later as a worktree git cannot make.
				const [mount] = await this.deps.db.select({ status: workspaceRepo.status, error: workspaceRepo.error }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.repoId, r.id)));
				if (mount?.status === "error") throw new Error(mount.error ?? "the clone failed");
			}
			const linked = input.plan.blocks.reduce((n, g) => n + g.ids.length, 0) + input.plan.files.length + input.attachments.length;
			await at(`${rows.length ? `Creating the worktree${rows.length === 1 ? "" : "s"} for ${rows.map(({ repo: r }) => r.fullName).join(", ")}` : "Creating the project's directory"}${linked ? ` and copying in what it links (${linked})` : ""}`);
			// The plan is applied by the runner as it makes the project. An older runner reads the blocks of the sheet it was made
			// on (`blockIds`) and is sent the blocks of other sheets one sheet at a time; it copies no other files.
			const planned = compareVersions(links.version(runnerId) ?? "0.0.0", MIN_PLAN_VERSION) >= 0;
			const own = input.plan.blocks.find((g) => g.sheet === (input.sheet ?? null))?.ids ?? [];
			// Each repository's credentials go along for its Git LFS files, downloaded after the checkout (runner 0.55.0+).
			const withAuth = await Promise.all(
				rows.map(async ({ link, repo: r }) => {
					const token = await (input.fromBox ? repos.boxReadToken(ws.orgId, r.fullName) : repos.readToken(ws.orgId, creator.id, r.fullName)).catch(() => null);
					return { slug: r.slug, mode: link.mode, branch: link.branch, base: link.base, ...(token ? { auth: { token } } : {}) };
				}),
			);
			const created = await links.call(
				runnerId,
				"container.create",
				{ workspaceId: ws.id, slug: row.slug, gpu: ws.useGpu, kvm: ws.useKvm, repos: withAuth, blockIds: own, attachments: input.attachments, ...(input.sheet ? { sheet: input.sheet } : {}), ...(input.spec?.trim() ? { spec: input.spec } : {}), plan: input.plan },
				{ timeoutMs: 15 * 60_000 },
			);
			// An older runner: what was picked on other tabs comes along, each from its own tab. One that cannot be copied is left out.
			if (!planned)
				for (const group of input.plan.blocks) {
					if (group.sheet === (input.sheet ?? null)) continue;
					await links
						.call(runnerId, "container.copyBlocks", { workspaceId: ws.id, slug: row.slug, direction: "link", blockIds: group.ids, ...(group.sheet ? { sheet: group.sheet } : {}) })
						.catch((err) => console.error(JSON.stringify({ tag: "elsewhere_link_failed", container: row.id, sheet: group.sheet, error: String(err) })));
				}
			await this.set(row.id, { error: null });
			await at(input.naming ? "Naming the project" : "Starting the agent");
			// Named before the agent's first turn, so its first commit is on the branch's final name already.
			if (input.naming) await this.autoName(row, ws, creator, { ...input.naming, choice: input.choice });
			if (input.naming) await at("Starting the agent");
			const chatRow = await chats.ensure(ws.id, row.id, creator.id);
			// Set up, but without all Git LFS files of a repository: said in the project's chat, with git's reason.
			for (const warning of created.warnings ?? []) {
				const name = rows.find(({ repo: r }) => r.slug === warning.repo)?.repo.fullName ?? warning.repo;
				await chats.post(chatRow, { role: "system", text: `${name} was set up without all of its Git LFS files; those are pointer files in the worktree. ${warning.text}` }).catch(() => {});
			}
			await trackGiven(this.deps, row, runnerId, creator, input.plan);
			// Started and its worktrees are there: the feedback it was made from is done.
			if (input.start !== false) await markStartedFrom(this.deps, row, creator);
			if (input.start === false) {
				// Set up and left alone: the first chat message or spec edit starts the agent (`begin`). Someone may have
				// written to it while it was set up: then that has started it already.
				const now = await this.byId(row.id);
				if (now?.unstarted && now.status === "creating") await this.set(row.id, { status: "draft", agentState: "idle", error: null });
				else if (now && !now.unstarted) await markStartedFrom(this.deps, row, creator);
				return;
			}
			if (row.flow === "direct") {
				// No spec first: the creator's own chat starts the work right away, as Work would.
				// The instructions are the creator's first message, so the chat shows what was asked for.
				assertTransition(row.status, "ready");
				const next = await this.set(row.id, { status: "ready", agentState: "running", error: null, plan: [], startedBy: creator.id });
				await this.syncBlock(next);
				await chats.send(chatRow, creator, { text: row.instructions, attachments: input.attachments, ...input.choice }, "implement");
			} else {
				// The spec is drafted in the creator's own chat, on their agent account. Set up: from here the row reads "Writing spec".
				await this.setupAt(row, null);
				await chats.send(chatRow, creator, { text: row.instructions, attachments: input.attachments, ...input.choice }, "spec-draft");
			}
		} catch (err) {
			const message = setupErrorText(step, err);
			const detail = storedDetail((err as { detail?: SetupFailureDetail } | null)?.detail);
			await this.set(row.id, { agentState: "error", error: message.slice(0, 600), errorDetail: detail, ...(input.convertedAt ? { status: "draft" as const, unstarted: true, convertedAt: input.convertedAt } : {}) }).catch(() => {});
			console.error(JSON.stringify({ tag: "container_create_failed", containerId: row.id, step, error: err instanceof Error ? err.message : String(err), ...(detail ? { detail } : {}) }));
		} finally {
			await this.setupAt(row, null).catch(() => {});
			// Set up, or failed: what people sent meanwhile runs now (after a failure it fails as any turn would, and says why).
			await chats.releaseSetup(row.id).catch((err) => console.error(JSON.stringify({ tag: "setup_release_failed", containerId: row.id, error: String(err) })));
		}
	}

	/**
	 * After a workspace was restored from the bucket onto another runner: its
	 * clones are fetched again and every container gets its history repo, its
	 * worktrees and its box back. The bucket holds files, not checkouts, so a
	 * worktree comes back from its pushed branch; commits that were only on the
	 * old runner's disk are not there.
	 */
	async rehydrate(ws: WorkspaceRow, actorId: string): Promise<void> {
		const { db, links, repos } = this.deps;
		if (!ws.runnerId || !links.isOnline(ws.runnerId)) return;
		const mounted = await db.select({ repo }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		for (const { repo: r } of mounted) await repos.sync(ws, r, actorId);
		for (const row of await this.list(ws.id)) {
			if (row.convertedAt) continue;
			try {
				const rows = await this.repoRows(row.id);
				await links.call(
					ws.runnerId,
					"container.create",
					// No blocks to copy in: the container's canvas came back with the restored files.
					{ workspaceId: ws.id, slug: row.slug, gpu: ws.useGpu, kvm: ws.useKvm, repos: rows.filter(({ link }) => !link.stats?.removed).map(({ link, repo: r }) => ({ slug: r.slug, mode: link.mode, branch: link.branch, base: link.base })), blockIds: [], attachments: [] },
					{ timeoutMs: 15 * 60_000 },
				);
				await this.refresh(row).catch(() => {});
			} catch (err) {
				console.error(JSON.stringify({ tag: "container_rehydrate_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) }));
			}
		}
	}

	/** Tries again after creation failed part-way (the runner went away, a clone was not ready). */
	async retry(row: ContainerRow, actor: UserRef): Promise<ContainerRow> {
		if (row.status !== "creating" || row.agentState !== "error") throw new RequestError(409, "invalid_transition", "This project does not need retrying.");
		const ws = await this.workspaceOf(row);
		this.runnerOf(ws);
		const next = await this.set(row.id, { agentState: "idle", error: null });
		// Its blocks are linked again from the sheet it was made on, and its manifest kept (what was copied already stays).
		const links = (await this.withoutFrame(next)).links;
		void this.provision(next, ws, actor, { plan: { blocks: [{ sheet: next.sourceSheetId, ids: links }], files: [], generated: [], manifest: next.context }, sheet: next.sourceSheetId, attachments: [], choice: {}, start: !next.unstarted });
		return next;
	}

	/**
	 * Gives a new project an AI title and branch, once (`namedAt`), before its agent's first turn. Only the project's
	 * own `<slug>` branches are renamed, and only while not pushed (the runner checks); a pull request's branch
	 * keeps its name. When anything fails the plain name from `slug.ts` stays. The directory slug never changes.
	 */
	private async autoName(row: ContainerRow, ws: WorkspaceRow, creator: UserRef, input: { context: NameInput["context"]; keepTitle: boolean; choice: AgentChoice }): Promise<void> {
		const { db, links, agents, broker } = this.deps;
		try {
			const [claimed] = await db.update(container).set({ namedAt: new Date() }).where(and(eq(container.id, row.id), isNull(container.namedAt))).returning({ id: container.id });
			if (!claimed) return;
			const agent = await agents.resolve(creator.id, input.choice, await agents.defaultsFor(ws, row)).catch(() => null);
			if (!agent || !canName(agent)) return;
			const rows = await this.repoRows(row.id);
			const runnerId = this.runnerOf(ws);
			const name = await suggestName(this.deps, { runnerId, workspaceId: ws.id, container: row.slug, userId: creator.id, agent, prompt: buildNamePrompt({ instructions: row.instructions, context: input.context, repos: rows.map((r) => r.repo.fullName) }) });
			if (!name) return;
			const wanted = namedBranch(name);
			const renamed: string[] = [];
			for (const { link, repo: r } of rows) {
				if (link.mode !== "worktree" || link.branch !== containerBranch(row.slug) || link.prNumber) continue;
				// Unique among the branches Yard knows of in this repository; the runner also refuses a name git already has.
				const taken = new Set((await db.select({ branch: containerRepo.branch }).from(containerRepo).where(eq(containerRepo.repoId, r.id))).map((x) => x.branch));
				for (let attempt = 0; attempt < 5; attempt++) {
					const candidate = uniqueBranch(wanted, (b) => taken.has(b));
					if (!candidate) break;
					const result = await links.call(runnerId, "container.renameBranch", { workspaceId: ws.id, slug: row.slug, repo: r.slug, from: link.branch, to: candidate }, { timeoutMs: 60_000 });
					if (result.renamed) {
						await db.update(containerRepo).set({ branch: candidate }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
						renamed.push(r.slug);
						break;
					}
					if (result.reason !== "exists") break;
					taken.add(candidate);
				}
			}
			const next = !input.keepTitle && name.title && name.title !== row.title ? await this.set(row.id, { title: name.title }) : await this.byId(row.id);
			if (next) {
				await this.syncBlock(next);
				this.announce(next);
			}
			for (const slug of renamed) broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: slug });
			console.log(JSON.stringify({ tag: "project_named", containerId: row.id, title: name.title, branch: wanted, renamed }));
		} catch (err) {
			// An older runner has no `container.renameBranch`: the plain name stays, as for any other failure.
			console.warn(JSON.stringify({ tag: "project_naming_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) }));
		}
	}

	/**
	 * The first chat message (or spec edit) in a project that was created without starting: from now on it is a
	 * project like any other. A `direct` one is being worked on from here, as it would have been from creation.
	 */
	async begin(row: ContainerRow, actor: UserRef): Promise<void> {
		const [claimed] = await this.deps.db.update(container).set({ unstarted: false }).where(and(eq(container.id, row.id), eq(container.unstarted, true))).returning();
		if (!claimed) return;
		if (claimed.convertedAt) return this.setUpConverted(claimed, actor);
		// Still being set up: `provision` marks its feedback once the worktrees are there.
		if (claimed.status !== "creating") await markStartedFrom(this.deps, claimed, actor);
		if (claimed.flow === "direct" && claimed.status !== "ready") {
			const next = await this.set(claimed.id, { status: "ready", agentState: "running", error: null, plan: [], startedBy: actor.id });
			await this.syncBlock(next);
		} else this.announce(claimed);
	}

	/**
	 * A project made from an old chat gets its next message: it leaves Earlier, and its directory and box are made now.
	 * What was sent waits for them. When that fails it stays as it was, so the next message tries again.
	 */
	private async setUpConverted(row: ContainerRow, actor: UserRef): Promise<void> {
		const ws = await this.workspaceOf(row);
		this.deps.chats.holdForSetup(row.id);
		const next = await this.set(row.id, { convertedAt: null, status: "ready", agentState: "running", error: null, plan: [], startedBy: actor.id });
		this.announce(next);
		void this.provision(next, ws, actor, { plan: { blocks: [], files: [], generated: [], manifest: [] }, attachments: [], choice: {}, sheet: row.sourceSheetId, start: false, convertedAt: row.convertedAt, ...(row.goalId ? { spec: row.instructions } : {}) });
	}

	/**
	 * Yard edits a project's canvas itself (a note from another project), its spec.md being `spec` then: the edit does not
	 * start a project created without starting; only spec.md written in afterwards does.
	 */
	editedByYard(workspaceId: string, slug: string, spec: string): void {
		this.specAtOwnEdit.set(docIds.container(workspaceId, slug), spec);
	}

	/** spec.md of a project created without starting was written in: the agent starts on it, as the project's creator. */
	private async startOnSpecEdit(workspaceId: string, slug: string, runnerId: string): Promise<void> {
		const { db, rooms, chats } = this.deps;
		const row = await this.bySlug(workspaceId, slug);
		if (!row?.unstarted || row.status === "creating" || row.closedAt || !row.createdBy) return;

		const spec = await rooms.read(docIds.container(workspaceId, slug), runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
		if (!spec.trim()) return;
		// spec.md still as it was seeded from the instructions (`yard project create`): an edit elsewhere on the canvas starts nothing.
		if (sameMarkdown(spec, row.instructions)) return;
		// spec.md unchanged since Yard put a note from another project on its canvas: that note starts nothing either.
		const docId = docIds.container(workspaceId, slug);
		if (this.specAtOwnEdit.get(docId) === spec) return;
		this.specAtOwnEdit.delete(docId);
		const [creator] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, row.createdBy));
		if (!creator) return;
		if (row.flow === "direct") {
			// Work on the spec that was written, as Work would.
			await this.start(row, creator, {});
			return;
		}
		const chatRow = await chats.ensure(workspaceId, row.id, creator.id);
		if (chats.isRunning(chatRow.id) || chats.busy(row.id)) return;
		await this.begin(row, creator);
		await chats.send(chatRow, creator, { text: "" }, "spec-draft");
	}

	// ---- stages ------------------------------------------------------------------------

	/**
	 * Which kind of turn a chat message in this container becomes. `last` is
	 * the kind of the chat's last agent reply (or of the chat it was started
	 * from): an answer to a question asked mid-work continues that work, in
	 * whichever person's chat it is written.
	 */
	modeFor(row: ContainerRow, last: TurnMode | null = null): "chat" | "spec-draft" | "implement" {
		// Created without starting: the first message starts what creating it would have.
		if (row.unstarted) return row.flow === "direct" ? "implement" : "spec-draft";
		// While the project is set up a message continues its first job: the spec, or (direct) the work itself.
		if (row.status === "creating") return row.flow === "direct" ? "implement" : "spec-draft";
		if (row.status === "ready" && row.agentState === "awaiting_input" && last === "implement") return "implement";
		return "chat";
	}

	/**
	 * Work: the agent implements the spec. `open-criteria` ("Continue working" on a done project with criteria still
	 * unticked): the turn is told which criteria are open and to work on those.
	 */
	async start(row: ContainerRow, actor: UserRef, body: AgentChoice & { focus?: "open-criteria" }): Promise<ContainerRow> {
		const { chats, agents } = this.deps;
		const { focus, ...choice } = body;
		// Made from an old chat: its directory is made first.
		if (row.convertedAt) {
			await this.begin(row, actor);
			row = (await this.byId(row.id)) ?? row;
		}
		if (row.status === "creating") throw new RequestError(409, "invalid_transition", "The spec is still being written.");
		// Whoever presses Start runs the work in their own chat, on their own agent account.
		const chatRow = await chats.ensure(row.workspaceId, row.id, actor.id);
		if (chats.isRunning(chatRow.id) || chats.busy(row.id, ["implement", "spec-draft"])) throw new RequestError(409, "agent_busy", "The agent is already working. Stop it first.");
		// Resume after the runner went offline mid-turn: the cut-off turn carries on where it left off (once the runner
		// is back, if it is not yet) rather than starting the work again.
		if (row.status === "ready" && row.agentState === "error") {
			for (const own of (await chats.ofContainer(row.id)).filter((c) => c.userId === actor.id && !c.closedAt)) {
				if (!(await chats.interrupted(own))) continue;
				await chats.resumeInterrupted(own);
				return (await this.byId(row.id)) ?? row;
			}
		}
		const ws = await this.workspaceOf(row);
		this.runnerOf(ws);
		await agents.resolve(actor.id, choice, await agents.defaultsFor(ws, row));
		if (row.status !== "ready") assertTransition(row.status, "ready");
		await this.restoreWorktrees(row);
		if (row.status === "done") await this.deps.mergeQueue.drop(row, `Merge queue: ${actor.name} started work on the project again, so it left the queue.`);
		const next = await this.set(row.id, { status: "ready", agentState: "running", error: null, plan: [], startedBy: actor.id, unstarted: false, ...(choice.provider ? { provider: choice.provider, model: choice.model ?? null, effort: choice.effort ?? null } : {}) });
		await this.syncBlock(next);
		const open = focus === "open-criteria" ? (await this.criteriaNow(row)).open : [];
		await chats.send(chatRow, actor, { text: open.length ? openCriteriaMessage(open) : "", ...choice }, "implement");
		return next;
	}

	/** Stops the agent's spec or implementation run, in whoever's chat it is. A container that was being worked on goes back to draft. */
	async stop(row: ContainerRow): Promise<ContainerRow> {
		const { chats } = this.deps;
		// Stopping a queued project's agent takes it out of the merge queue: it is not merged behind anyone's back.
		await this.deps.mergeQueue.drop(row, "Merge queue: the agent was stopped, so the project left the queue.");
		let stopping = false;
		for (const chatRow of await chats.ofContainer(row.id)) {
			// The work it left running in the box goes too: nothing is picked up after a Stop.
			await chats.stopAllBackground(chatRow, "Yard").catch((err) => console.error(JSON.stringify({ tag: "background_stop_failed", containerId: row.id, error: String(err) })));
			const mode = chats.runningMode(chatRow.id);
			// On a done project, or a draft, the turn that runs is a chat turn: Stop means that one.
			if (mode !== "implement" && mode !== "spec-draft" && !(mode === "chat" && (row.status === "done" || row.status === "draft"))) continue;
			await chats.close(chatRow.id);
			stopping = true;
		}
		// A person stopped it: a box the runner paused under load is not started again by itself.
		void this.workspaceOf(row)
			.then((ws) => (ws.runnerId && this.deps.links.isOnline(ws.runnerId) ? this.deps.links.call(ws.runnerId, "box.userStopped", { workspaceId: ws.id, container: row.slug }, { timeoutMs: 15_000 }) : null))
			.catch(() => {});
		if (stopping) return row;
		// Nothing was running (at most work left in the box, now stopped): only the stage needs putting back. Work the
		// progress file says is finished (`state: done`, every step done) is done, not a draft to start again.
		if (row.status === "ready") return this.set(row.id, { status: progressFinished(row.progress) ? "done" : "draft", agentState: "idle" });
		return this.set(row.id, { agentState: "idle" });
	}

	/**
	 * "Accept as is": a done project whose criteria are not all ticked is let through to push and merge. Nothing is
	 * ticked; the next change to the criteria takes the acceptance back.
	 */
	async acceptCriteria(row: ContainerRow, actorId?: string): Promise<ContainerRow> {
		if (row.status !== "done") throw new RequestError(409, "invalid_transition", "Only a done project's open criteria can be accepted.");
		if (criteriaHolding({ done: row.criteriaDone, total: row.criteriaTotal, skipped: row.criteriaSkipped.length, breakdown: row.criteriaBreakdown }) === 0) return row;
		const next = await this.set(row.id, { criteriaAcceptedAt: new Date() });
		// Its draft pull requests lose their "Open criteria" section and are marked ready for review.
		this.syncCriteriaPullsSoon(next, actorId);
		return next;
	}

	/**
	 * Skips one acceptance criterion (by its text): the agent no longer works on it, it counts as skipped rather than
	 * met, and it no longer holds up pushing or merging. Only an unticked criterion of the spec can be skipped.
	 */
	async skipCriterion(row: ContainerRow, text: string, reason: string | undefined, actor: UserRef): Promise<ContainerRow> {
		const key = criterionKey(text);
		if (row.criteriaSkipped.some((item) => criterionKey(item.text) === key)) return row;
		const now = await this.criteriaNow(row);
		const found = now.openKeys ? now.openKeys.has(key) : row.criteriaOpen.some((item) => criterionKey(item.text) === key);
		if (!found) throw new RequestError(404, "criterion_not_found", "spec.md has no open criterion with that text.");
		const skipped = [...row.criteriaSkipped, { text: text.trim(), reason: reason?.trim() || null, by: { id: actor.id, name: actor.name }, at: new Date().toISOString() }];
		// Counted again with the skip, so a skipped must-have stops holding up the merge at once.
		const after = now.openKeys ? await this.criteriaNow({ ...row, criteriaSkipped: skipped }) : null;
		const next = await this.set(row.id, { criteriaSkipped: skipped, criteriaOpen: row.criteriaOpen.filter((item) => criterionKey(item.text) !== key), ...(after?.breakdown ? { criteriaBreakdown: after.breakdown } : {}) });
		// Its pull requests list it as skipped, and are marked ready for review once nothing is left open.
		this.syncCriteriaPullsSoon(next, actor.id);
		return next;
	}

	/** Takes a skip back: the criterion is open again. */
	async restoreCriterion(row: ContainerRow, text: string, actorId?: string): Promise<ContainerRow> {
		const key = criterionKey(text);
		const skip = row.criteriaSkipped.find((item) => criterionKey(item.text) === key);
		if (!skip) return row;
		const rest = row.criteriaSkipped.filter((item) => item !== skip);
		const now = await this.criteriaNow({ ...row, criteriaSkipped: rest });
		const open = now.openKeys ? now.open : [...row.criteriaOpen, { text: skip.text, reason: null, blocked: null }];
		const next = await this.set(row.id, { criteriaSkipped: rest, criteriaOpen: open, ...(now.openKeys && now.breakdown ? { criteriaBreakdown: now.breakdown } : {}) });
		this.syncCriteriaPullsSoon(next, actorId);
		return next;
	}

	/**
	 * The criteria still open that nobody accepted, as they are now: what push and pull request messages name, and
	 * whether pull requests open as drafts. `sentence` is empty when none are open.
	 */
	private async openNow(row: ContainerRow): Promise<{ done: number; total: number; skipped: number; open: OpenCriterion[]; count: number; sentence: string; accepted: boolean; ranked: boolean }> {
		const fresh = (await this.byId(row.id)) ?? row;
		const now = await this.criteriaNow(fresh);
		const accepted = !!fresh.criteriaAcceptedAt;
		const count = accepted ? 0 : criteriaHolding(now);
		return { ...now, count, accepted, ranked: criteriaRanked(now), sentence: count ? criteriaSentence(now, now.open) : "" };
	}

	/** A system line in each of the project's open chats that has messages; in its first chat when none has. */
	private async sayInChats(row: ContainerRow, text: string): Promise<void> {
		const { chats } = this.deps;
		const open = (await chats.ofContainer(row.id)).filter((c) => c.kind === "main" && !c.closedAt && c.nextSeq > 1);
		const targets = open.length ? open : [await chats.primary(row.workspaceId, row.id, row.createdBy)];
		for (const target of targets) if (!target.closedAt) await chats.post(target, { role: "system", text }).catch(() => {});
	}

	/** `syncCriteriaPulls`, after any run still going for the project; never fails what called it. */
	private syncCriteriaPullsSoon(row: ContainerRow, actorId?: string): void {
		this.pullsSoon(row.id, "criteria_pulls_failed", () => this.syncCriteriaPulls(row, actorId));
	}

	/** `sync`, after any other rewrite of the project's pull request descriptions still going: they read and write the same text. */
	private pullsSoon(containerId: string, tag: string, sync: () => Promise<void>): void {
		const before = this.criteriaPulls.get(containerId) ?? Promise.resolve();
		const run = before
			.then(sync)
			.catch((err) => console.error(JSON.stringify({ tag, containerId, error: String(err instanceof Error ? err.message : err) })))
			.finally(() => {
				if (this.criteriaPulls.get(containerId) === run) this.criteriaPulls.delete(containerId);
			});
		this.criteriaPulls.set(containerId, run);
	}

	/**
	 * Keeps the project's open pull requests in step with its criteria: their "Open criteria" section lists the ones
	 * still open (or goes), and once none are (all ticked, or accepted as is) its drafts are marked ready for review.
	 * Acts as whoever started the work, else `actorId`, with their GitHub token. What fails is logged and said in the
	 * chat; nothing waits for it.
	 */
	async syncCriteriaPulls(row: ContainerRow, actorId?: string): Promise<void> {
		const { env } = this.deps;
		const pulls = (await this.repoRows(row.id)).filter(({ link }) => link.mode === "worktree" && link.prState === "open" && link.prNumber);
		if (!pulls.length) return;
		const fresh = (await this.byId(row.id)) ?? row;
		const accepted = !!fresh.criteriaAcceptedAt;
		const open = accepted ? [] : fresh.criteriaOpen;
		const ranked = criteriaRanked({ done: fresh.criteriaDone, total: fresh.criteriaTotal, breakdown: fresh.criteriaBreakdown });
		const count = accepted ? 0 : criteriaHolding({ done: fresh.criteriaDone, total: fresh.criteriaTotal, skipped: fresh.criteriaSkipped.length, breakdown: fresh.criteriaBreakdown });
		const token = await this.pullToken(fresh, actorId);
		if (!token) {
			if (count === 0 && pulls.some(({ link }) => link.prDraft)) await this.sayInChats(fresh, "The draft pull requests could not be marked ready for review: nobody who worked on this project has GitHub connected. Mark them ready on GitHub.");
			return;
		}
		const readied: string[] = [];
		const failed: string[] = [];
		for (const { link, repo: r } of pulls) {
			try {
				const body = await pullBody(env, token, pullsRepo(r), link.prNumber!);
				// A ranked spec lists its open shoulds and nice-to-haves too; they never make it a draft.
				const next = withOpenCriteria(body, count || ranked ? open : [], fresh.criteriaSkipped, ranked);
				if (next !== body) await setPullBody(env, token, pullsRepo(r), link.prNumber!, next);
				if (count === 0 && link.prDraft) {
					await markPullReady(env, token, pullsRepo(r), link.prNumber!);
					await this.deps.db.update(containerRepo).set({ prDraft: false }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
					readied.push(`${pullsRepo(r)}#${link.prNumber}`);
				}
			} catch (err) {
				console.error(JSON.stringify({ tag: "criteria_pull_sync_failed", containerId: row.id, repo: r.fullName, number: link.prNumber, error: String(err instanceof Error ? err.message : err) }));
				failed.push(`${pullsRepo(r)}#${link.prNumber}: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`);
			}
		}
		if (readied.length) await this.sayInChats(fresh, `Pull requests marked ready for review: ${accepted ? "the open criteria were accepted as is" : ranked && open.length ? "every must-have is met" : fresh.criteriaSkipped.length ? "every criterion is ticked or skipped" : "all criteria ticked"} (${readied.join(", ")}).`);
		if (failed.length) await this.sayInChats(fresh, `The pull requests could not be brought in step with the criteria: ${failed.join("; ")}`);
		if (readied.length) this.announce(fresh);
	}

	/** The GitHub token Yard edits a project's pull requests with: that of whoever started the work, else `actorId`'s. */
	private async pullToken(row: ContainerRow, actorId?: string): Promise<string | null> {
		for (const id of [row.startedBy, actorId]) {
			const token = id ? await this.deps.githubUsers.token(id).catch(() => null) : null;
			if (token) return token;
		}
		return null;
	}

	/**
	 * Keeps the "Failing test runs" section of the project's open pull request in `repo` in step with its test runs
	 * there (`TestRuns.forPull`): a run that failed, its check on the base branch, a later run that passed. Only
	 * logged when it fails: the chat already shows the runs.
	 */
	async syncTestPulls(row: ContainerRow, repo: string): Promise<void> {
		const { env } = this.deps;
		const pulls = (await this.repoRows(row.id)).filter(({ link, repo: r }) => r.slug === repo && link.mode === "worktree" && link.prState === "open" && link.prNumber);
		if (!pulls.length) return;
		const token = await this.pullToken(row);
		if (!token) return;
		const runs = await this.deps.testRuns.forPull(row.id, repo);
		for (const { link, repo: r } of pulls) {
			const body = await pullBody(env, token, pullsRepo(r), link.prNumber!);
			const next = withBaseResults(body, runs);
			if (next !== body) await setPullBody(env, token, pullsRepo(r), link.prNumber!, next);
		}
	}

	/** The spec's criteria as they are now, read from the live document; the stored counts when it cannot be read. */
	private async criteriaNow(row: ContainerRow): Promise<{ done: number; total: number; skipped: number; open: OpenCriterion[]; openKeys?: Set<string>; breakdown: CriteriaBreakdown | null }> {
		const stored = { done: row.criteriaDone, total: row.criteriaTotal, skipped: row.criteriaSkipped.length, open: row.criteriaOpen, breakdown: row.criteriaBreakdown ?? null };
		try {
			const ws = await this.workspaceOf(row);
			if (!ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) return stored;
			const criteria = countCriteria(await this.deps.rooms.read(docIds.container(ws.id, row.slug), ws.runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT))), skippedKeysOf(row));
			await this.attachBlocks(row.id, criteria);
			return criteria;
		} catch {
			return stored;
		}
	}

	// ---- criteria ticks and checks ------------------------------------------------------

	/** The ticks stored on the API that still hold, and the last check: what the DTO shows beside the counts. */
	private async storedCriteria(containerId: string): Promise<Pick<Container["criteria"], "ticks" | "lastCheck">> {
		return (await this.storedCriteriaOf([containerId])).get(containerId) ?? { ticks: [], lastCheck: null };
	}

	/** `storedCriteria` of many projects in two queries; a project with neither ticks nor a check is left out. */
	private async storedCriteriaOf(containerIds: readonly string[]): Promise<Map<string, Pick<Container["criteria"], "ticks" | "lastCheck">>> {
		const { db } = this.deps;
		const byContainer = new Map<string, Pick<Container["criteria"], "ticks" | "lastCheck">>();
		if (!containerIds.length) return byContainer;
		const of = (id: string) => byContainer.get(id) ?? byContainer.set(id, { ticks: [], lastCheck: null }).get(id)!;
		const ticks = await db.select().from(containerCriterion).where(and(inArray(containerCriterion.containerId, [...containerIds]), isNull(containerCriterion.revokedAt))).orderBy(asc(containerCriterion.tickedAt));
		for (const t of ticks) of(t.containerId).ticks!.push({ text: t.text, tickedAt: t.tickedAt.toISOString(), commits: t.commits });
		const lasts = await db.selectDistinctOn([containerCheck.containerId]).from(containerCheck).where(inArray(containerCheck.containerId, [...containerIds])).orderBy(containerCheck.containerId, desc(containerCheck.createdAt));
		for (const last of lasts) of(last.containerId).lastCheck = { command: last.command, ok: last.ok, exitCode: last.exitCode, at: last.createdAt.toISOString(), commits: last.commits };
		return byContainer;
	}

	/** The spec's text, read from the live document. */
	private async specOf(row: ContainerRow, ws: WorkspaceRow, runnerId: string): Promise<string> {
		return this.deps.rooms.read(docIds.container(ws.id, row.slug), runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
	}

	/** `yard criteria`: the spec's criteria, numbered, each with its stored tick (and commits) when it has one. */
	async criteriaList(row: ContainerRow): Promise<{ done: number; total: number; marked: boolean; items: { index: number; text: string; ticked: boolean; reason: string | null; priority: CriterionLine["priority"]; area: string | null; tags: string[]; commits: CommitShas | null; note: string | null }[]; lastCheck: Container["criteria"]["lastCheck"] }> {
		const ws = await this.workspaceOf(row);
		const items = criteriaLines(await this.specOf(row, ws, this.runnerOf(ws)));
		const stored = await this.deps.db.select().from(containerCriterion).where(and(eq(containerCriterion.containerId, row.id), isNull(containerCriterion.revokedAt)));
		const { lastCheck } = await this.storedCriteria(row.id);
		return {
			done: items.filter((item) => item.checked).length,
			total: items.length,
			marked: items.some((item) => item.priority !== "must"),
			items: items.map((item) => {
				const tick = item.checked ? stored.find((t) => t.text === item.text) : undefined;
				return { index: item.index, text: item.text, ticked: item.checked, reason: item.reason, priority: item.priority, area: item.area, tags: item.tags, commits: tick?.commits ?? null, note: tick?.note ?? null };
			}),
			lastCheck,
		};
	}

	/**
	 * `yard criteria tick <n>`: ticks criterion `index` in the spec (dropping its `Open:` reason) and stores the tick
	 * with the commits it was verified on, so it outlives the runner's copy of spec.md. The counts on the row are
	 * brought up to date at once, not after the usual pause, so a turn that ends right after sees them.
	 */
	async tickCriterion(row: ContainerRow, index: number, input: { note?: string; commits: CommitShas; by: string }): Promise<{ index: number; text: string; done: number; total: number }> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const item = await this.deps.rooms.edit(docIds.container(ws.id, row.slug), runnerId, (doc) => {
			const fragment = doc.getXmlFragment(SPEC_FRAGMENT);
			const spec = fragmentToMarkdown(fragment);
			const next = setCriterion(spec, index, { checked: true });
			if (next && next.markdown !== spec) applyMarkdownToFragment(fragment, next.markdown, "api");
			return next?.item ?? null;
		});
		if (!item) throw new RequestError(404, "criterion_not_found", `spec.md has no criterion ${index} (yard criteria lists them).`);
		const values = { tickedAt: new Date(), tickedBy: input.by, note: input.note?.trim() || null, commits: input.commits, revokedAt: null };
		await this.deps.db
			.insert(containerCriterion)
			.values({ containerId: row.id, text: item.text, ...values })
			.onConflictDoUpdate({ target: [containerCriterion.containerId, containerCriterion.text], set: values });
		const next = await this.refresh(row);
		this.announce(next);
		return { index: item.index, text: item.text, done: next.criteriaDone, total: next.criteriaTotal };
	}

	/** `yard criteria open <n> "<reason>"`: unticks criterion `index` with its `Open:` reason. A stored tick of it is revoked. */
	async untickCriterion(row: ContainerRow, index: number, reason: string): Promise<{ index: number; text: string; done: number; total: number }> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const docId = docIds.container(ws.id, row.slug);
		const found = criteriaLines(await this.specOf(row, ws, runnerId)).find((c) => c.index === index);
		if (!found) throw new RequestError(404, "criterion_not_found", `spec.md has no criterion ${index} (yard criteria lists them).`);
		await this.deps.db
			.update(containerCriterion)
			.set({ revokedAt: new Date() })
			.where(and(eq(containerCriterion.containerId, row.id), eq(containerCriterion.text, found.text), isNull(containerCriterion.revokedAt)));
		const item = await this.deps.rooms.edit(docId, runnerId, (doc) => {
			const fragment = doc.getXmlFragment(SPEC_FRAGMENT);
			const spec = fragmentToMarkdown(fragment);
			const next = setCriterion(spec, index, { checked: false, reason });
			if (next && next.markdown !== spec) applyMarkdownToFragment(fragment, next.markdown, "api");
			return next?.item ?? null;
		});
		if (!item) throw new RequestError(404, "criterion_not_found", `spec.md has no criterion ${index} (yard criteria lists them).`);
		const next = await this.refresh(row);
		this.announce(next);
		return { index: item.index, text: item.text, done: next.criteriaDone, total: next.criteriaTotal };
	}

	/** `yard check -- <command>`: keeps what a check returned, with its commits. The latest 20 per project are kept. */
	async recordCheck(row: ContainerRow, input: { command: string; exitCode: number; durationMs: number; outputTail: string; commits: CommitShas }): Promise<{ ok: boolean }> {
		const { db } = this.deps;
		const ok = input.exitCode === 0;
		await db.insert(containerCheck).values({ containerId: row.id, command: input.command, exitCode: input.exitCode, ok, durationMs: input.durationMs, outputTail: input.outputTail.slice(-CHECK_TAIL), commits: input.commits });
		const old = await db.select({ id: containerCheck.id }).from(containerCheck).where(eq(containerCheck.containerId, row.id)).orderBy(desc(containerCheck.createdAt)).offset(CHECKS_KEPT);
		if (old.length) await db.delete(containerCheck).where(inArray(containerCheck.id, old.map((c) => c.id)));
		this.announce(row);
		return { ok };
	}

	/**
	 * Ticks again, in the spec, every stored tick nobody revoked whose criterion is there unticked: what a runner that
	 * rebuilt spec.md from an older state lost. Returns the criteria it ticked.
	 */
	async reapplyTicks(row: ContainerRow): Promise<string[]> {
		const ws = await this.workspaceOf(row);
		if (!ws.runnerId || !this.deps.links.isOnline(ws.runnerId) || row.status === "creating") return [];
		const stored = await this.deps.db.select({ text: containerCriterion.text, revokedAt: containerCriterion.revokedAt }).from(containerCriterion).where(eq(containerCriterion.containerId, row.id));
		if (!stored.some((t) => !t.revokedAt)) return [];
		const ticked = await this.deps.rooms.edit(docIds.container(ws.id, row.slug), ws.runnerId, (doc) => {
			const fragment = doc.getXmlFragment(SPEC_FRAGMENT);
			const spec = fragmentToMarkdown(fragment);
			const wanted = ticksToReapply(stored, spec);
			if (!wanted.length) return [];
			const next = tickByText(spec, wanted);
			if (next.ticked.length) applyMarkdownToFragment(fragment, next.markdown, "api");
			return next.ticked;
		});
		if (ticked.length) console.log(JSON.stringify({ tag: "criteria_ticks_reapplied", containerId: row.id, count: ticked.length }));
		return ticked;
	}

	/**
	 * The spec's criteria for `refresh`, one refresh of a project at a time: a runner that rebuilt spec.md from its
	 * files (maybe from before the last ticks) gets the stored ticks back; otherwise a stored tick whose criterion is
	 * unticked was unticked by someone, and is revoked. Taking turns keeps a second refresh from revoking what the
	 * first is putting back.
	 */
	private async readCriteria(row: ContainerRow, workspaceId: string, runnerId: string): Promise<ReturnType<typeof countCriteria>> {
		const { rooms } = this.deps;
		const docId = docIds.container(workspaceId, row.slug);
		const read = () => rooms.read(docId, runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
		const before = this.criteriaReads.get(row.id) ?? Promise.resolve();
		const run = before.catch(() => {}).then(async () => {
			const spec = await read();
			const skips = skippedKeysOf((await this.byId(row.id)) ?? row);
			const criteria = countCriteria(spec, skips);
			if (!rooms.takeRebuilt(docId)) {
				await this.revokeUnticked(row, spec);
				return criteria;
			}
			const stored = (await this.byId(row.id)) ?? row;
			if (criteria.done < stored.criteriaDone && (await this.reapplyTicks(stored)).length) return countCriteria(await read(), skips);
			return criteria;
		});
		// What waits its turn is only the order: a read that failed is the caller's to handle, not an unhandled rejection here.
		const kept = run.catch(() => {}).finally(() => {
			if (this.criteriaReads.get(row.id) === kept) this.criteriaReads.delete(row.id);
		});
		this.criteriaReads.set(row.id, kept);
		return run;
	}

	/**
	 * A criterion with a stored tick that is unticked in the spec while it was not rebuilt: someone unticked it. Its
	 * tick is revoked, so `reapplyTicks` never overrides a person.
	 */
	private async revokeUnticked(row: ContainerRow, spec: string): Promise<void> {
		const unticked = criteriaLines(spec).filter((item) => !item.checked).map((item) => item.text);
		if (!unticked.length) return;
		await this.deps.db
			.update(containerCriterion)
			.set({ revokedAt: new Date() })
			.where(and(eq(containerCriterion.containerId, row.id), inArray(containerCriterion.text, unticked), isNull(containerCriterion.revokedAt)));
	}

	/** `yard spec status`: the stage, its label, the criteria, and a stage an agent asked for that waits for its turn to end. */
	async specStatus(row: ContainerRow): Promise<{ status: ContainerStatus; label: string; criteria: { done: number; total: number; open: number; accepted: boolean }; pending: "done" | "draft" | null }> {
		const criteria = await this.criteriaNow(row);
		const accepted = !!row.criteriaAcceptedAt;
		const info = containerStatusInfo(row.status, { direct: row.flow === "direct", agentState: row.agentState, criteria: { done: criteria.done, total: criteria.total, skipped: criteria.skipped, accepted, priorities: criteria.breakdown?.priorities ?? null } });
		return { status: row.status, label: info.label, criteria: { done: criteria.done, total: criteria.total, open: criteriaHolding(criteria), accepted }, pending: row.statusRequest ?? null };
	}

	/**
	 * `yard spec status done`. From an agent's turn it is only recorded: the turn is still running, so it is applied
	 * when that turn ends well (`onTurnEnd`), without the clean-up a person's Done does. From a person's terminal it is
	 * **Mark done**, at once. Refused while criteria are open that nobody accepted: that stays a person's call.
	 */
	async requestDone(row: ContainerRow, by: { turnId: string } | null): Promise<{ status: ContainerStatus; pending: "done" | null; already: boolean }> {
		if (row.closedAt || row.deletedAt) throw new RequestError(409, "invalid_transition", "The project is closed.");
		if (row.status === "creating") throw new RequestError(409, "spec_not_ready", "The project is still being set up; it can be marked done once its spec is written and worked on.");
		const criteria = await this.criteriaNow(row);
		if (criteriaHolding(criteria) > 0 && !row.criteriaAcceptedAt) {
			throw new RequestError(409, "criteria_open", `${criteriaSentence(criteria, criteria.open)}. Tick them with \`yard criteria tick\`, or leave them open with a reason (\`yard criteria open\`) and let a person accept as is.`);
		}
		if (row.status === "done") return { status: "done", pending: null, already: true };
		if (!by) return { status: (await this.markDone(row)).status, pending: null, already: false };
		await this.set(row.id, { statusRequest: "done", statusRequestTurnId: by.turnId });
		return { status: row.status, pending: "done", already: false };
	}

	/**
	 * `yard spec status draft`, from an agent's turn that wrote a plan for work not done yet: a project worked on without
	 * a spec (prototypes, explorations) reads as done once its progress file is, and the plan written after it would have
	 * no **Start work**. Applied when the turn ends well. Refused while the project is set up or a pull request is open.
	 */
	async requestDraft(row: ContainerRow, by: { turnId: string }): Promise<{ status: ContainerStatus; pending: "draft" | null; already: boolean }> {
		if (row.closedAt || row.deletedAt) throw new RequestError(409, "invalid_transition", "The project is closed.");
		if (row.status === "creating") throw new RequestError(409, "spec_not_ready", "The project is still being set up; it opens as a draft once its spec is written.");
		if (row.status === "draft") return { status: "draft", pending: null, already: true };
		if ((await this.repoRows(row.id)).some(({ link }) => link.prState === "open")) {
			throw new RequestError(409, "pr_open", "A pull request of this project is open: the work is under review, so the project stays where it is. Propose a follow-up project for the new plan instead.");
		}
		await this.set(row.id, { statusRequest: "draft", statusRequestTurnId: by.turnId });
		return { status: row.status, pending: "draft", already: false };
	}

	/**
	 * A `done` the agent asked for in the turn that just ended: applied when the turn ended well, asked nothing and left
	 * nothing running, and the criteria are still all ticked (or accepted). Cleared either way, except for a turn that
	 * carries on: its continuation inherits it. Returns the change to make, with what the chat should say.
	 */
	private async requestedStage(row: ContainerRow, end: TurnEnd, inBackground: boolean): Promise<{ change: Partial<ContainerRow>; say: string | null }> {
		const asked = row.statusRequest && row.statusRequestTurnId && (row.statusRequestTurnId === end.turnId || row.statusRequestTurnId === end.resumesTurnId);
		if (!asked) return { change: {}, say: null };
		if (end.continues || end.held) return { change: { statusRequestTurnId: end.turnId }, say: null };
		const cleared = { statusRequest: null, statusRequestTurnId: null };
		if (row.statusRequest === "draft") {
			// The plan is the spec to work on now: back to draft, where Start work is the step. Not a project being implemented right now.
			if (!end.ok || end.cancelled || !TRANSITIONS[row.status].includes("draft") || this.deps.chats.busy(row.id, ["implement", "spec-draft"])) return { change: cleared, say: null };
			if (row.status === "done") await this.deps.mergeQueue.drop(row, "Merge queue: the agent wrote a new plan, so the project is a draft again and left the queue.");
			return { change: { ...cleared, status: "draft" }, say: "The agent wrote a plan: the project is a draft again. Review spec.md and press Start work." };
		}
		if (!end.ok || end.cancelled || end.questions.length || inBackground || !TRANSITIONS[row.status].includes("done")) return { change: cleared, say: null };
		if (this.deps.chats.busy(row.id)) return { change: cleared, say: "The project was not marked done: another chat of the project is still working." };
		const criteria = await this.criteriaNow(row);
		if (criteriaHolding(criteria) > 0 && !row.criteriaAcceptedAt) return { change: cleared, say: `The project was not marked done: ${criteriaSentence(criteria, criteria.open)}.` };
		return { change: { ...cleared, status: "done" }, say: "The agent marked the project done." };
	}

	async markDone(row: ContainerRow): Promise<ContainerRow> {
		assertTransition(row.status, "done");
		if (this.deps.chats.busy(row.id, ["implement", "spec-draft"])) throw new RequestError(409, "agent_busy", "The agent is still working.");
		const next = await this.set(row.id, { status: "done", agentState: "idle" });
		// Someone said it is finished: that, and a merged pull request, are the two moments checkouts are cleaned up.
		await this.cleanupWorktrees(next, "clean");
		return next;
	}

	/**
	 * "Delete container worktrees when done". Runs when a person marks the
	 * container done (`clean`: every checkout) and when a pull request is
	 * merged (`merged`: that repository's checkout). The agent finishing on
	 * its own does not count: its work still has to be reviewed and pushed.
	 * A checkout with uncommitted or unpushed work is never removed.
	 */
	private async cleanupWorktrees(row: ContainerRow, which: "clean" | "merged"): Promise<void> {
		const { db, links, chats } = this.deps;
		try {
			const ws = await this.workspaceOf(row);
			if (!ws.deleteWorktreesWhenDone || !ws.runnerId || !links.isOnline(ws.runnerId)) return;
			if (chats.busy(row.id)) return;
			await this.refresh(row);
			const gone = (await this.repoRows(row.id)).filter(
				({ link }) => link.mode === "worktree" && link.stats && !link.stats.removed && link.stats.dirty === 0 && link.stats.unpushed === 0 && (which === "clean" || link.prState === "merged"),
			);
			if (!gone.length) return;
			await links.call(ws.runnerId, "container.dropWorktrees", { workspaceId: ws.id, slug: row.slug, repos: gone.map(({ link, repo: r }) => ({ slug: r.slug, branch: link.branch, deleteBranch: true })) }, { timeoutMs: 5 * 60_000 });
			for (const { link, repo: r } of gone) await db.update(containerRepo).set({ stats: { ...link.stats!, removed: true } }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
			this.announce(row);
		} catch (err) {
			console.error(JSON.stringify({ tag: "worktree_cleanup_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) }));
		}
	}

	/** Checks removed worktrees out again before the container is worked on. */
	async restoreWorktrees(row: ContainerRow): Promise<void> {
		const { db, links } = this.deps;
		const removed = (await this.repoRows(row.id)).filter(({ link }) => link.stats?.removed);
		if (!removed.length) return;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		await links.call(runnerId, "container.restoreWorktrees", { workspaceId: ws.id, slug: row.slug, repos: removed.map(({ link, repo: r }) => ({ slug: r.slug, mode: link.mode, branch: link.branch, base: link.base })) }, { timeoutMs: 5 * 60_000 });
		for (const { link, repo: r } of removed) {
			const { removed: _gone, ...stats } = link.stats!;
			await db.update(containerRepo).set({ stats }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		}
	}

	/**
	 * Checks repositories out in a project that exists: a repository it does not have yet (a worktree on
	 * `<slug>` or a read-only checkout), a read-only one made writable, or one removed after its pull request
	 * merged (checked out again on its branch). The rows change only when the runner managed it, so the git surfaces
	 * never list a checkout that is not there. `base`: a new checkout starts from that branch of `origin` (its pull
	 * request going into it) instead of the workspace's; refused for a repository the project already has.
	 */
	async attachRepos(row: ContainerRow, actor: UserRef, wanted: { repoId: string; mode: "worktree" | "readonly"; base?: string }[], opts: { /** `yard worktree add`: the installation's token only (`repos.boxReadToken`). */ fromBox?: boolean } = {}): Promise<ContainerRow> {
		const { db, links, repos, broker } = this.deps;
		if (row.closedAt || row.deletedAt || row.status === "creating") throw new RequestError(409, "invalid_transition", "Repositories can be added once the project is set up and while it is open.");
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const mounted = await db.select({ repo, status: workspaceRepo.status, branch: workspaceRepo.branch, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		const existing = await this.repoRows(row.id);
		const inserted: string[] = [];
		const promoted: { repoId: string; branch: string }[] = [];
		const restored: string[] = [];
		const touched: (typeof mounted)[number]["repo"][] = [];
		// Each chosen base is checked before anything changes, so a wrong one leaves the project as it was.
		const bases = new Map<string, string>();
		for (const w of wanted) {
			if (!w.base) continue;
			const found = mounted.find((m) => m.repo.id === w.repoId);
			if (!found) throw new RequestError(404, "repo_not_found", "That repository is not mounted in this workspace.");
			const have = existing.find((e) => e.repo.id === w.repoId);
			if (have) throw new RequestError(409, "base_fixed", `${found.repo.slug} is already checked out on ${have.link.branch}; its base cannot change here.`);
			bases.set(w.repoId, await this.baseToStartFrom(ws, actor, found.repo, found.branch ?? found.repo.defaultBranch, w.base, opts.fromBox));
		}
		for (const w of wanted) {
			const found = mounted.find((m) => m.repo.id === w.repoId);
			if (!found) throw new RequestError(404, "repo_not_found", "That repository is not mounted in this workspace.");
			if (found.status === "error") throw new RequestError(409, "repo_not_ready", `${found.repo.fullName} could not be cloned; fix it in the workspace first.`);
			if (found.readOnly && w.mode === "worktree") throw readOnlyError(found.repo.fullName);
			const have = existing.find((e) => e.repo.id === w.repoId);
			const from = bases.get(w.repoId) ?? found.branch ?? found.repo.defaultBranch;
			if (!have) {
				await db.insert(containerRepo).values({ containerId: row.id, repoId: w.repoId, mode: w.mode, branch: w.mode === "worktree" ? containerBranch(row.slug) : from, base: `origin/${from}` });
				inserted.push(w.repoId);
			} else if (have.link.mode === "readonly" && w.mode === "worktree") {
				await db.update(containerRepo).set({ mode: "worktree", branch: containerBranch(row.slug) }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, w.repoId)));
				promoted.push({ repoId: w.repoId, branch: have.link.branch });
			} else if (have.link.stats?.removed) {
				// Removed when its pull request merged ("Delete worktrees when done"): asking for it again brings it back.
				restored.push(w.repoId);
			} else continue;
			if (!touched.some((t) => t.id === found.repo.id)) touched.push(found.repo);
		}
		if (!touched.length) return row;
		try {
			// Clones one that is still cloning, and branches from what is on GitHub now.
			for (const r of touched) await repos.sync(ws, r, actor.id, { fromBox: opts.fromBox });
			const rows = (await this.repoRows(row.id)).filter(({ repo: r }) => touched.some((t) => t.id === r.id));
			await links.call(runnerId, "container.attachRepos", { workspaceId: ws.id, slug: row.slug, repos: rows.map(({ link, repo: r }) => ({ slug: r.slug, mode: link.mode, branch: link.branch, base: link.base })) }, { timeoutMs: 15 * 60_000 });
		} catch (err) {
			if (inserted.length) await db.delete(containerRepo).where(and(eq(containerRepo.containerId, row.id), inArray(containerRepo.repoId, inserted)));
			for (const p of promoted) await db.update(containerRepo).set({ mode: "readonly", branch: p.branch }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, p.repoId)));
			if (err instanceof RequestError && err.code === "unknown_method") throw new RequestError(409, "runner_update_required", "This workspace's computer is too old to add repositories to a project; update it and try again.");
			throw err;
		}
		for (const { link, repo: r } of existing.filter(({ repo: r }) => restored.includes(r.id))) {
			const { removed: _gone, ...stats } = link.stats!;
			await db.update(containerRepo).set({ stats }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		}
		const next = (await this.byId(row.id)) ?? row;
		this.announce(next);
		for (const r of touched) broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: r.slug });
		return this.refresh(next).catch(() => next);
	}

	/** The project's "needs your input" and "stopped with an error" notifications no longer need anyone. */
	private async settleAsks(containerId: string): Promise<void> {
		await settle(this.deps, subjects.containerInput(containerId));
		await settle(this.deps, subjects.containerError(containerId));
	}

	private async onTurnEnd(end: TurnEnd): Promise<void> {
		if (!end.chat.containerId) return;
		const row = await this.byId(end.chat.containerId);
		if (!row) return;
		// Out of AI usage: the work waits for the account and carries on by itself, in the same stage.
		if (end.held) {
			const kept = (await this.requestedStage(row, end, false)).change;
			if (Object.keys(kept).length) await this.set(row.id, kept);
			if (!this.deps.chats.busy(row.id)) await this.set(row.id, { agentState: "idle", error: null });
			return;
		}
		const who = end.mode === "implement" ? (row.startedBy ?? end.userId) : end.userId;
		const href = await this.href(row);
		const subject = (kind: "needs_input" | "done" | "error") => (kind === "needs_input" ? subjects.containerInput(row.id) : kind === "error" ? subjects.containerError(row.id) : undefined);
		const tell = (kind: "needs_input" | "done" | "error", title: string, body: string) => notify(this.deps, { userId: who, workspaceId: row.workspaceId, kind, title, body, href, email: kind === "needs_input" ? "agent_input" : "agent_result", subject: subject(kind) });

		// A turn that was cut off and carries on by itself is not an error of the project's.
		// Nor is the workspace's reviewer failing on its diff: that shows on the review, never as the project's error.
		const failed = end.continues || (!!row.review?.chatId && row.review.chatId === end.chat.id) ? null : end.error;
		// Work the agent left running in the box (this turn's, or another chat's of the project): not done yet. The turn
		// that picks up its result, once it ends, decides that. A server it left (a dev server) is not waited for.
		const inBackground = !failed && !end.cancelled && !end.questions.length && (end.background.some(waitsOn) || (await this.deps.chats.containerWaitsOn(row.id)).length > 0);
		const stopped = await this.stoppedEarly(row, end, inBackground);
		let next: Partial<ContainerRow> = { agentState: failed ? "error" : end.questions.length ? "awaiting_input" : inBackground ? "background" : "idle", error: failed?.message ?? null, errorAuth: !!failed?.auth };
		// Someone's side conversation ended while the agent is still at work in another chat: the project is still busy.
		if (end.mode === "chat" && this.deps.chats.busy(row.id)) next = {};
		else this.clearActivity(row.id);
		if (end.questions.length) await tell("needs_input", `“${row.title}” needs your input`, end.questions.map((q) => q.question).join("\n"));
		else if (failed && end.mode !== "chat") await tell("error", `“${row.title}” stopped with an error`, failed.message);

		if (end.mode === "spec-draft" && row.status === "creating" && !end.questions.length) {
			// Even after an error the container opens as a draft: the spec can be written by hand or the agent asked again.
			next = { ...next, status: "draft" };
		} else if (end.mode === "implement" && row.status === "ready") {
			if (end.cancelled) next = { ...next, status: "draft", agentState: "idle" };
			else if (stopped?.carriesOn) await this.deps.chats.post(end.chat, { role: "system", text: `The agent ended its turn with ${stopped.sentence}. Yard asked it to carry on (${stopped.attempt} of ${MAX_CARRY_ONS}).` }).catch(() => {});
			else if (stopped && !(end.todos.length && end.todos.every((t) => t.status === "completed"))) {
				// No finished to-do list and no finished progress file: nothing says the agent finished, so the project reads as stopped.
				await tell("error", `“${row.title}” stopped early`, `The agent stopped with ${stopped.sentence}. Continue working, or look at what it left.`);
				await this.deps.chats.post(end.chat, { role: "system", text: `The agent stopped early with ${stopped.sentence}, after being asked to carry on ${MAX_CARRY_ONS} times without ticking a criterion. Continue working, or look at what it left.` }).catch(() => {});
			} else if (end.ok && !end.questions.length && !inBackground && (end.todos.every((t) => t.status === "completed") || progressFinished(row.progress))) {
				// Done is decided by the to-do list, or by the progress file the team sees (`state: done`, every step done): a
				// to-do left open from an earlier part of the turn does not leave finished work "stopped". Criteria still
				// unticked change what is said, not the stage.
				next = { ...next, status: "done" };
				const criteria = await this.criteriaNow(row);
				const open = criteriaHolding(criteria);
				if (open > 0) {
					await tell("done", finishedTitle(row.title, criteria), openCriteriaText(criteriaRanked(criteria) ? criteria.open.filter((item) => (item.priority ?? "must") === "must") : criteria.open, open));
					// Said in the chat too, whether or not anything is pushed: the project is not finished as the spec asks.
					if (!row.criteriaAcceptedAt) await this.deps.chats.post(end.chat, { role: "system", text: `The agent finished with ${criteriaSentence(criteria, criteria.open)}. Continue working, or accept as is.` }).catch(() => {});
				} else await tell("done", finishedTitle(row.title, criteria), "The agent finished the spec. Review the changes and open pull requests.");
			}
		}
		// `yard spec status done` from this turn: settled before the automations, so a push sees the new stage. The agent
		// finishing is not a person's Done: no worktree is cleaned up.
		const requested = await this.requestedStage(row, end, inBackground);
		next = { ...next, ...requested.change };
		if (requested.say) await this.deps.chats.post(end.chat, { role: "system", text: requested.say }).catch(() => {});
		// Nothing to change (a side chat ended while another is at work): the automations still run.
		const updated = Object.keys(next).length ? await this.set(row.id, next) : row;
		await this.syncBlock(updated);
		const fresh = await this.refresh(updated).catch(() => updated);
		// Not while its background work runs (the turn that picks it up pushes) or when it stopped early: a half-done tree stays where it is.
		const hold = inBackground ? { why: "the agent's background work is still running; the turn that picks up its result pushes when it ends." } : stopped?.carriesOn ? { why: null } : stopped ? { why: `the agent stopped early with ${stopped.sentence}. Continue working, or push from the Git panel.` } : null;
		await this.automate(fresh, end, row.status, hold).catch((err) => console.error(JSON.stringify({ tag: "container_automation_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
	}

	/**
	 * An implement turn that ended well, asked nothing and left nothing running, with must-haves open and no reason
	 * given for them, while the progress file says neither blocked nor done: the agent stopped early. It is asked to
	 * carry on, until it has been asked `MAX_CARRY_ONS` times in a row without ticking a criterion. A criterion left open
	 * with a reason (`yard criteria open`), and one blocked by the base branch, are the agent's answer, not a stop.
	 */
	private async stoppedEarly(row: ContainerRow, end: TurnEnd, inBackground: boolean): Promise<{ sentence: string; carriesOn: boolean; attempt: number } | null> {
		// A turn someone asked for starts the count again.
		if (!end.resumesTurnId) this.carryOns.delete(row.id);
		if (end.mode !== "implement" || row.status !== "ready" || !end.ok || end.questions.length || inBackground || row.criteriaAcceptedAt) return null;
		// What the agent wrote last, should the event for it still be on its way.
		const { progress } = await this.refresh(row).catch(() => row);
		if (progress?.state === "done" || progress?.state === "blocked" || progress?.phases.some((phase) => phase.steps.some((step) => step.status === "blocked"))) return null;
		const criteria = await this.criteriaNow(row);
		const holding = criteriaHolding(criteria);
		const musts = criteriaRanked(criteria) ? criteria.open.filter((item) => (item.priority ?? "must") === "must") : criteria.open;
		const unanswered = musts.filter((item) => !item.reason && !item.blocked);
		// `open` is cut short: past its end nothing is known of a reason.
		if (!holding || (!unanswered.length && holding <= musts.length)) {
			this.carryOns.delete(row.id);
			return null;
		}
		const sentence = criteriaSentence(criteria, criteria.open);
		const last = this.carryOns.get(row.id);
		const attempt = last && criteria.done <= last.done ? last.count + 1 : 1;
		if (attempt > MAX_CARRY_ONS) return { sentence, carriesOn: false, attempt: MAX_CARRY_ONS };
		const queued = await this.deps.chats.queueCarryOn(end.chat, { userId: end.userId, mode: end.mode, turnId: end.turnId, text: carryOnMessage(unanswered.length ? unanswered : musts) }).catch(() => false);
		if (!queued) return { sentence, carriesOn: false, attempt };
		this.carryOns.set(row.id, { count: attempt, done: criteria.done });
		return { sentence, carriesOn: true, attempt };
	}

	/**
	 * The workspace's automations, after a turn that ended well and asked nothing. They act as the person whose
	 * turn it was, with that person's GitHub connection, and say in their chat what they did or why they did not.
	 *
	 * - Auto-approve: the first spec is worked on at once, as if its author had pressed Work.
	 * - Auto-push: what the agent left uncommitted is committed, then every worktree branch is pushed.
	 * - Auto-open pull requests: the pushed branches that have none get one.
	 */
	private async automate(row: ContainerRow, end: TurnEnd, before: ContainerStatus, hold: { why: string | null } | null): Promise<void> {
		const { db, chats, links, githubUsers } = this.deps;
		if (!end.ok || end.questions.length || row.closedAt || row.deletedAt) return;
		const ws = await this.workspaceOf(row);
		if (!ws.autoApproveSpec && !ws.autoPush) return;
		const say = (text: string) => chats.post(end.chat, { role: "system", text }).then(
			() => {},
			() => {},
		);
		const locked = await this.readOnlyRepos(ws.id);
		const trees = () => this.repoRows(row.id).then((rows) => rows.filter(({ link, repo: r }) => (link.mode === "worktree" || (link.mode === "direct" && link.directBranch === "new")) && link.stats && !link.stats.removed && !locked.has(r.id)));
		const unpushed = async () => (await trees()).some(({ link }) => link.stats!.dirty > 0 || (link.stats!.commits > 0 && !(link.stats!.pushed && link.stats!.unpushed === 0)));
		// Auto-push is on and there is work to push, but it cannot happen now: said in the chat, never skipped silently.
		const notPushed = async (why: string) => {
			if (ws.autoPush && end.mode !== "spec-draft" && (await unpushed())) await say(`Nothing was pushed automatically: ${why}`);
		};
		if (ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) {
			await notPushed("the workspace's computer is offline. Push from the Git panel once it is back.");
			return;
		}
		const runnerId = ws.runnerId;
		const [actor] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, end.userId));
		if (!actor) return;
		const reason = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 300);

		if (end.mode === "spec-draft") {
			if (!ws.autoApproveSpec || before !== "creating" || row.status !== "draft") return;
			const spec = await this.deps.rooms.read(docIds.container(ws.id, row.slug), runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
			// An agent that wrote nothing has nothing to approve.
			if (!spec.trim()) return;
			try {
				await say("The spec is approved automatically (a setting of this workspace): work starts now.");
				await this.start(row, actor, {});
			} catch (err) {
				await say(`The spec could not be started automatically: ${reason(err)} Press Work to start it.`);
			}
			return;
		}

		// Pushed in every stage (a project worked on only through chat stays a draft), but not while it is set up.
		if (!ws.autoPush) return;
		if (row.status === "creating") return notPushed("the project is still being set up.");
		if (hold) return hold.why ? notPushed(hold.why) : undefined;
		// Another chat's agent is still changing the worktrees: its own turn end pushes.
		if (chats.busy(row.id)) return notPushed("another chat of this project is still working; its turn will push when it ends.");
		if (!(await trees()).some(({ link }) => link.stats!.dirty > 0 || (link.stats!.commits > 0 && !(link.stats!.pushed && link.stats!.unpushed === 0)) || (ws.autoOpenPr && link.stats!.pushed && !link.prState))) return;

		let git: Awaited<ReturnType<typeof githubUsers.actor>>;
		try {
			git = await githubUsers.actor(actor);
		} catch (err) {
			await say(`Nothing was pushed automatically: ${reason(err)}`);
			return;
		}
		const done: string[] = [];
		const failed: string[] = [];

		// Code changes are always committed: what the agent left behind is committed as it is, in the person's name.
		for (const { link, repo: r } of await trees()) {
			if (link.stats!.dirty === 0) continue;
			try {
				const { sha } = await links.call(runnerId, "git.commit", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: r.slug }, message: `Uncommitted changes of “${row.title}”`, author: git.author }, { timeoutMs: 5 * 60_000 });
				if (sha) done.push(`Committed what was left uncommitted in ${r.fullName}.`);
			} catch (err) {
				failed.push(`${r.fullName} has uncommitted changes that could not be committed: ${reason(err)}`);
			}
		}
		await this.refresh(row).catch(() => {});

		const pushed: string[] = [];
		for (const { link, repo: r } of await trees()) {
			if (link.stats!.commits === 0 || (link.stats!.pushed && link.stats!.unpushed === 0)) continue;
			try {
				await links.call(runnerId, "git.push", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: r.slug }, auth: { token: git.token }, url: r.cloneUrl }, { timeoutMs: 10 * 60_000 });
				pushed.push(r.fullName);
			} catch (err) {
				failed.push(`${r.fullName} could not be pushed: ${reason(err)}`);
			}
		}
		if (pushed.length) done.push(`Pushed ${pushed.join(", ")}.`);
		const current = await this.refresh(row).catch(() => row);

		if (ws.autoOpenPr) {
			try {
				const opened = await this.openPulls(current, ws, runnerId, actor, git.token, {}, true);
				const drafts = opened.some((p) => p.draft) ? "draft " : "";
				if (opened.length) done.push(`Opened ${opened.length === 1 ? `a ${drafts}pull request` : `${drafts}pull requests`}: ${opened.map((p) => p.url).join(" , ")}`);
			} catch (err) {
				failed.push(`A pull request could not be opened: ${reason(err)}`);
			}
		}
		if (done.length || failed.length) {
			// What was pushed or opened is not finished as the spec asks while criteria are open: the message ends saying so.
			const open = done.length ? (await this.openNow(row)).sentence : "";
			await say([...done, ...failed, ...(open ? [`${open}.`] : [])].join("\n"));
		}
		const last = await this.byId(row.id);
		if (last) this.announce(last);
	}

	/** Keeps the canvas block's title in step with the row. */
	private async syncBlock(row: ContainerRow): Promise<void> {
		const ws = await this.workspaceOf(row);
		if (!row.blockId || !ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) return;
		await this.deps.rooms
			.edit(docIds.workspace(ws.id), ws.runnerId, (doc) => {
				const block = getBlock(doc, row.blockId!);
				if (block?.type === "container" && block.title !== row.title) updateBlock(doc, block.id, { title: row.title });
				if (row.chatLogBlockId) {
					const log = getBlock(doc, row.chatLogBlockId);
					if (log?.type === "chatlog" && log.title !== row.title) updateBlock(doc, log.id, { title: row.title });
				}
			})
			.catch(() => {});
	}

	/** The project's own verification depth (null: the workspace's), told to its agent from its next turn. */
	setVerificationDepth(row: ContainerRow, depth: ContainerRow["verificationDepth"]): Promise<ContainerRow> {
		return this.set(row.id, { verificationDepth: depth });
	}

	/**
	 * Gives the project's box limits of its own (each null field: the workspace's). The runner hears it at once and
	 * restarts that box with them, so it has to be online.
	 */
	async setLimits(row: ContainerRow, limits: { cpus: number | null; memoryMb: number | null; shmMb: number | null }): Promise<ContainerRow> {
		if (row.limitCpus === limits.cpus && row.limitMemoryMb === limits.memoryMb && row.shmMb === limits.shmMb) return row;
		const ws = await this.workspaceOf(row);
		if (ws.status !== "ready" || !ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer is offline, so this cannot be changed right now.");
		const next = await this.set(row.id, { limitCpus: limits.cpus, limitMemoryMb: limits.memoryMb, shmMb: limits.shmMb });
		await this.deps.links.call(ws.runnerId, "workspace.provision", await provisionInput(this.deps.db, ws), { timeoutMs: 180_000 });
		this.announce(next);
		return next;
	}

	async rename(row: ContainerRow, title: string): Promise<ContainerRow> {
		const next = await this.set(row.id, { title });
		await this.syncBlock(next);
		return next;
	}

	// ---- measured state ----------------------------------------------------------------

	/**
	 * Asks the runner for branch state and reads the spec's checklist; stores both on the rows. A project is measured
	 * by one refresh at a time, in the order asked: two that overlapped could otherwise store the older measure last
	 * (a merge read as half done just before its commit, kept after it), and nothing would read it again.
	 */
	refresh(row: ContainerRow): Promise<ContainerRow> {
		const before = this.measures.get(row.id);
		// One that waited reads the row again: the refresh before it changed it.
		const run = (before ?? Promise.resolve()).then(async () => this.measure(before ? ((await this.byId(row.id)) ?? row) : row));
		const kept = run.catch(() => {});
		this.measures.set(row.id, kept);
		void kept.then(() => {
			if (this.measures.get(row.id) === kept) this.measures.delete(row.id);
		});
		return run;
	}

	private async measure(row: ContainerRow): Promise<ContainerRow> {
		const { db, links, rooms } = this.deps;
		const ws = await this.workspaceOf(row);
		// A workspace in error (its runner does not have it, say) has nothing to measure; asking would only fail again.
		// Nor has a project from an old chat, which has no directory yet.
		if (row.convertedAt || !ws.runnerId || !links.isOnline(ws.runnerId) || row.status === "creating" || ws.status === "error") return row;
		const adopted = !row.closedAt && (await this.adoptWorktrees(row, ws, ws.runnerId));
		const rows = await this.repoRows(row.id);
		const status = await links.call(ws.runnerId, "container.status", { workspaceId: ws.id, slug: row.slug, repos: rows.filter((r) => r.link.mode === "worktree" || r.link.mode === "direct").map((r) => ({ slug: r.repo.slug, base: r.link.base })) }, { timeoutMs: 60_000 });
		let additions = 0;
		let deletions = 0;
		const pushes: ChatGitEvent[] = [];
		for (const s of status.repos) {
			const match = rows.find((r) => r.repo.slug === s.slug);
			if (!match) continue;
			additions += s.additions;
			deletions += s.deletions;
			// Everything on GitHub now that was not before: a push, from here, by the agent or in a terminal. Nothing is
			// said on the first measure (nothing to compare with).
			const old = match.link.stats;
			if (old && !old.removed && s.pushed && s.unpushed === 0 && s.commits > 0 && (!old.pushed || old.unpushed > 0)) {
				const key = `${row.id}:${match.repo.id}`;
				const hint = this.pushers.get(key);
				this.pushers.delete(key);
				const by = hint && Date.now() - hint.at < 2 * 60_000 ? hint.name : null;
				pushes.push({ kind: "pushed", repo: match.repo.slug, branch: match.link.branch, commits: old.pushed ? old.unpushed : s.commits, by, onGitHub: false });
			}
			await db
				.update(containerRepo)
				.set({ stats: { head: s.head, additions: s.additions, deletions: s.deletions, commits: s.commits, dirty: s.dirty, pushed: s.pushed, unpushed: s.unpushed, aheadBase: s.aheadBase, behindBase: s.behindBase, upstreamBehind: s.upstreamBehind, operation: s.operation, conflicted: s.conflicted.slice(0, 200) } })
				.where(eq(containerRepo.id, match.link.id));
		}
		// Follow-ups move with what they follow, once this measure has its head.
		void this.syncFollowUps(row).catch((err) => console.warn(JSON.stringify({ tag: "follow_up_sync_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
		// Sub-projects made from this project's branch move with it too.
		void this.syncChildren(row).catch((err) => console.warn(JSON.stringify({ tag: "child_sync_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
		for (const event of pushes) await this.gitEvent(row, event);
		const criteria = await this.readCriteria(row, ws.id, ws.runnerId);
		await this.attachBlocks(row.id, criteria);
		// What the git actions show (behind the base, a merge half done) has no column of its own to compare: the stored measure is.
		const gitState = (list: { link: { stats: unknown } }[]) => canonical(list.map((r) => r.link.stats));
		// "Accept as is" was about the criteria as they were: once they change, it no longer holds.
		const criteriaChanged = criteria.done !== row.criteriaDone || criteria.total !== row.criteriaTotal || canonical(criteria.open) !== canonical(row.criteriaOpen);
		// A skip goes once its criterion is ticked or gone from the spec. Read fresh: a skip made since `row` was read stays.
		const skippedNow = ((await this.byId(row.id)) ?? row).criteriaSkipped;
		const skippedKept = skippedNow.filter((item) => criteria.skippedKeys.has(criterionKey(item.text)));
		const skipsChanged = skippedKept.length !== skippedNow.length;
		// The progress file as it is now: a `container.progress` event that was missed (a reconnect) is made up for here.
		const progress = status.progress === undefined || sameProgress(status.progress, row.progress) ? undefined : status.progress;
		// The report file, made up for the same way. A closed project's files are gone, not its report.
		const report = status.report === undefined || row.closedAt || status.report === (row.report ?? null) ? undefined : status.report;
		// By content: a jsonb column hands keys back in its own order, and a read that always "changed" announces itself for ever.
		const breakdownChanged = canonical(criteria.breakdown) !== canonical(row.criteriaBreakdown ?? null);
		const changed = additions !== row.additions || deletions !== row.deletions || criteriaChanged || breakdownChanged || skipsChanged || progress !== undefined || report !== undefined || gitState(rows) !== gitState(await this.repoRows(row.id));
		const next = await this.set(row.id, { additions, deletions, criteriaDone: criteria.done, criteriaTotal: criteria.total, criteriaOpen: criteria.open, criteriaBreakdown: criteria.breakdown, ...(skipsChanged ? { criteriaSkipped: skippedKept } : {}), ...(criteriaChanged ? { criteriaAcceptedAt: null } : {}), ...(progress !== undefined ? { progress } : {}), ...(report !== undefined ? { report, reportAt: report === null ? null : new Date() } : {}) }, { quiet: true });
		if (progress !== undefined) this.publishProgress(next);
		if (report !== undefined) this.reportChanged(row, next);
		if (changed || adopted) this.announce(next);
		// The pull requests say which criteria are open, and are drafts until none are.
		if (criteriaChanged && rows.some(({ link }) => link.prState === "open" && link.prNumber)) this.syncCriteriaPullsSoon(next);
		return next;
	}

	/**
	 * Criteria blocked by the base branch (`yard tests compare --for`) onto the open ones, matched by `criterionKey`.
	 * A block whose criterion was ticked or edited away goes.
	 */
	private async attachBlocks(containerId: string, criteria: { open: OpenCriterion[]; openKeys: Set<string> }): Promise<void> {
		const baselines = this.deps.testBaselines;
		await baselines.prune(containerId, criteria.openKeys);
		const blocks = await baselines.blocks(containerId);
		if (!blocks.length) return;
		for (const item of criteria.open) {
			const b = blocks.find((x) => x.criterion === criterionKey(item.text));
			if (b) item.blocked = { repo: b.repo, branch: b.branch, baseSha: b.baseSha, failures: b.failures.slice(0, BLOCK_FAILURES), count: b.failures.length, conflict: b.conflict, checkedAt: b.checkedAt.toISOString() };
		}
	}

	/**
	 * Checkouts made in the project without Yard (an agent's own `git worktree add`) become the project's: a
	 * repository of the workspace checked out at `<slug>/<repo>` with no row gets one, and a read-only row whose
	 * checkout is now on a branch becomes a worktree on it. True when a row changed.
	 */
	private async adoptWorktrees(row: ContainerRow, ws: WorkspaceRow, runnerId: string): Promise<boolean> {
		const { db, links } = this.deps;
		const found = await links.call(runnerId, "container.worktrees", { workspaceId: ws.id, slug: row.slug }, { timeoutMs: 60_000 }).catch((err) => {
			// A runner from before the scan cannot say: said once per runner, so an outdated one is noticed.
			const code = err instanceof RequestError ? err.code : "error";
			if (code === "unknown_method" && !this.scanUnsupported.has(runnerId)) {
				this.scanUnsupported.add(runnerId);
				console.warn(JSON.stringify({ tag: "worktree_scan_unsupported", runnerId, note: "update this runner: checkouts made in a project without Yard are not picked up until then" }));
			} else if (code === "workspace_not_provisioned") {
				// Said once per workspace and runner, not on every refresh: the workspace itself is marked (lib/workspaces.ts).
				const key = `${runnerId}:${ws.id}`;
				if (!this.missingOnRunner.has(key)) {
					this.missingOnRunner.add(key);
					console.error(JSON.stringify({ tag: "workspace_missing_on_runner", workspaceId: ws.id, runnerId, containerId: row.id }));
				}
			} else if (code !== "unknown_method") console.warn(JSON.stringify({ tag: "worktree_scan_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) }));
			return null;
		});
		if (!found?.worktrees.length) return false;
		const mounted = await db.select({ repo, branch: workspaceRepo.branch, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		const existing = await this.repoRows(row.id);
		let changed = false;
		for (const tree of found.worktrees) {
			if (tree.dir !== tree.repo) continue;
			const m = mounted.find((x) => x.repo.slug === tree.repo);
			if (!m) continue;
			// A read-only repository's checkout made by hand stays the agent's own: never adopted as the project's worktree.
			if (m.readOnly && tree.branch) {
				const key = `${row.id}:${m.repo.id}`;
				if (!this.adoptRefused.has(key)) {
					this.adoptRefused.add(key);
					console.warn(JSON.stringify({ tag: "worktree_adopt_refused_read_only", containerId: row.id, repo: tree.repo }));
				}
				continue;
			}
			const from = m.branch ?? m.repo.defaultBranch;
			const have = existing.find((e) => e.repo.id === m.repo.id);
			if (!have) {
				await db.insert(containerRepo).values({ containerId: row.id, repoId: m.repo.id, mode: tree.branch ? "worktree" : "readonly", branch: tree.branch ?? from, base: `origin/${from}` }).onConflictDoNothing();
			} else if (have.link.mode === "readonly" && tree.branch) {
				await db.update(containerRepo).set({ mode: "worktree", branch: tree.branch }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, m.repo.id)));
			} else continue;
			changed = true;
			console.log(JSON.stringify({ tag: "worktree_adopted", containerId: row.id, repo: tree.repo, branch: tree.branch }));
			this.deps.broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: tree.repo });
		}
		return changed;
	}

	private publishProgress(row: ContainerRow): void {
		this.deps.broker.publish(`ws:${row.workspaceId}`, "container.progress", { workspaceId: row.workspaceId, containerId: row.id, progress: row.progress ?? null });
	}

	/** A report written or removed: everyone's cards read it again, and a first one goes up large beside the project (`placeReport`). */
	private reportChanged(before: ContainerRow, row: ContainerRow): void {
		this.publishReport(row);
		if (before.report || !row.report) return;
		void this.placeReport(row).catch((err) => console.error(JSON.stringify({ tag: "report_block_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
	}

	private publishReport(row: ContainerRow): void {
		this.deps.broker.publish(`ws:${row.workspaceId}`, "container.report", { workspaceId: row.workspaceId, containerId: row.id, container: row.slug, reportAt: row.report ? (row.reportAt?.toISOString() ?? null) : null });
	}

	/** The project's report, as the agent wrote it. Read from the project's row: a closed project still has it. */
	async report(row: ContainerRow): Promise<ContainerReport> {
		if (!row.report) throw new RequestError(404, "report_not_found", "This project has no report yet. The agent writes one when the work is done.");
		return { text: row.report, updatedAt: (row.reportAt ?? row.createdAt).toISOString(), followUps: await followUpEntries(this.deps, row) };
	}

	/** The repositories marked read-only in a workspace: never checked out as a worktree, written to or pushed. */
	async readOnlyRepos(workspaceId: string): Promise<Set<string>> {
		const rows = await this.deps.db.select({ repoId: workspaceRepo.repoId }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.readOnly, true)));
		return new Set(rows.map((r) => r.repoId));
	}

	/** Refreshes soon, once, however many changes arrive in the meantime. */
	private refreshSoon(containerId: string): void {
		if (this.refreshing.has(containerId)) return;
		this.refreshing.set(
			containerId,
			setTimeout(() => {
				this.refreshing.delete(containerId);
				// Best effort: the runner or the database may be gone by now (shutdown).
				void this.byId(containerId)
					.then((row) => (row ? this.refresh(row) : null))
					.catch(() => {});
			}, 1500),
		);
	}

	/** Drops pending work at shutdown. */
	shutdown(): void {
		for (const timer of this.refreshing.values()) clearTimeout(timer);
		this.refreshing.clear();
		for (const timer of this.specEdits.values()) clearTimeout(timer);
		this.specEdits.clear();
		if (this.prSweep) clearInterval(this.prSweep);
		this.prSweep = null;
		if (this.retentionSweep) clearInterval(this.retentionSweep);
		this.retentionSweep = null;
	}

	// ---- linked blocks -----------------------------------------------------------------

	/** Drops links whose copy is no longer on the project's canvas. */
	private async pruneLinks(workspaceId: string, slug: string, runnerId: string): Promise<void> {
		const row = await this.bySlug(workspaceId, slug);
		// While it is being created the runner is still copying the linked blocks in.
		if (!row || row.closedAt || row.status === "creating" || !row.links.length) return;
		const present = await this.deps.rooms.read(docIds.container(workspaceId, slug), runnerId, (doc) => new Set(readBlocks(doc).map((b) => b.origin ?? b.id)));
		const kept = row.links.filter((id) => present.has(id));
		if (kept.length !== row.links.length) await this.set(row.id, { links: kept });
	}

	/**
	 * Projects used to have a frame block on the workspace canvas that also held
	 * the list of linked blocks. The first time such a project is touched with
	 * its runner online, the list moves to the row and the frame is deleted.
	 */
	async withoutFrame(row: ContainerRow): Promise<ContainerRow> {
		if (!row.blockId) return row;
		const ws = await this.workspaceOf(row);
		if (!ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) return row;
		try {
			const links = await this.deps.rooms.edit(docIds.workspace(ws.id), ws.runnerId, (doc) => {
				const frame = getBlock(doc, row.blockId!) as { type?: string; links?: string[] } | null;
				if (frame?.type === "container") deleteBlocks(doc, [row.blockId!]);
				return frame?.links ?? [];
			});
			return await this.set(row.id, { blockId: null, links: [...new Set([...row.links, ...links])] }, { quiet: true });
		} catch {
			return row;
		}
	}

	/** Copies blocks of a sheet (the workspace canvas unless `sheetId`) into the project. The caller has checked the sheet is the person's to read. */
	/**
	 * Links things into a project after it was made, the way it was made: blocks of a sheet, and things and files
	 * given as context, each resolved with everything it depends on (a doc and what it references), as `actor` may
	 * open them. The repositories that context reads are checked out read only when the project has no checkout of
	 * them yet. Returns how many blocks were linked.
	 */
	async link(row: ContainerRow, actor: UserRef, input: { blockIds: string[]; sheetId?: string | null; context?: ContextEntity[]; contextPaths?: string[] }): Promise<number> {
		const { db, links } = this.deps;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const sheetId = input.sheetId ?? null;
		const mounted = await db.select({ repo, status: workspaceRepo.status, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		const docsHome = await docsPlace(db, actor.id, ws.id, sheetId);
		const host = workspaceHost(this.deps, { runnerId, userId: actor.id, workspaceId: ws.id }, { home: sheetId, docSheets: [...new Set([docsHome?.sheetId ?? null, null])], repos: mounted.map((m) => ({ repoId: m.repo.id, slug: m.repo.slug })) });
		const given = [...entitiesOfBody({ others: [{ sheetId, blockIds: input.blockIds }], context: input.context, contextPaths: input.contextPaths }, { lookup: await host.lookup() })];
		const resolved = await projectContextOf(await resolveContext(given, host), host);
		let copied = 0;
		if (compareVersions(links.version(runnerId) ?? "0.0.0", MIN_PLAN_VERSION) >= 0) copied = (await links.call(runnerId, "container.applyPlan", { workspaceId: ws.id, slug: row.slug, plan: resolved.plan })).copied;
		else for (const group of resolved.plan.blocks) copied += (await links.call(runnerId, "container.copyBlocks", { workspaceId: ws.id, slug: row.slug, direction: "link", blockIds: group.ids, ...(group.sheet ? { sheet: group.sheet } : {}) })).copied;
		// What the linked context reads of a repository is there to read: a read-only checkout when the project has none.
		const have = new Set((await this.repoRows(row.id)).filter(({ link }) => !link.stats?.removed).map(({ repo: r }) => r.id));
		const missing = resolved.repos.flatMap((slug) => mounted.find((m) => m.repo.slug === slug && m.status !== "error" && !have.has(m.repo.id))?.repo.id ?? []);
		if (missing.length) await this.attachRepos(row, actor, missing.map((repoId) => ({ repoId, mode: "readonly" as const }))).catch((err) => console.error(JSON.stringify({ tag: "link_repos_failed", container: row.id, error: String(err) })));
		const current = await this.withoutFrame(await this.byId(row.id) ?? row);
		await this.set(row.id, { links: [...new Set([...current.links, ...resolved.linked])], context: mergeManifest(current.context, resolved.plan.manifest) });
		await trackGiven(this.deps, row, runnerId, actor, resolved.plan);
		return copied;
	}

	async unlink(row: ContainerRow, blockId: string): Promise<void> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const current = await this.withoutFrame(row);
		await this.deps.rooms.edit(docIds.container(ws.id, row.slug), runnerId, (doc) => deleteBlocks(doc, [blockId]));
		await this.set(row.id, { links: current.links.filter((id) => id !== blockId) });
	}

	/**
	 * Takes given things out of the project again by their manifest keys (a drop's Undo): out of the row's Context
	 * and `.yard/context.json`, and the files Yard wrote for them (`.yard/run/…`) removed. Files copied in are kept:
	 * the agent may have changed them.
	 */
	async forget(row: ContainerRow, keys: readonly string[]): Promise<number> {
		const { links } = this.deps;
		const drop = new Set(keys);
		const current = await this.withoutFrame(row);
		const gone = current.context.filter((entry) => drop.has(entry.key));
		if (!gone.length) return 0;
		await this.set(row.id, { context: current.context.filter((entry) => !drop.has(entry.key)) });
		const runnerId = this.runnerOf(await this.workspaceOf(row));
		if (!runnerId || !links.isOnline(runnerId)) return gone.length;
		const root = { workspaceId: row.workspaceId, scope: "container" as const, container: row.slug };
		const kept = new Set(current.context.filter((entry) => !drop.has(entry.key)).flatMap((entry) => entry.files));
		for (const path of new Set(gone.flatMap((entry) => entry.files))) if (path.startsWith(".yard/run/") && !kept.has(path)) await links.call(runnerId, "fs.remove", { root, path }).catch(() => {});
		const read = await links.call(runnerId, "fs.read", { root, path: ".yard/context.json" }).catch(() => null);
		const manifest = (() => {
			try {
				return read && read.encoding === "utf8" && !read.truncated ? (JSON.parse(read.content) as { key?: string }[]) : null;
			} catch {
				return null;
			}
		})();
		if (Array.isArray(manifest)) await links.call(runnerId, "fs.write", { root, path: ".yard/context.json", content: `${JSON.stringify(manifest.filter((entry) => !drop.has(entry?.key ?? "")), null, 2)}\n` }).catch(() => {});
		return gone.length;
	}

	/**
	 * Brings container-canvas edits to the workspace originals (merged with what the workspace changed meanwhile;
	 * what cannot be merged comes back as conflicts), or throws them away.
	 */
	async copy(row: ContainerRow, direction: "syncBack" | "discard", blockIds: string[], actor?: UserRef): Promise<{ copied: number; merged: number; conflicts: FileConflict[] }> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		// Discarding is linking again: the workspace copy replaces the edited one.
		const result = await this.deps.links.call(runnerId, "container.copyBlocks", {
			workspaceId: ws.id,
			slug: row.slug,
			direction: direction === "syncBack" ? "syncBack" : "link",
			blockIds,
			...(direction === "syncBack" ? { actor: { kind: "project" as const, name: row.title, container: row.slug, containerId: row.id, ...(actor ? { userId: actor.id } : {}) } } : {}),
		});
		const conflicts: FileConflict[] = [];
		for (const conflict of result.conflicts ?? []) conflicts.push(await this.deps.conflicts.record(conflict, { notifyUserId: actor?.id }));
		return { copied: result.copied, merged: result.merged ?? 0, conflicts };
	}

	// ---- finishing ---------------------------------------------------------------------

	/** Pushes every worktree branch that has commits, with the caller's own GitHub token. */
	async push(row: ContainerRow, actor: UserRef): Promise<ContainerRow> {
		const { links, githubUsers } = this.deps;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const { token } = await githubUsers.actor(actor);
		const fresh = await this.refresh(row);
		const locked = await this.readOnlyRepos(ws.id);
		for (const { link, repo: r } of await this.repoRows(row.id)) {
			// A direct checkout on the workspace branch is pushed only by Push to main (`pushDirect`), never with the rest.
			if ((link.mode !== "worktree" && link.mode !== "direct") || onWorkspaceBranch(link) || !link.stats || link.stats.commits === 0 || (link.stats.pushed && link.stats.unpushed === 0)) continue;
			// Read-only in this workspace: its commits stay where they are.
			if (locked.has(r.id)) continue;
			this.notePush(row.id, r.id, actor.name);
			await links.call(runnerId, "git.push", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: r.slug }, auth: { token }, url: r.cloneUrl }, { timeoutMs: 10 * 60_000 });
			// GitHub looks at the pull request again after a push: what was known about merging it is not true any more.
			if (link.prState === "open") await this.deps.db.update(containerRepo).set({ prMergeable: "unknown" }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		}
		await this.syncPrs(fresh, actor.id, { retryMs: 1500 }).catch(() => {});
		return this.refresh(fresh);
	}

	/**
	 * Push to main: a direct checkout's workspace branch, pushed to origin by a person. Yard never pushes it by itself.
	 * With "Merging to main" in the workspace's Ask before it needs `confirm` (409 `ask_before` without); a push the
	 * remote refuses (branch protection, newer commits there) is 409 `push_refused`.
	 */
	async pushDirect(row: ContainerRow, actor: UserRef, repoSlug: string, confirm: boolean): Promise<ContainerRow> {
		const { links, githubUsers } = this.deps;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const found = (await this.repoRows(row.id)).find(({ link, repo: r }) => r.slug === repoSlug && link.dir === "");
		if (!found) throw new RequestError(404, "repo_not_found", "This project has no checkout of that repository.");
		const { link, repo: r } = found;
		if (!onWorkspaceBranch(link)) throw new RequestError(409, "not_direct", `${r.slug} is not checked out directly on the workspace branch: push it with the project's other branches.`);
		if ((await this.readOnlyRepos(ws.id)).has(r.id)) throw readOnlyError(r.fullName);
		if (!confirm && ws.askBefore.some((a) => a.kind === "merge")) throw new RequestError(409, "ask_before", `This workspace asks before merging to main. Confirm to push ${link.branch} of ${r.fullName}.`);
		const { token } = await githubUsers.actor(actor);
		this.notePush(row.id, r.id, actor.name);
		try {
			await links.call(runnerId, "git.push", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: r.slug }, auth: { token }, url: r.cloneUrl, branch: link.branch }, { timeoutMs: 10 * 60_000 });
		} catch (err) {
			if (err instanceof RequestError && err.code === "git_failed" && pushRefused(err.message)) throw new RequestError(409, "push_refused", `${r.fullName} refused the push to ${link.branch}. Move these commits to a branch and open a pull request.`, { detail: err.message.slice(0, 500) });
			throw err;
		}
		return this.refresh(row);
	}

	/**
	 * A direct checkout becomes a worktree: the runner moves its commits to the project's own branch
	 * (`containerBranch`, or the branch it was on with `direct_branch = new`) in a new worktree and puts the clone back on the workspace branch; the project then holds the clone no
	 * more. 409 `checkout_dirty` while the clone has uncommitted changes, `not_direct` for a checkout that is not
	 * direct. There is no way back to direct: a worktree's branch stays its own.
	 */
	async switchToWorktree(row: ContainerRow, repoSlug: string): Promise<ContainerRow> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const found = (await this.repoRows(row.id)).find(({ link, repo: r }) => r.slug === repoSlug && link.dir === "");
		if (!found) throw new RequestError(404, "repo_not_found", "This project has no checkout of that repository.");
		const { link, repo: r } = found;
		if (link.mode !== "direct") throw new RequestError(409, "not_direct", `${r.slug} is not the repository's own checkout in this project: a worktree cannot be switched to a direct checkout.`);
		const branch = link.directBranch === "new" ? link.branch : containerBranch(row.slug);
		try {
			await this.deps.links.call(runnerId, "container.switchToWorktree", { workspaceId: ws.id, slug: row.slug, repo: r.slug, branch, base: link.base }, { timeoutMs: 15 * 60_000 });
		} catch (err) {
			if (err instanceof RequestError && (err.code === "checkout_dirty" || err.code === "branch_exists" || err.code === "repo_held")) throw new RequestError(409, err.code, err.message);
			throw err;
		}
		await this.deps.db.update(containerRepo).set({ mode: "worktree", directBranch: null, branch }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id)));
		await this.deps.db.update(workspaceRepo).set({ directContainerId: null }).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.repoId, r.id), eq(workspaceRepo.directContainerId, row.id)));
		return this.refresh(row);
	}

	/** Opens a pull request, as the caller, for every pushed branch that has none. */
	async openPrs(row: ContainerRow, actor: UserRef, input: { title?: string; body?: string; allowOpenCriteria?: boolean }): Promise<ContainerRow> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const { token } = await this.deps.githubUsers.actor(actor);
		await this.refresh(row);
		// Opening them with criteria open is a choice someone confirms: they open as drafts.
		const open = await this.openNow(row);
		if (open.count > 0 && !input.allowOpenCriteria) throw new RequestError(409, "criteria_open", `${open.sentence}. Pull requests open as drafts until they are ticked or accepted.`);
		const opened = await this.openPulls(row, ws, runnerId, actor, token, input, false);
		if (!opened.length) throw new RequestError(409, "nothing_to_open", "There is no pushed branch without a pull request. Push the changes first.");
		const next = await this.byId(row.id);
		this.announce(next!);
		return next!;
	}

	/**
	 * One pull request per pushed branch that has none, as `actor`. Without a description from the caller, each one
	 * lists its commits; only when the workspace opts in (`prProjectContext`) does it also say where it comes from
	 * (the project in Yard), what the agent said in the chat, and the spec. When the project spans several
	 * repositories, every one of its pull requests lists the others.
	 */
	private async openPulls(row: ContainerRow, ws: WorkspaceRow, runnerId: string, actor: UserRef, token: string, input: { title?: string; body?: string }, automatic: boolean): Promise<{ fullName: string; number: number; url: string; draft: boolean }[]> {
		const { links, rooms, env } = this.deps;
		const locked = await this.readOnlyRepos(ws.id);
		const all = await this.repoRows(row.id);
		const waiting = all.filter(({ link, repo: r }) => link.mode === "worktree" && link.stats?.pushed && link.prState !== "open" && link.prState !== "merged" && !locked.has(r.id));
		if (!waiting.length) return [];
		// Where it comes from, the chat and the spec are only written when the workspace asks for them.
		const context = ws.prProjectContext;
		const spec = context ? await rooms.read(docIds.container(ws.id, row.slug), runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT))) : "";
		const report = input.body === undefined && context ? await this.agentReport(row.id) : "";
		const where = context ? `${env.PUBLIC_WEB_URL.replace(/\/$/, "")}${await this.href(row)}` : "";
		// Criteria still open (and not accepted): the pull requests are drafts, and say which ones first.
		const criteria = await this.openNow(row);
		const draft = criteria.count > 0;
		// A ranked spec lists its open shoulds and nice-to-haves as well, without making the pull request a draft.
		const listed = draft || (criteria.ranked && !criteria.accepted) ? criteria.open : [];
		const opened: { fullName: string; number: number; url: string; draft: boolean }[] = [];
		// References written as `[[code:…]]` mean nothing on GitHub: they become links to the files at the base branch.
		const linked = (await this.repoRows(row.id)).map(({ link, repo: r }) => ({ slug: r.slug, fullName: r.fullName, branch: link.base.replace(/^origin\//, "") || r.defaultBranch }));
		for (const { link, repo: r } of waiting) {
			const base = link.base.replace(/^origin\//, "") || r.defaultBranch;
			let body = input.body;
			if (body === undefined) {
				const log = await links.call(runnerId, "git.log", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: r.slug }, limit: 50, range: `${link.base}..HEAD` });
				const stats = link.stats!;
				body = [
					context ? `From the project [${row.title}](${where}) in the Yard workspace “${ws.name}”.${automatic ? ` Pushed and opened automatically when the agent finished, as ${actor.name}.` : ""}` : "",
					report ? `## Summary\n\n${report}` : "",
					log.commits.length ? `## Commits\n\n${stats.commits} ${stats.commits === 1 ? "commit" : "commits"} on \`${link.branch}\` against \`${base}\`, +${stats.additions} −${stats.deletions}.\n\n${log.commits.map((c) => `- ${c.message.split("\n")[0]}`).join("\n")}` : "",
					spec.trim()
						? `<details>\n<summary>Spec</summary>\n\n${spec.trim().slice(0, 12_000)}\n\n</details>`
						: context && row.instructions.trim()
							? `<details>\n<summary>Request</summary>\n\n${row.instructions.trim().slice(0, 4_000)}\n\n</details>`
							: "",
				]
					.filter(Boolean)
					.join("\n\n");
			}
			// The agent's failed test runs here, and what they did on the base branch: from Yard, not from what the agent copied.
			const text = withBaseResults(referencesToGithub(body, linked), await this.deps.testRuns.forPull(row.id, r.slug));
			const pr = await openPull(env, token, { fullName: pullsRepo(r), branch: pullHead(r, link.branch), base, title: partTitle(input.title ?? row.title, link, all), body: listed.length || row.criteriaSkipped.length ? withOpenCriteria(text, listed, row.criteriaSkipped, criteria.ranked) : text, draft });
			await this.setPr(row, r, link, pr, { name: actor.name, onGitHub: false });
			opened.push({ fullName: pullsRepo(r), number: pr.number, url: pr.url, draft: pr.draft });
		}
		await this.linkPulls(row, token).catch((err) => console.error(JSON.stringify({ tag: "pr_link_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
		return opened;
	}

	/** What the agent said when it last finished work in this project: its own summary of the change, for the pull request. */
	private async agentReport(containerId: string): Promise<string> {
		const rows = await this.deps.db
			.select({ text: chatMessage.text, meta: chatMessage.meta })
			.from(chatMessage)
			.innerJoin(chat, eq(chat.id, chatMessage.chatId))
			.where(and(eq(chat.containerId, containerId), eq(chatMessage.role, "agent")))
			.orderBy(desc(chatMessage.createdAt), desc(chatMessage.seq))
			.limit(20);
		const last = rows.find((m) => m.meta.mode === "implement" && !m.meta.error && !m.meta.cancelled && !m.meta.questions?.length && m.text.trim());
		if (!last) return "";
		// The buttons a reply ends with are for the chat, not for a reviewer.
		const text = last.text.replace(/```json chat-(?:questions|actions)[\s\S]*?```/g, "").trim();
		return text.length > 6_000 ? `${text.slice(0, 6_000)}…` : text;
	}

	/**
	 * A project that changes several repositories has one pull request in each: every open one lists the others in
	 * its description, so a reviewer finds the rest of the change. Run again whenever one is opened.
	 */
	private async linkPulls(row: ContainerRow, token: string): Promise<void> {
		const { env } = this.deps;
		const all = (await this.repoRows(row.id)).filter(({ link }) => link.mode === "worktree" && link.prNumber && link.prUrl && link.prState !== "closed");
		if (all.length < 2) return;
		for (const { link, repo: r } of all) {
			if (link.prState !== "open") continue;
			const related = all.filter((o) => o.repo.id !== r.id).map((o) => ({ fullName: pullsRepo(o.repo), number: o.link.prNumber!, url: o.link.prUrl! }));
			const body = await pullBody(env, token, pullsRepo(r), link.prNumber!);
			const next = withRelatedPulls(body, related);
			if (next !== body) await setPullBody(env, token, pullsRepo(r), link.prNumber!, next);
		}
	}

	/**
	 * Merges every open pull request of the project, or none. `known` is whether each can be merged (by repository
	 * id), when the caller has just asked GitHub (the merge queue): those are not asked again.
	 */
	async mergePrs(row: ContainerRow, actor: UserRef, method: "merge" | "squash" | "rebase", known?: Map<string, Mergeable>): Promise<ContainerRow> {
		const { db, env, githubUsers } = this.deps;
		const { token } = await githubUsers.actor(actor);
		// Work the agent left running in the box still changes files, though no turn is live.
		if (this.deps.chats.busy(row.id) || (await this.deps.chats.containerWaitsOn(row.id)).length > 0) throw new RequestError(409, "agent_running", "The agent is still working in this project. Merge when it has finished, or stop it first.");
		// All or nothing: every open pull request is asked first, so a project is never left half merged.
		const open = (await this.repoRows(row.id)).filter(({ link }) => link.prState === "open" && link.prNumber);
		const states: { slug: string; number: number; base: string; mergeable: Mergeable }[] = [];
		for (const { link, repo: r } of open) {
			const asked = known?.has(r.slug) ? { mergeable: known.get(r.slug)!, baseSha: undefined } : await pullMergeability(env, token, pullsRepo(r), link.prNumber!);
			const mergeable = asked.mergeable;
			if (mergeable !== link.prMergeable) await this.setPr(row, r, link, { number: link.prNumber!, url: link.prUrl ?? "", state: "open", mergeable, baseSha: asked.baseSha }, { name: actor.name, onGitHub: false });
			states.push({ slug: r.slug, number: link.prNumber!, base: link.base.replace(/^origin\//, ""), mergeable });
		}
		const conflicting = states.filter((s) => s.mergeable === "conflicting");
		const undecided = states.filter((s) => s.mergeable === "unknown");
		if (conflicting.length || undecided.length) {
			this.announce(row);
			const name = (s: (typeof states)[number]) => `${s.slug} #${s.number}`;
			if (conflicting.length) throw new RequestError(409, "pr_conflicts", `${conflicting.map(name).join(", ")} ${conflicting.length === 1 ? "conflicts" : "conflict"} with ${[...new Set(conflicting.map((s) => s.base))].join(", ")}. Nothing was merged. Resolve the conflicts and push, then merge.`);
			throw new RequestError(409, "pr_checking", `GitHub is still checking whether ${undecided.map(name).join(", ")} can be merged. Nothing was merged; try again in a moment.`);
		}
		let merged = 0;
		for (const { link, repo: r } of open) {
			await mergePull(env, token, pullsRepo(r), link.prNumber!, method);
			await this.setPr(row, r, link, { number: link.prNumber!, url: link.prUrl ?? "", state: "merged" }, { name: actor.name, onGitHub: false });
			merged++;
			// What follows it moves onto its base before it is merged itself.
			await this.syncFollowUps((await this.byId(row.id)) ?? row, actor);
		}
		if (!merged) throw new RequestError(409, "nothing_to_merge", "There is no open pull request to merge.");
		await this.cleanupWorktrees(row, "merged");
		const next = await this.byId(row.id);
		this.announce(next!);
		return next!;
	}

	/** The order a project's worktrees deploy in: `slugs` first first, numbered from 1. Those not named keep theirs, after them. */
	async setRepoOrder(row: ContainerRow, slugs: string[]): Promise<ContainerRow> {
		const rows = await this.repoRows(row.id);
		for (const slug of slugs) if (!rows.some((r) => r.repo.slug === slug)) throw new RequestError(404, "repo_not_found", `This project has no worktree ${slug}.`);
		const order = [...slugs, ...rows.map((r) => r.repo.slug).filter((slug) => !slugs.includes(slug))];
		for (const [i, slug] of order.entries()) await this.deps.db.update(containerRepo).set({ deployOrder: i + 1 }).where(eq(containerRepo.id, rows.find((r) => r.repo.slug === slug)!.link.id));
		this.announce(row);
		return (await this.byId(row.id)) ?? row;
	}

	/**
	 * A follow-up worktree: a new branch on top of a worktree's, checked out beside it, whose pull request goes into that
	 * branch. The branch is pushed first, so the new one has it to start from.
	 */
	async addFollowUp(row: ContainerRow, actor: UserRef, linkId: string): Promise<ContainerRow> {
		const { db, links, githubUsers, env } = this.deps;
		if (row.closedAt || row.deletedAt || row.status === "creating") throw new RequestError(409, "invalid_transition", "A follow-up can be added while the project is open and set up.");
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		let rows = await this.repoRows(row.id);
		const parent = rows.find((r) => r.link.id === linkId);
		if (!parent) throw new RequestError(404, "repo_not_found", "This project has no such worktree.");
		if (parent.link.mode !== "worktree" || parent.link.stats?.removed) throw new RequestError(409, "not_a_worktree", "A follow-up builds on a worktree that is checked out.");
		if (parent.link.prState === "merged") throw new RequestError(409, "already_merged", "That branch is merged: start the next work from its base.");
		if (rows.some((r) => r.link.followsId === linkId)) throw new RequestError(409, "has_follow_up", "This worktree already has a follow-up. Add one to the last of them.");
		const fresh = await this.refresh(row);
		rows = await this.repoRows(row.id);
		const current = rows.find((r) => r.link.id === linkId)!;
		if (!current.link.stats?.commits) throw new RequestError(409, "nothing_to_follow", "This branch has no commits yet, so there is nothing to follow up on.");
		if (current.link.stats.dirty > 0) throw new RequestError(409, "uncommitted_changes", "Commit or discard the changes on this branch first.");
		if (!current.link.stats.pushed || current.link.stats.unpushed > 0) await this.push(fresh, actor);
		const head = (await this.repoRows(row.id)).find((r) => r.link.id === linkId)!.link.stats?.head ?? (await links.call(runnerId, "git.log", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: current.repo.slug }, limit: 1 })).commits[0]?.sha ?? null;
		const partOfParent = current.link.part ?? 1;
		const part = partOfParent + 1;
		const main = mainWorktreeSlug(current.repo.slug);
		const dir = followUpDir(main, part);
		const branch = uniqueBranch(`${current.link.branch.replace(/-part-\d+$/, "")}-part-${part}`, (b) => rows.some((r) => r.link.branch === b)) ?? `${current.link.branch}-${part}`;
		const other = await this.branchHolder(ws.id, current.link.repoId, branch, row.id);
		if (other) throw new RequestError(409, "branch_in_use", `“${other.title}” already works on ${branch}.`);
		const base = `origin/${current.link.branch}`;
		await db.update(containerRepo).set({ part: partOfParent }).where(eq(containerRepo.id, linkId));
		const [made] = await db.insert(containerRepo).values({ containerId: row.id, repoId: current.link.repoId, mode: "worktree", branch, base, dir, followsId: linkId, followsSha: head, part, deployOrder: current.link.deployOrder }).returning();
		try {
			await this.deps.repos.sync(ws, current.repo, actor.id);
			await links.call(runnerId, "container.attachRepos", { workspaceId: ws.id, slug: row.slug, repos: [{ slug: dir, mode: "worktree", branch, base }] }, { timeoutMs: 15 * 60_000 });
		} catch (err) {
			await db.delete(containerRepo).where(eq(containerRepo.id, made!.id));
			throw err;
		}
		// The chain's titles say how long it is now.
		const token = await githubUsers.token(actor.id).catch(() => null);
		if (token) {
			const chain = await this.repoRows(row.id);
			for (const r of chain) if (r.link.repoId === current.link.repoId && r.link.prState === "open" && r.link.prNumber) await updatePull(env, token, pullsRepo(r.repo), r.link.prNumber, { title: partTitle(row.title, r.link, chain) }).catch((err) => console.warn(JSON.stringify({ tag: "pr_title_failed", error: String(err) })));
		}
		this.deps.broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: dir });
		return this.refresh((await this.byId(row.id)) ?? row);
	}

	/** Whether a follow-up moves by itself when the branch it follows changes. */
	async setFollowUpRebase(row: ContainerRow, linkId: string, autoRebase: boolean): Promise<ContainerRow> {
		const [done] = await this.deps.db.update(containerRepo).set({ autoRebase }).where(and(eq(containerRepo.id, linkId), eq(containerRepo.containerId, row.id), isNotNull(containerRepo.followsId))).returning({ id: containerRepo.id });
		if (!done) throw new RequestError(404, "repo_not_found", "This project has no such follow-up.");
		this.announce(row);
		return (await this.byId(row.id)) ?? row;
	}

	/**
	 * Keeps follow-up branches on what they follow: when it changes they are rebased and pushed with a lease, and when it
	 * merges they move onto its base, with their pull request. Only follow-up branches are ever rewritten. Never while the
	 * agent works in the project. A conflict goes to the agent, as a merge's does.
	 */
	async syncFollowUps(row: ContainerRow, by?: UserRef): Promise<void> {
		const { db, links, env, githubUsers, chats } = this.deps;
		const rows = await this.repoRows(row.id);
		const followers = rows.filter((r) => r.link.followsId && r.link.autoRebase && r.link.mode === "worktree" && !r.link.stats?.removed);
		if (!followers.length || row.closedAt) return;
		if (chats.busy(row.id)) return;
		const ws = await this.workspaceOf(row);
		if (!ws.runnerId || !links.isOnline(ws.runnerId) || compareVersions(links.version(ws.runnerId) ?? "0.0.0", MIN_FOLLOW_UP_VERSION) < 0) return;
		const actor = by ?? (await this.projectPerson(row));
		if (!actor) return;
		const git = await githubUsers.actor(actor).catch(() => null);
		if (!git) return;
		const author = await githubUsers.author(actor);
		for (const follower of followers) {
			// What it follows: a worktree of this project, or (a sub-project's) one of its parent project's.
			const parent = rows.find((r) => r.link.id === follower.link.followsId) ?? (await this.linkById(follower.link.followsId!));
			if (!parent) continue;
			const merged = parent.link.prState === "merged";
			const parentHead = parent.link.stats?.head ?? null;
			if (!merged && (!parentHead || parentHead === follower.link.followsSha)) continue;
			if (!follower.link.followsSha) continue;
			const root = { workspaceId: ws.id, scope: "worktree" as const, container: row.slug, repo: follower.repo.slug };
			const onto = merged ? parent.link.base : parentHead!;
			const result = await links.call(ws.runnerId, "git.rebaseFollowUp", { root, onto, upstream: follower.link.followsSha, branch: follower.link.branch, author, auth: { token: git.token }, url: follower.repo.cloneUrl }, { timeoutMs: 15 * 60_000 });
			if (result.result === "busy") continue;
			if (result.result === "conflict") {
				// Told once: the agent merges it by hand, and that is what the branch is on from then on.
				await db.update(containerRepo).set({ followsSha: merged ? null : parentHead, ...(merged ? { followsId: parent.link.followsId, base: parent.link.base } : {}) }).where(eq(containerRepo.id, follower.link.id));
				const chatRow = await chats.primary(row.workspaceId, row.id, row.createdBy);
				await chats.send(chatRow, actor, { text: buildConflictPrompt({ dir: follower.repo.slug, branch: follower.link.branch, base: onto === parentHead ? parent.link.branch : parent.link.base, files: result.files, inProgress: false }) }, "implement");
				continue;
			}
			if (merged) {
				await db.update(containerRepo).set({ base: parent.link.base, followsId: parent.link.followsId, followsSha: parent.link.followsSha }).where(eq(containerRepo.id, follower.link.id));
				if (follower.link.prState === "open" && follower.link.prNumber) await updatePull(env, git.token, pullsRepo(follower.repo), follower.link.prNumber, { base: parent.link.base.replace(/^origin\//, "") }).catch((err) => console.warn(JSON.stringify({ tag: "pr_base_failed", error: String(err) })));
			} else await db.update(containerRepo).set({ followsSha: parentHead }).where(eq(containerRepo.id, follower.link.id));
			this.deps.broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: follower.repo.slug });
		}
	}

	/** A worktree of any project, by its id (`container_repo.id`), as `repoRows` gives it. */
	private async linkById(linkId: string) {
		const [found] = await this.deps.db.select({ link: containerRepo, repo }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(eq(containerRepo.id, linkId));
		return found ? { link: found.link, repo: found.link.dir ? { ...found.repo, slug: found.link.dir } : found.repo } : undefined;
	}

	/**
	 * The open sub-projects whose worktrees follow one of this project's (`followsId`, set when they were made from its
	 * branch): each is synced as `syncFollowUps` does its own follow-ups, so it is rebased when this branch moves and
	 * moves onto the base when it merges. Each one waits while its own agent works.
	 */
	async syncChildren(row: ContainerRow): Promise<void> {
		const { db } = this.deps;
		const own = (await db.select({ id: containerRepo.id }).from(containerRepo).where(eq(containerRepo.containerId, row.id))).map((r) => r.id);
		if (!own.length) return;
		const following = await db.selectDistinct({ id: containerRepo.containerId }).from(containerRepo).where(and(inArray(containerRepo.followsId, own), ne(containerRepo.containerId, row.id)));
		for (const { id } of following) {
			const child = await this.byId(id);
			if (child && !child.closedAt) await this.syncFollowUps(child).catch((err) => console.warn(JSON.stringify({ tag: "child_sync_failed", containerId: id, error: String(err instanceof Error ? err.message : err) })));
		}
	}

	/** Who Yard acts as when no one pressed anything: who started the work, else who made the project. */
	private async projectPerson(row: ContainerRow): Promise<UserRef | null> {
		const id = row.startedBy ?? row.createdBy;
		if (!id) return null;
		const [person] = await this.deps.db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, id));
		return person ?? null;
	}

	/**
	 * Records a pull request opened or merged outside the Done bar (from a worktree's own Git card, or GitHub's
	 * webhook). `by` is who did it, when that is known.
	 */
	async recordPr(workspaceId: string, slug: string, repoId: string, pr: PrUpdate, by: { name: string | null; onGitHub: boolean } = { name: null, onGitHub: true }, branch?: string): Promise<void> {
		const row = await this.bySlug(workspaceId, slug);
		if (!row) return;
		const ofRepo = (await this.repoRows(row.id)).filter((r) => r.repo.id === repoId);
		// A repository can be here twice, with a follow-up: its pull request or its branch tells which.
		const found = ofRepo.find((r) => r.link.prNumber === pr.number) ?? (branch ? ofRepo.find((r) => r.link.branch === branch) : undefined) ?? ofRepo.find((r) => !r.link.dir);
		if (!found) return;
		await this.setPr(row, found.repo, found.link, pr, by);
		if (pr.state === "merged") {
			await this.syncFollowUps(row).catch((err) => console.warn(JSON.stringify({ tag: "follow_up_sync_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
			await this.syncChildren(row);
		}
		if (pr.state === "merged") await this.cleanupWorktrees(row, "merged");
		this.announce(row);
	}

	/**
	 * Stores what is known about a branch's pull request, and says in the project's chats what changed: opened,
	 * merged, closed, reopened, or now in conflict. Only a change of the stored row is said, so the same merge noticed
	 * from a button, the webhook and the sweep is one line. A conflict is said once per base commit (`conflictBaseSha`):
	 * a push or a sync that finds it again on the same base says nothing.
	 */
	private async setPr(row: ContainerRow, r: { id: string; slug: string; fullName: string }, link: { branch: string; base: string; dir: string }, pr: PrUpdate, by: { name: string | null; onGitHub: boolean }): Promise<void> {
		const where = and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir));
		const found = await this.deps.db.transaction(async (tx) => {
			const [old] = await tx.select({ prNumber: containerRepo.prNumber, prState: containerRepo.prState, prMergeable: containerRepo.prMergeable, conflictBaseSha: containerRepo.conflictBaseSha }).from(containerRepo).where(where).for("update");
			if (!old) return null;
			// A merged pull request stays merged. "Open" for the same one is an answer GitHub gave before the merge, written
			// after it (a read of the project that looked the pull request up while the merge queue was merging it).
			if (old.prState === "merged" && old.prNumber === pr.number && pr.state !== "merged") return null;
			const reported = old.prNumber === pr.number ? old.conflictBaseSha : null;
			const conflict = conflictNotice(reported, pr);
			await tx
				.update(containerRepo)
				.set({ prNumber: pr.number, prUrl: pr.url, prState: pr.state, ...(pr.mergeable !== undefined ? { prMergeable: pr.mergeable } : {}), ...(pr.draft !== undefined ? { prDraft: pr.draft } : {}), conflictBaseSha: conflict.stored })
				.where(where);
			return { old, conflict };
		});
		if (!found) return;
		const before = found.old;
		if (before.prState !== pr.state || before.prNumber !== pr.number) for (const hook of this.prChanged) hook(row);
		const base = link.base.replace(/^origin\//, "");
		const event = (kind: ChatGitEvent["kind"]): ChatGitEvent => ({ kind, repo: r.slug, branch: link.branch, base, number: pr.number, url: pr.url || undefined, by: by.name, onGitHub: by.onGitHub });
		const samePr = before.prNumber === pr.number;
		if (!samePr || !before.prState) {
			if (pr.state === "open") await this.gitEvent(row, event("pr_opened"));
			else if (pr.state === "merged") await this.gitEvent(row, event("pr_merged"));
		} else if (before.prState !== pr.state) {
			const kind = pr.state === "merged" ? "pr_merged" : pr.state === "closed" ? "pr_closed" : "pr_reopened";
			await this.gitEvent(row, event(kind));
		}
		// Conflicts are noticed, not done by anyone.
		if (found.conflict.notice) await this.gitEvent(row, { ...event("pr_conflicting"), by: null, onGitHub: false });
		if (pr.state === "merged" && (!samePr || before.prState !== "merged")) {
			// The base branch moved: the workspace's copy follows now rather than on GitHub's push webhook, which may not
			// be set up, and the workspace's apps restart from it (`Repos.headChanged`). Not awaited: a fetch takes a while.
			void this.deps.repos.syncPushed(r.fullName, base).catch(() => {});
			await this.afterMerge(row, by.name);
		}
	}

	/**
	 * A pull request of the project was merged: once every branch with work on it is merged, the feedback the project
	 * was made from is done and archived.
	 */
	private async afterMerge(row: ContainerRow, byName: string | null): Promise<void> {
		const shipped = (await this.repoRows(row.id)).filter(({ link }) => link.mode === "worktree" && (link.prNumber || (link.stats?.commits ?? 0) > 0));
		if (shipped.length && shipped.every(({ link }) => link.prState === "merged")) await markMergedFrom(this.deps, row, byName ? { id: null, name: byName } : null);
	}

	/**
	 * Whether the project's chats already say that this pull request has conflicts: the latest line about the
	 * repository's branch (a push, or a line about this pull request) is that conflict line. A push in between means it is new.
	 */
	async conflictSaid(row: ContainerRow, repoSlug: string, number: number): Promise<boolean> {
		const lines = await this.deps.db
			.select({ meta: chatMessage.meta })
			.from(chatMessage)
			.innerJoin(chat, eq(chat.id, chatMessage.chatId))
			.where(and(eq(chat.containerId, row.id), eq(chatMessage.role, "system"), sql`${chatMessage.meta}->'git'->>'repo' = ${repoSlug}`))
			.orderBy(desc(chatMessage.createdAt), desc(chatMessage.seq))
			.limit(20);
		const last = lines.map((l) => l.meta.git!).find((g) => g.kind === "pushed" || g.number === number);
		return last?.kind === "pr_conflicting" && last.number === number;
	}

	/** A line in the project's chats. Never fails what it reports on. */
	private async gitEvent(row: ContainerRow, event: ChatGitEvent): Promise<void> {
		// A push or a pull request opened while criteria are open says which ones.
		if ((event.kind === "pushed" || event.kind === "pr_opened") && !event.openCriteria) {
			const open = await this.openNow(row).catch(() => null);
			if (open?.sentence) event = { ...event, openCriteria: open.sentence };
		}
		await this.deps.chats.postGitEvent(row.workspaceId, row.id, event).catch((err) => console.warn(JSON.stringify({ tag: "git_event_failed", containerId: row.id, kind: event.kind, error: String(err) })));
	}

	/** Someone is pushing this branch from Yard: the push line names them. */
	private notePush(containerId: string, repoId: string, name: string): void {
		this.pushers.set(`${containerId}:${repoId}`, { name, at: Date.now() });
	}

	/** A worktree's own Git card pushed: measured now, so the push is said in the chats with who did it. */
	async afterWorktreePush(workspaceId: string, slug: string, repoId: string, actorName: string): Promise<void> {
		const row = await this.bySlug(workspaceId, slug);
		if (!row) return;
		this.notePush(row.id, repoId, actorName);
		await this.refresh(row).catch(() => {});
	}

	/** Looks pull requests up again on GitHub (someone may have merged or closed one there). */
	async syncPrs(row: ContainerRow, actorId: string, options: { retryMs?: number } = {}): Promise<void> {
		const { db, env, githubUsers } = this.deps;
		const token = await githubUsers.token(actorId).catch(() => null);
		if (!token) return;
		let mergedNow = false;
		for (const { link, repo: r } of await this.repoRows(row.id)) {
			if (link.mode !== "worktree" || !link.prNumber) continue;
			const pr = await findPull(env, token, pullsRepo(r), pullHead(r, link.branch)).catch(() => null);
			if (!pr) continue;
			// Whether an open one can be merged changes with every push to either branch: asked each time. Reads are not held up
			// by GitHub still computing it (`unknown` is shown as "Checking…" and asked again), a push waits once.
			const asked = pr.state === "open" ? await pullMergeability(env, token, pullsRepo(r), pr.number, options.retryMs ?? 0).catch(() => ({ mergeable: link.prMergeable ?? ("unknown" as const), baseSha: undefined })) : null;
			const mergeable = asked?.mergeable ?? null;
			if (pr.state === link.prState && pr.number === link.prNumber && mergeable === link.prMergeable && pr.draft === link.prDraft) continue;
			await this.setPr(row, r, link, { ...pr, mergeable, baseSha: asked?.baseSha }, { name: null, onGitHub: true });
			mergedNow ||= pr.state === "merged";
		}
		// Merged on GitHub itself: the same clean-up as merging from here.
		if (mergedNow) await this.cleanupWorktrees(row, "merged");
	}

	/** Puts the conversation on the workspace canvas as a chat-log block, beside the container's frame. Once: asking again returns the block that is there. */
	async exportChatLog(row: ContainerRow, actor: UserRef): Promise<ContainerRow> {
		const { rooms } = this.deps;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const author = await this.deps.githubUsers.author(actor);
		const blockId = await rooms.edit(
			docIds.workspace(ws.id),
			runnerId,
			(doc) => {
				const blocks = readBlocks(doc);
				const existing = blocks.find((b) => b.type === "chatlog" && b.containerId === row.id);
				if (existing) return existing.id;
				const frame = row.blockId ? blocks.find((b) => b.id === row.blockId) : undefined;
				const beside = frame ? { x: frame.x + frame.w + 24, y: frame.y } : null;
				const free = beside && !blocks.some((b) => !b.parent && b.x < beside.x + 300 && b.x + b.w > beside.x && b.y < beside.y + 120 && b.y + (b.h ?? 120) > beside.y);
				const spot = beside && free ? beside : emptySpot(blocks, 300, 120);
				return addBlock(doc, { type: "chatlog", x: spot.x, y: spot.y, containerId: row.id, title: row.title }).id;
			},
			author,
		);
		return this.set(row.id, { chatLogBlockId: blockId });
	}

	/**
	 * Puts a report block in the document the project came from (`sourceSheetId`: a canvas, or the workspace's own) and
	 * on the project's own canvas. The block holds only the project: it reads the report from the API, so a later report
	 * shows in the same block. Once per document: one that already has one for this project keeps it. There it goes
	 * beside the project's block (its spec block, its chat log) or a block it was made from, or, in a document with
	 * docs, in the first doc that places the spec block or a block it links; a document with neither gets none (a block
	 * dropped in an empty spot would only pile up).
	 */
	async placeReport(row: ContainerRow): Promise<string[]> {
		const { rooms } = this.deps;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const W = DEFAULT_WIDTH.report;
		const H = DEFAULT_HEIGHT.report ?? 560;
		/** `beside`: the block it goes next to; `source`: in the document it came from, where a report with no place there is left out. */
		const place = (doc: Y.Doc, beside: Block | undefined, source: boolean): string | null => {
			const blocks = readBlocks(doc);
			if (blocks.some((b) => b.type === "report" && b.containerId === row.id)) return null;
			const near = [row.specBlockId, ...row.links].filter((b): b is string => !!b);
			const target = keepsDocs(doc) ? readDocs(doc).find((meta) => pageBlockIds(pageFragment(doc, meta.id)).some((b) => near.includes(b))) : undefined;
			if (source && !beside && !target) return null;
			const spot = beside ? { x: beside.x + beside.w + 24, y: beside.y } : null;
			const free = spot && !blocks.some((b) => !b.parent && b.x < spot.x + W && b.x + b.w > spot.x && b.y < spot.y + H && b.y + (b.h ?? 120) > spot.y);
			const at = spot && free ? spot : emptySpot(blocks, W, H);
			const id = addBlock(doc, { type: "report", x: at.x, y: at.y, w: W, h: H, containerId: row.id, slug: row.slug, title: row.title, by: "Agent" }).id;
			if (target) placeInDoc(doc, target.id, [id], "end");
			return id;
		};
		const added: string[] = [];
		const from = await rooms.edit(docIds.sheet(ws.id, row.sourceSheetId), runnerId, (doc) => {
			const blocks = readBlocks(doc);
			// Beside the project's own block, else a block it was made from.
			const beside = blocks.find((b) => (row.blockId && b.id === row.blockId) || (row.specBlockId && b.id === row.specBlockId) || (b.type === "chatlog" && b.containerId === row.id)) ?? blocks.find((b) => !b.parent && row.links.includes(b.id));
			return place(doc, beside, true);
		});
		if (from) added.push(from);
		const own = await rooms.edit(docIds.container(ws.id, row.slug), runnerId, (doc) => place(doc, undefined, false));
		if (own) added.push(own);
		return added;
	}

	/** Work that exists only in this container's worktrees. */
	private async unsavedWork(row: ContainerRow): Promise<string[]> {
		await this.refresh(row).catch(() => {});
		return (await this.repoRows(row.id)).filter(({ link }) => link.mode === "worktree" && link.stats && !link.stats.removed && (link.stats.dirty > 0 || link.stats.unpushed > 0) && link.prState !== "merged").map((l) => l.repo.slug);
	}

	/**
	 * Closes a container: it leaves the sidebar and the canvas, its box and
	 * worktrees go, and its directory — spec, canvas, everything made in it —
	 * moves to the workspace's archive. Nothing is deleted, and `reopen` brings
	 * it back. Refuses to drop worktree changes that are not on GitHub, unless forced.
	 */
	/**
	 * Closes the project. Its open sub-projects are closed too with `children: "close"` (each with the same choices, so
	 * one with unpushed work stops it all unless `force`); with `"keep"` (the default) they move up a level.
	 */
	async close(row: ContainerRow, options: { force: boolean; outputs?: "merge" | "delete"; actorId?: string | null; children?: "close" | "keep" }): Promise<ContainerRow> {
		if (row.closedAt) return row;
		if (options.children === "close") for (const child of await openChildren(this.deps.db, row.id)) await this.close(child, options);
		const closed = await this.closeOne(row, options);
		await this.liftAndAnnounce(closed, { open: true });
		return closed;
	}

	/** Children of a project leaving the tree move up a level, and everyone hears it. */
	private async liftAndAnnounce(row: ContainerRow, only?: { open?: boolean }): Promise<void> {
		const moved = await liftChildren(this.deps.db, row, only);
		for (const id of moved) {
			const child = await this.byId(id);
			if (child) this.announce(child);
		}
	}

	/**
	 * Moves a project under another one of its workspace (a sub-project), or back to the top level (`null`). The rules
	 * (same workspace, open parent, no cycle, at most `MAX_PROJECT_DEPTH` levels) are `checkParent`'s.
	 */
	async setParent(row: ContainerRow, parentId: string | null): Promise<ContainerRow> {
		if (parentId === (row.parentId ?? null)) return row;
		if (parentId) await checkParent(this.deps.db, row.workspaceId, parentId, row);
		const moved = await this.set(row.id, { parentId });
		this.announce(moved);
		return moved;
	}

	/**
	 * The worktrees a sub-project of `parent` starts with: each of the parent's repositories, in its mode. With
	 * `base: "parent"`, a repository whose branch the parent works on and has not merged starts from that branch (pushed
	 * first when it has commits GitHub does not have), and the child's worktree follows the parent's (`followsId`), so it
	 * is rebased as the parent moves and moves onto the base when the parent merges. Uncommitted changes in the parent
	 * are refused (409): they would not be in the child. A branch with no commits yet, a merged one, or `base: "main"`
	 * starts from the workspace's branch as a top-level project does.
	 */
	async childRepos(parent: ContainerRow, actor: UserRef, base: "parent" | "main" = "parent"): Promise<{ repos: { repoId: string; mode: "worktree" | "readonly"; base?: string }[]; follows: Map<string, { linkId: string; sha: string | null }> }> {
		const follows = new Map<string, { linkId: string; sha: string | null }>();
		let rows = (await this.repoRows(parent.id)).filter(({ link }) => !link.stats?.removed && !link.dir);
		const stacked = (r: (typeof rows)[number]) => base === "parent" && r.link.mode === "worktree" && r.link.prState !== "merged";
		if (rows.some(stacked) && !parent.convertedAt && parent.status !== "creating") {
			const fresh = await this.refresh(parent).catch(() => parent);
			rows = (await this.repoRows(fresh.id)).filter(({ link }) => !link.stats?.removed && !link.dir);
			const dirty = rows.filter((r) => stacked(r) && (r.link.stats?.dirty ?? 0) > 0);
			if (dirty.length) throw new RequestError(409, "uncommitted_changes", `“${parent.title}” has uncommitted changes in ${dirty.map((r) => r.repo.slug).join(", ")}. Commit or discard them first: a sub-project starts from what is on its branch.`);
			const ahead = rows.filter((r) => stacked(r) && (r.link.stats?.commits ?? 0) > 0);
			if (ahead.some((r) => !r.link.stats?.pushed || (r.link.stats?.unpushed ?? 0) > 0)) {
				await this.push(fresh, actor);
				rows = (await this.repoRows(fresh.id)).filter(({ link }) => !link.stats?.removed && !link.dir);
			}
		}
		const repos = rows.map((r) => {
			const onParent = stacked(r) && (r.link.stats?.commits ?? 0) > 0;
			if (onParent) follows.set(r.link.repoId, { linkId: r.link.id, sha: r.link.stats?.head ?? null });
			// A sub-project never shares its parent's direct checkout: it gets a worktree of its own.
			return { repoId: r.link.repoId, mode: r.link.mode === "direct" ? ("worktree" as const) : r.link.mode, ...(onParent ? { base: r.link.branch } : {}) };
		});
		// One worktree per repository: a follow-up worktree of the parent's is not given twice.
		return { repos: repos.filter((r, at) => repos.findIndex((o) => o.repoId === r.repoId) === at), follows };
	}

	/**
	 * Sub-projects of `parent`, made in one go: each unstarted (no agent turn runs for any of them until someone opens
	 * it), with its instructions as its spec draft, the parent's repositories (`childRepos`), linked blocks and agent
	 * choice. These are projects of their own, not crew children of the parent's turn.
	 */
	async createChildren(parent: ContainerRow, actor: UserRef, items: { title: string; instructions: string }[], options: { base?: "parent" | "main"; fromBox?: boolean; repos?: string[]; attachments?: string[]; blockIds?: string[] } = {}): Promise<ContainerRow[]> {
		const { db } = this.deps;
		if (parent.closedAt) throw new RequestError(409, "parent_closed", `“${parent.title}” is closed. Reopen it first.`);
		await checkParent(db, parent.workspaceId, parent.id);
		const ws = await this.workspaceOf(parent);
		const { repos, follows } = await this.childRepos(parent, actor, options.base ?? "parent");
		const chosen = options.repos ? repos.filter((r) => options.repos!.includes(r.repoId)) : repos;
		const choice = { ...(parent.provider ? { provider: parent.provider } : {}), ...(parent.model ? { model: parent.model } : {}), ...(parent.effort ? { effort: parent.effort } : {}) };
		const made: ContainerRow[] = [];
		for (const item of items) {
			const body = CreateContainerBody.parse({ title: item.title, instructions: item.instructions, start: false, flow: "spec", parentId: parent.id, repos: chosen, blockIds: options.blockIds ?? parent.links, attachments: options.attachments ?? [], ...choice });
			const row = await this.create(ws, actor, body, { instructionsAsSpec: true, basesMade: true, fromBox: options.fromBox });
			for (const [repoId, from] of follows) await db.update(containerRepo).set({ followsId: from.linkId, followsSha: from.sha }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, repoId)));
			made.push(row);
		}
		this.announce(parent);
		return made;
	}

	private async closeOne(row: ContainerRow, options: { force: boolean; outputs?: "merge" | "delete"; actorId?: string | null }): Promise<ContainerRow> {
		const { links, rooms, chats } = this.deps;
		if (row.closedAt) return row;
		// Monitors it made and never merged: the person says what happens to them, before anything is stopped (409 `unmerged_outputs`).
		await this.deps.monitors.drafts.requireChoice(row, options.actorId ?? null, options.outputs);
		const ws = await this.workspaceOf(row);
		// From an old chat: no directory, so nothing on the runner to put away.
		if (row.convertedAt) {
			for (const chatRow of await chats.ofContainer(row.id)) await chats.close(chatRow.id);
			return this.set(row.id, { closedAt: new Date(), agentState: "idle" });
		}
		const runnerId = this.runnerOf(ws);
		const chatRows = await chats.ofContainer(row.id);
		// Closing stops whatever the agents were doing; what they had written so far stays in the project's files.
		for (const chatRow of chatRows) await chats.close(chatRow.id);
		if (row.status !== "creating" && !options.force) {
			const losing = await this.unsavedWork(row);
			if (losing.length) throw new RequestError(409, "unpushed_changes", `${losing.join(", ")} ${losing.length === 1 ? "has" : "have"} changes that are not on GitHub. Push them, or close anyway (they are discarded with the worktree).`);
		}
		for (const chatRow of chatRows) await chats.close(chatRow.id);
		await this.deps.monitors.drafts.settle(row, options.actorId ?? null, options.outputs, "close");
		for (const hook of this.deps.containerClosing) await hook(row);
		// Its spec block keeps the text to show while the project's own document is in the archive.
		await this.returnSpec(row, ws, runnerId, false);
		const rows = await this.repoRows(row.id);
		await links.call(runnerId, "container.close", { workspaceId: ws.id, slug: row.slug, repos: rows.map(({ link, repo: r }) => ({ slug: r.slug, branch: link.branch, deleteBranch: link.mode === "worktree" && !!link.stats?.pushed })) }, { timeoutMs: 5 * 60_000 });
		// The runner let go of its direct checkouts (and locked them again): another project may take them now.
		await this.releaseDirect(row.id);
		row = await this.withoutFrame(row);
		rooms.drop(docIds.container(ws.id, row.slug));
		for (const { link, repo: r } of rows) if (link.mode === "worktree" && link.stats) await this.deps.db.update(containerRepo).set({ stats: { ...link.stats, removed: true } }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		const closed = await this.set(row.id, { closedAt: new Date(), blockId: null, agentState: "idle" });
		await this.settleAsks(row.id);
		return closed;
	}

	/** "Made by this project": the monitors its agent made that are not merged into the workspace yet, and the tab a merge would put them on. */
	outputs(row: ContainerRow, userId: string): Promise<ContainerOutputs> {
		return this.deps.monitors.drafts.outputsOf(row, userId);
	}

	/**
	 * "Merge into the workspace": the project's ready monitors (or the ready ones among `ids`) are turned on, leave
	 * the project and get a block in a document of the workspace: `sheetId` when given, else the one the project was
	 * made from, else the workspace's own. The ones that still need values stay in the project.
	 */
	mergeOutputs(row: ContainerRow, userId: string, input: { ids?: string[]; sheetId?: string | null }): Promise<MergeOutputsResult> {
		return this.deps.monitors.drafts.merge(row, userId, input);
	}

	/**
	 * What a closed project keeps, to read on its page: spec.md as it was when it was closed, and the top-level blocks
	 * of its document (its context, and what it made). Read from the runner's archive directory, `~/.archived/<slug>`:
	 * the copy of the document the runner wrote there last (`.yard/snapshot.json`), else spec.md alone.
	 */
	async archive(row: ContainerRow): Promise<ContainerArchive> {
		if (!row.closedAt) throw new RequestError(409, "not_closed", "This project is open: its spec and context are on its page.");
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const root = { workspaceId: ws.id, scope: "workspace" as const };
		const read = (path: string) =>
			this.deps.links
				.call(runnerId, "fs.read", { root, path: `.archived/${row.slug}/${path}`, maxBytes: SINGLE_FRAME_FILE_BYTES })
				.then((file) => (file.encoding === "utf8" && !file.truncated ? file.content : null))
				.catch(() => null);
		const json = (text: string | null): unknown => {
			try {
				return text === null ? null : JSON.parse(text);
			} catch {
				return null;
			}
		};
		const snapshot = json(await read(".yard/snapshot.json")) as { updatedAt?: unknown; blocks?: unknown; notes?: unknown; spec?: unknown } | null;
		if (!snapshot || !Array.isArray(snapshot.blocks)) {
			const spec = await read("spec.md");
			if (spec === null) throw new RequestError(404, "archive_not_found", "This project's files are no longer in the archive.");
			return { spec, blocks: [], savedAt: null };
		}
		const notes = snapshot.notes && typeof snapshot.notes === "object" ? (snapshot.notes as Record<string, unknown>) : {};
		const blocks = snapshot.blocks.flatMap((value) => {
			const parsed = Block.safeParse(value);
			if (!parsed.success) return [];
			const block = parsed.data;
			if (block.parent || block.archived || block.type === "setup" || block.type === "container" || block.type === "chatlog" || block.type === "mirror") return [];
			const text = notes[block.id];
			const title = titleOfBlock(block, typeof text === "string" ? text : null);
			const detail = block.type === "link" ? block.url : block.type === "file" || block.type === "image" ? block.file : block.type === "code" ? (block.repo ?? null) : null;
			return [{ id: block.id, type: block.type, title, detail }];
		});
		return { spec: typeof snapshot.spec === "string" ? snapshot.spec : await read("spec.md"), blocks, savedAt: typeof snapshot.updatedAt === "string" ? snapshot.updatedAt : null };
	}

	/** Deletes every closed container of a workspace for good. */
	async purgeClosed(workspaceId: string): Promise<number> {
		const closed = await this.listClosed(workspaceId);
		for (const row of closed) await this.remove(row, { force: true, outputs: "delete" });
		return closed.length;
	}

	/**
	 * Deletes for good the closed projects whose workspace keeps them for fewer days than they have been closed
	 * (`closedProjectRetentionDays`; null keeps them). Only where the runner is online, so their files go with them;
	 * a workspace whose runner is away is caught up on a later sweep. Returns how many were deleted.
	 */
	async sweepRetention(now = new Date()): Promise<number> {
		const { db, links } = this.deps;
		await this.warnRetention(now);
		const due = await db
			.select({ c: container, days: workspace.closedProjectRetentionDays, runnerId: workspace.runnerId })
			.from(container)
			.innerJoin(workspace, eq(workspace.id, container.workspaceId))
			.where(
				and(
					isNotNull(workspace.closedProjectRetentionDays),
					eq(workspace.status, "ready"),
					isNull(container.deletedAt),
					isNotNull(container.closedAt),
					sql`${container.closedAt} <= ${now.toISOString()}::timestamptz - make_interval(days => ${workspace.closedProjectRetentionDays})`,
				),
			);
		let deleted = 0;
		for (const { c, runnerId } of due) {
			if (!runnerId || !links.isOnline(runnerId)) continue;
			try {
				await this.remove(c, { force: true, outputs: "delete" });
				deleted++;
			} catch (err) {
				console.error(JSON.stringify({ tag: "closed_retention_delete_failed", containerId: c.id, error: String(err) }));
			}
		}
		return deleted;
	}

	/**
	 * Whoever started a closed project hears a day ahead that it is about to be deleted, once for each time it was
	 * closed. A project that is overdue already (a retention just shortened) gets no notice: it goes on this sweep.
	 */
	private async warnRetention(now: Date): Promise<void> {
		const { db } = this.deps;
		const soon = await db
			.select({ c: container })
			.from(container)
			.innerJoin(workspace, eq(workspace.id, container.workspaceId))
			.where(
				and(
					isNotNull(workspace.closedProjectRetentionDays),
					eq(workspace.status, "ready"),
					isNull(container.deletedAt),
					isNotNull(container.closedAt),
					sql`${container.closedAt} > ${now.toISOString()}::timestamptz - make_interval(days => ${workspace.closedProjectRetentionDays})`,
					sql`${container.closedAt} <= ${now.toISOString()}::timestamptz - make_interval(days => ${workspace.closedProjectRetentionDays} - 1)`,
				),
			);
		for (const { c } of soon) {
			const subject = subjects.retention(c.id);
			const [told] = await db.select({ id: notification.id }).from(notification).where(and(eq(notification.subject, subject), gte(notification.createdAt, c.closedAt!))).limit(1);
			const who = c.startedBy ?? c.createdBy;
			if (told || !who) continue;
			await notify(this.deps, { userId: who, workspaceId: c.workspaceId, kind: "needs_input", title: `“${c.title}” will be deleted within a day`, body: "It was closed and this workspace deletes closed projects after a set time. Reopen it to keep it.", href: await this.href(c), subject });
		}
	}

	/** Brings a closed container back: its directory and its worktrees (from their branches). */
	async reopen(row: ContainerRow, actor: UserRef): Promise<ContainerRow> {
		const { db, links, rooms } = this.deps;
		if (!row.closedAt) return row;
		// From an old chat, never set up: its next message makes its directory.
		await settle(this.deps, subjects.retention(row.id));
		if (row.convertedAt) return this.set(row.id, { closedAt: null });
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const rows = await this.repoRows(row.id);
		// While it was closed, another project may have taken one of its branches: git checks a branch out in one place only.
		for (const { link, repo: r } of rows) {
			if (link.mode !== "worktree") continue;
			const other = await this.branchHolder(ws.id, r.id, link.branch, row.id);
			if (other) throw new RequestError(409, "branch_in_use", `“${other.title}” works on ${link.branch} of ${r.fullName} now. A branch can be checked out in one project only: close that project first, then reopen this one.`);
		}
		// Its direct checkouts are its own again, unless another project holds one now.
		for (const { link, repo: r } of rows) {
			if (link.mode !== "direct" || (await this.claimDirect(ws.id, r.id, row.id))) continue;
			const holder = await this.directHolder(ws.id, r.id);
			throw new RequestError(409, "repo_held_direct", `${r.slug} is checked out directly by “${holder?.title ?? "another project"}”. Close that project first, or wait.`);
		}
		for (const { repo: r } of rows) await this.deps.repos.sync(ws, r, actor.id);
		await links.call(runnerId, "container.reopen", { workspaceId: ws.id, slug: row.slug, repos: rows.map(({ link, repo: r }) => ({ slug: r.slug, mode: link.mode, branch: link.branch, base: link.base })) }, { timeoutMs: 15 * 60_000 });
		for (const { link, repo: r } of rows) {
			if (!link.stats?.removed) continue;
			const { removed: _gone, ...stats } = link.stats;
			await db.update(containerRepo).set({ stats }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		}
		const next = await this.set(row.id, { closedAt: null });
		await this.refresh(next).catch(() => {});
		return next;
	}

	/**
	 * Deletes a container: its box, worktrees and directory go; its chat and
	 * the chat-log block stay. Refuses when work would be lost, unless forced.
	 */
	async remove(row: ContainerRow, options: { force: boolean; outputs?: "merge" | "delete"; actorId?: string | null }): Promise<void> {
		const { db, links, rooms, chats } = this.deps;
		const ws = await this.workspaceOf(row);
		// As for closing: unmerged monitors are merged or deleted by choice, never dropped silently (409 `unmerged_outputs`).
		await this.deps.monitors.drafts.requireChoice(row, options.actorId ?? null, options.outputs);
		const online = !!ws.runnerId && links.isOnline(ws.runnerId);
		const chatRows = await chats.ofContainer(row.id);
		const rows = await this.repoRows(row.id);

		// A closed project has no worktrees left to lose anything from.
		if (online && row.status !== "creating" && !options.force && !row.closedAt) {
			await this.refresh(row).catch(() => {});
			const fresh = await this.repoRows(row.id);
			const losing = fresh.filter(({ link }) => link.mode === "worktree" && link.stats && (link.stats.dirty > 0 || link.stats.unpushed > 0) && link.prState !== "merged");
			if (losing.length) throw new RequestError(409, "unpushed_changes", `${losing.map((l) => l.repo.slug).join(", ")} ${losing.length === 1 ? "has" : "have"} changes that are not on GitHub. Push them, or delete anyway.`);
		}
		if (!online && !options.force) throw new RequestError(409, "runner_offline", "The computer is offline, so the project's files cannot be removed. Delete anyway to remove it from Yard.");

		for (const chatRow of chatRows) await chats.close(chatRow.id);
		await this.deps.monitors.drafts.settle(row, options.actorId ?? null, options.outputs, "delete");
		for (const hook of this.deps.containerRemoving) await hook(row);
		if (online && !row.convertedAt) {
			const runnerId = ws.runnerId!;
			// Discarding the project gives its spec block the draft back, with what the spec says now.
			await this.returnSpec(row, ws, runnerId, true);
			await links
				.call(runnerId, "container.remove", { workspaceId: ws.id, slug: row.slug, repos: rows.map(({ link, repo: r }) => ({ slug: r.slug, branch: link.branch, deleteBranch: link.mode === "worktree" && ws.deleteWorktreesWhenDone })) }, { timeoutMs: 5 * 60_000 })
				.catch((err) => console.error(JSON.stringify({ tag: "container_remove_failed", containerId: row.id, error: String(err) })));
			if (row.blockId) await rooms.edit(docIds.workspace(ws.id), runnerId, (doc) => deleteBlocks(doc, [row.blockId!])).catch(() => {});
		}
		await this.releaseDirect(row.id);
		rooms.drop(docIds.container(ws.id, row.slug));
		// Its sub-projects are not deleted with it: they move up to its parent, in the same transaction as the delete.
		let lifted: string[] = [];
		const [gone] = await db.transaction(async (tx) => {
			lifted = await liftChildren(tx as unknown as typeof db, row);
			return tx.update(container).set({ deletedAt: new Date(), agentState: "idle", parentId: null }).where(eq(container.id, row.id)).returning();
		});
		for (const id of lifted) {
			const child = await this.byId(id);
			if (child) this.announce(child);
		}
		if (gone) this.announce(gone, true);
		await this.settleAsks(row.id);
	}

	/**
	 * Copies a project's current spec into the spec block it was made from (`specBlockId` on the tab `sourceSheetId`).
	 * `release`: the block is a draft of its own again (the project is being deleted); otherwise it keeps mirroring
	 * the project and only has the text to show while the project is closed. Never fails the caller.
	 */
	private async returnSpec(row: ContainerRow, ws: WorkspaceRow, runnerId: string, release: boolean): Promise<void> {
		if (!row.specBlockId) return;
		const { rooms } = this.deps;
		try {
			// A closed project's document is in the archive: the block already has the text from when it was closed.
			const spec = row.closedAt ? null : await rooms.read(docIds.container(ws.id, row.slug), runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT))).catch(() => null);
			await rooms.edit(docIds.sheet(ws.id, row.sourceSheetId), runnerId, (doc) => {
				const block = getBlock(doc, row.specBlockId!);
				if (block?.type !== "spec" || block.containerId !== row.id) return;
				if (spec !== null && spec.trim()) applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), spec, "api");
				const title = spec?.trim() ? specSummary(spec).title || block.title : block.title;
				updateBlock(doc, block.id, (release ? { title, containerId: undefined, slug: undefined } : { title }) as Parameters<typeof updateBlock>[2]);
			});
		} catch (err) {
			console.error(JSON.stringify({ tag: "spec_return_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) }));
		}
	}

	/** What the chat-log blocks on a workspace canvas show, including for containers that were deleted. */
	async chatLogs(workspaceId: string): Promise<{ containerId: string; chatId: string; title: string; deleted: boolean; messages: number; last: { role: string; text: string }[] }[]> {
		const { db } = this.deps;
		const all = await db.select({ c: container, chatId: chat.id }).from(container).innerJoin(chat, eq(chat.containerId, container.id)).where(eq(container.workspaceId, workspaceId)).orderBy(asc(chat.createdAt), asc(chat.id));
		// A chat-log block shows the project's first chat: the one its spec was written in.
		const seen = new Set<string>();
		const rows = all.filter(({ c }) => !seen.has(c.id) && !!seen.add(c.id));
		const out = [];
		for (const { c, chatId } of rows) {
			const [n] = await db.select({ n: count() }).from(chatMessage).where(eq(chatMessage.chatId, chatId));
			const { messages } = await this.deps.chats.messages(chatId);
			out.push({
				containerId: c.id,
				chatId,
				title: c.title,
				deleted: !!c.deletedAt,
				messages: n?.n ?? 0,
				last: messages.slice(-3).map((m) => ({ role: m.role === "user" ? (m.author?.name ?? "Someone") : m.role === "agent" ? "Agent" : "Yard", text: m.text.replace(/\s+/g, " ").slice(0, 160) })),
			});
		}
		return out;
	}

	/** Wires the stage machine to chat turns and to what runners report. Called once at boot. */
	install(): void {
		// A clone a project being set up waits for moved on: its setup step says how far it is.
		this.deps.repos.progressed.push((workspaceId, slug) => {
			for (const [id, step] of this.setupSteps) if (step.workspaceId === workspaceId && step.clone === slug) void this.byId(id).then((row) => row && this.announce(row, false, true)).catch(() => {});
		});
		// A project's test runs moved on: its status line and its chat's list show how far they are.
		this.deps.testRuns.changed.push((workspaceId, containerId, testRuns) => {
			if (containerId) this.deps.broker.publish(`ws:${workspaceId}`, "container.tests", { workspaceId, containerId, testRuns });
		});
		// A run of the agent's ended, or its check on the base branch came back: the open pull request says so.
		this.deps.testRuns.changed.push((_workspaceId, containerId, _runs, run) => {
			const repo = run.repo;
			if (!containerId || !repo || run.origin !== "agent" || run.state === "running" || run.base?.state === "checking") return;
			this.pullsSoon(containerId, "test_pulls_failed", async () => {
				const row = await this.byId(containerId);
				if (row) await this.syncTestPulls(row, repo);
			});
		});
		this.deps.containerRemoving.push(async (row) => this.deps.testRuns.forget(row.workspaceId, row.id));
		// A block linked from the workspace and then deleted on the project's canvas is no longer linked: the
		// workspace must stop saying it is "in 1 project".
		const pruning = new Map<string, ReturnType<typeof setTimeout>>();
		// A project created without starting starts when its spec.md is written in, once the writing pauses.
		const specEdits = this.specEdits;
		this.deps.rooms.changed.push((docId, runnerId) => {
			const ref = parseDocId(docId);
			if (!ref?.container) return;
			clearTimeout(specEdits.get(docId));
			const timer = setTimeout(() => {
				specEdits.delete(docId);
				void this.startOnSpecEdit(ref.workspaceId, ref.container!, runnerId).catch((err) => console.error(JSON.stringify({ tag: "spec_edit_start_failed", docId, error: String(err instanceof Error ? err.message : err) })));
			}, SPEC_EDIT_START_MS);
			timer.unref?.();
			specEdits.set(docId, timer);
		});
		this.deps.rooms.changed.push((docId, runnerId) => {
			const ref = parseDocId(docId);
			if (!ref?.container || pruning.has(docId)) return;
			pruning.set(
				docId,
				setTimeout(() => {
					pruning.delete(docId);
					void this.pruneLinks(ref.workspaceId, ref.container!, runnerId).catch(() => {});
				}, 1_000),
			);
		});
		// A runner back in step with an open project document: ticks it lost while it was away are put back.
		this.deps.rooms.resynced.push(async (docId) => {
			const ref = parseDocId(docId);
			if (!ref?.container) return;
			const row = await this.bySlug(ref.workspaceId, ref.container);
			if (row && !row.closedAt) await this.reapplyTicks(row);
		});
		const { db, chats, links, workspaces } = this.deps;

		chats.turnEnded.push((end) => this.onTurnEnd(end));
		chats.statusChanged.push(async (row, status) => {
			if (!row.containerId) return;
			// A turn kept open only for the CLI's background shells reads as in the background, and as running once the agent is back at it.
			if (status === "background" && chats.isRunning(row.id)) {
				const current = await this.byId(row.containerId);
				if (current && current.agentState === "running") await this.set(current.id, { agentState: "background" });
				return;
			}
			if (status !== "running" && status !== "idle") return;
			const current = await this.byId(row.containerId);
			if (!current) return;
			if (status === "running" && current.agentState !== "running") {
				await this.set(current.id, { agentState: "running", error: null });
				// At work again: its question was answered (here, by someone else or from the CLI) and its error is behind it.
				await this.settleAsks(current.id);
			}
			// A cut-off turn queued to carry on (it may wait for the runner): no longer the project's error.
			else if (status === "idle" && current.agentState === "error" && (await chats.resuming(row.id))) {
				await this.set(current.id, { agentState: "idle", error: null });
				await settle(this.deps, subjects.containerError(current.id));
			}
			// What it was left waiting on turned out to be servers (they listen on a port): nothing is waited for any more.
			else if (status === "idle" && current.agentState === "background" && !chats.busy(current.id) && !(await chats.resumingIn(current.id)) && !(await chats.containerWaitsOn(current.id)).length) {
				await this.set(current.id, { agentState: "idle" });
			}
		});
		chats.backgroundChanged.push(async (row) => {
			if (!row.containerId) return;
			this.backgrounds.set(row.containerId, await chats.containerBackground(row.containerId));
			const current = await this.byId(row.containerId);
			if (current) this.announce(current);
		});
		chats.activityChanged.push((row, step) => {
			if (row.containerId) this.onActivity(row.containerId, step);
		});
		chats.planChanged.push(async (row, todos) => {
			if (!row.containerId) return;
			const current = await this.byId(row.containerId);
			if (!current) return;
			await this.set(current.id, { plan: todos }, { quiet: true });
			this.onPlan(current.id, todos);
			this.deps.broker.publish(`ws:${row.workspaceId}`, "container.plan", { workspaceId: row.workspaceId, containerId: current.id, plan: todos });
			this.refreshSoon(current.id);
		});

		// The agent's progress file changed on disk: stored, and shown at once to everyone viewing the workspace.
		links.on("container.progress", async (runnerId, p) => {
			if (!(await workspaces.hostedBy(runnerId, p.workspaceId))) return;
			const row = await this.bySlug(p.workspaceId, p.container);
			if (!row || sameProgress(p.progress, row.progress)) return;
			this.publishProgress(await this.set(row.id, { progress: p.progress }, { quiet: true }));
		});

		// The agent's report was written or changed: kept with the project. A closed project's files are gone, not its report.
		links.on("container.report", async (runnerId, p) => {
			if (!(await workspaces.hostedBy(runnerId, p.workspaceId))) return;
			const row = await this.bySlug(p.workspaceId, p.container);
			if (!row || row.closedAt || (row.report ?? null) === p.report) return;
			this.reportChanged(row, await this.set(row.id, { report: p.report, reportAt: p.report === null ? null : new Date() }, { quiet: true }));
		});

		// Commits and edits inside a container change what its cards show.
		const touched = async (runnerId: string, p: { workspaceId: string; container: string | null }) => {
			if (!p.container || !(await workspaces.hostedBy(runnerId, p.workspaceId))) return;
			const row = await this.bySlug(p.workspaceId, p.container);
			if (row) this.refreshSoon(row.id);
		};
		links.on("git.changed", touched);
		links.on("canvas.dirty", touched);

		this.deps.repoUnmountGuards.push(async (workspaceId, repoId) => {
			const [used] = await db
				.select({ title: container.title })
				.from(containerRepo)
				.innerJoin(container, eq(container.id, containerRepo.containerId))
				.where(and(eq(containerRepo.repoId, repoId), eq(container.workspaceId, workspaceId), isNull(container.deletedAt)));
			if (used) throw new RequestError(409, "repo_in_use", `“${used.title}” still uses this repository. Close or delete that project first.`);
		});

		// A runner coming back picks up what was left waiting without anyone having the page open: queued chat
		// messages, and projects whose setup a restart cut off.
		links.onStatus(async (runnerId, online) => {
			if (!online) return;
			try {
				const hosted = await db.select({ id: workspace.id }).from(workspace).where(and(eq(workspace.runnerId, runnerId), eq(workspace.status, "ready")));
				const ids = hosted.map((w) => w.id);
				if (!ids.length) return;
				const stuck = await db.select().from(container).where(and(inArray(container.workspaceId, ids), eq(container.status, "creating"), eq(container.agentState, "error"), eq(container.error, INTERRUPTED), isNull(container.deletedAt), isNull(container.closedAt)));
				for (const row of stuck) {
					const [creator] = row.createdBy ? await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, row.createdBy)) : [];
					if (creator) await this.retry(row, creator).catch((err) => console.error(JSON.stringify({ tag: "container_resume_failed", containerId: row.id, error: String(err) })));
				}
				await chats.resume(ids);
				// Checkouts made while nobody was looking (an agent's own git, a restart in between) become the
				// projects' now, not only when something happens to refresh each one.
				this.scanUnsupported.delete(runnerId);
				const open = await db.select().from(container).where(and(inArray(container.workspaceId, ids), isNull(container.deletedAt), isNull(container.closedAt)));
				for (const row of open) await this.refresh(row).catch(() => {});
			} catch (err) {
				console.error(JSON.stringify({ tag: "runner_resume_failed", runnerId, error: String(err) }));
			}
		});

		// A pull request merged or closed on GitHub is noticed without anyone opening the project: from GitHub's
		// webhook where the app is installed, and by looking now and then otherwise.
		this.deps.githubWebhook.push(async (event, payload) => {
			if (event !== "pull_request") return;
			const p = payload as { pull_request?: { number: number; html_url: string; state: string; merged?: boolean; head?: { ref?: string; repo?: { full_name?: string } | null } }; repository?: { full_name?: string }; sender?: { login?: string } };
			const pr = p.pull_request;
			if (!pr?.head?.ref || !p.repository?.full_name) return;
			// A fork's contribution is on its parent (`repository`), from the fork (`head.repo`).
			const headRepo = pr.head.repo?.full_name;
			const onRepo = or(and(eq(repo.fullName, p.repository.full_name), or(isNull(repo.parent), eq(repo.pullsToParent, false))), headRepo ? and(eq(repo.parent, p.repository.full_name), eq(repo.pullsToParent, true), eq(repo.fullName, headRepo)) : undefined);
			const matches = await db
				.select({ c: container, repoId: repo.id, branch: containerRepo.branch })
				.from(containerRepo)
				.innerJoin(repo, eq(repo.id, containerRepo.repoId))
				.innerJoin(container, eq(container.id, containerRepo.containerId))
				.where(and(onRepo, eq(containerRepo.branch, pr.head.ref), eq(containerRepo.mode, "worktree"), isNull(container.deletedAt)));
			const state = pr.merged ? "merged" : pr.state === "open" ? "open" : "closed";
			for (const { c, repoId, branch } of matches) await this.recordPr(c.workspaceId, c.slug, repoId, { number: pr.number, url: pr.html_url, state }, { name: p.sender?.login ?? null, onGitHub: true }, branch).catch(() => {});
		});
		if (this.deps.env.NODE_ENV !== "test") {
			this.prSweep = setInterval(() => void this.sweepPrs().catch(() => {}), 10 * 60_000);
			this.prSweep.unref?.();
			// Closed projects past their workspace's retention are deleted by one process at a time.
			const retention = () => void this.deps.cluster.leader("closed-retention", async () => void (await this.sweepRetention())).catch((err) => console.error(JSON.stringify({ tag: "closed_retention_failed", error: String(err) })));
			this.retentionSweep = setInterval(retention, 60 * 60_000);
			this.retentionSweep.unref?.();
		}

		workspaces.counters.push(async (workspaceId) => {
			// Closed projects stay listed in the sidebar's folded section, but the count is of the open ones.
			const rows = await db.select({ agentState: container.agentState }).from(container).where(and(eq(container.workspaceId, workspaceId), isNull(container.deletedAt), isNull(container.closedAt)));
			return { containerCount: rows.length, agentWorking: rows.some((r) => r.agentState === "running") };
		});
	}

	/** Looks up every open pull request of open projects again, as the person who started or made the project. */
	async sweepPrs(): Promise<void> {
		const rows = await this.deps.db
			.selectDistinct({ c: container })
			.from(container)
			.innerJoin(containerRepo, eq(containerRepo.containerId, container.id))
			.where(and(eq(containerRepo.prState, "open"), isNull(container.deletedAt)));
		for (const { c } of rows) {
			const actor = c.startedBy ?? c.createdBy;
			if (!actor) continue;
			await this.syncPrs(c, actor).catch(() => {});
			this.announce((await this.byId(c.id)) ?? c);
		}
	}

	/**
	 * After a restart no turn is live, whatever the rows say; run after `chats.recover()`, which says what carries on.
	 * A project cut off while it was being built or its spec drafted says so, so Retry (or a chat message) takes it on
	 * from there without anyone having watched. Any other project that was at work reads as its chats do: `running`
	 * while a cut-off turn is queued to carry on (it does by itself once the runner is connected, and Stop ends it),
	 * `background` while only work left running in the box is followed, `idle` when neither is left (a turn nobody
	 * can carry on, or CLI shells that went with their turn).
	 */
	async recover(): Promise<void> {
		const { db, chats } = this.deps;
		await db
			.update(container)
			.set({ agentState: "error", error: INTERRUPTED, errorAuth: false })
			.where(and(eq(container.status, "creating"), isNull(container.deletedAt), isNull(container.closedAt), inArray(container.agentState, ["idle", "running"])));
		const atWork = await db
			.select({ id: container.id, agentState: container.agentState })
			.from(container)
			.where(and(ne(container.status, "creating"), inArray(container.agentState, ["running", "background"])));
		for (const row of atWork) {
			const agentState = (await chats.resumingIn(row.id)) ? "running" : (await chats.containerWaitsOn(row.id)).length > 0 ? "background" : "idle";
			if (agentState !== row.agentState) await db.update(container).set({ agentState }).where(eq(container.id, row.id));
		}
		// A project being set up that the rule above left alone (closed or deleted meanwhile) has no agent either.
		await db.update(container).set({ agentState: "idle" }).where(and(eq(container.status, "creating"), eq(container.agentState, "running")));
	}
}

/** What is known of a pull request when it is stored. `baseSha`: the base commit `mergeable` was worked out against, when GitHub said. */
export interface PrUpdate {
	number: number;
	url: string;
	state: "open" | "closed" | "merged";
	mergeable?: Mergeable | null;
	baseSha?: string | null;
	draft?: boolean;
}

/**
 * Whether a pull request's conflict is said in the chat, and what is stored as the base it was said for: once per
 * base commit. `unknown` stands for a conflict said without knowing its base, which a later read that knows it
 * takes over silently. A pull request that merges again (or is no longer open) forgets it.
 */
export function conflictNotice(reported: string | null, pr: PrUpdate): { notice: boolean; stored: string | null } {
	if (pr.state !== "open" || pr.mergeable === "mergeable") return { notice: false, stored: null };
	if (pr.mergeable !== "conflicting") return { notice: false, stored: reported };
	const base = pr.baseSha || null;
	if (!reported) return { notice: true, stored: base ?? "unknown" };
	if (!base || reported === base) return { notice: false, stored: reported };
	if (reported === "unknown") return { notice: false, stored: base };
	return { notice: true, stored: base };
}
