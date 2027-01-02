/**
 * The `yard` command inside a box (`docker/box/yard.ts`). It holds no API key:
 * it leaves a request in `<run dir>/cli/`, the runner relays it over its link
 * as `box.call`, and the API answers for the person and workspace the box
 * session names. Only the operations below exist; there is no general way to
 * call the API from a box.
 */
import { z } from "zod";
import { AppName, AppSpec } from "./hosting.ts";
import { TestConfigBody } from "../contract/tests.ts";
import { CreateCronMonitorBody, CreateFlowBody, EnvVarName, PatchFlowBody, SourcePath } from "../contract/monitors.ts";
import { SealedSecret } from "../contract/vault.ts";
import { Need } from "../needs.ts";
import { ExampleKind, ExampleViewerChoice, ResearchDepth, ResearchLayer, ResearchSourceKind, SOURCE_TITLE_MAX } from "../contract/research.ts";

/** Where requests go, under the box's run directory (`/run/yard` in a Docker box). */
export const BOX_CLI_DIR = "cli";
export const BoxCliRequestName = /^[A-Za-z0-9_-]{1,64}\.json$/;

const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "not a project name");
/** A repository's directory name, as under `repos/`. */
const RepoSlug = z
	.string()
	.regex(/^[A-Za-z0-9._-]{1,100}$/)
	.refine((r) => r !== "." && r !== "..", "not a repository");

/** A task's number as people write it: `T-42`, `t-42` or `42`. Kept as written (no transform), so the box's request
 * and the API's parsed request have the same type; `taskNumber` reads the number. */
const TaskRef = z
	.string()
	.trim()
	.regex(/^(?:[Tt]-)?\d{1,9}$/, "not a task number (T-42; yard task list shows them)");

/** The number in a task ref (`T-42` → 42). */
export function taskNumber(ref: string): number {
	return Number(ref.trim().replace(/^[Tt]-/, ""));
}
/** A comment thread's id (`cth_…`), as `yard comments list` prints it. */
const CommentThreadId = z.string().regex(/^cth_[A-Za-z0-9_-]{1,60}$/, "not a comment thread id (yard comments list shows them)");

/** A research doc as `yard research` names it: its `res_…` id, or (part of) its title. */
const ResearchRef = z.string().trim().min(1).max(200);
/** `--source "<title> | <authors, year> | <what it shows> <url>"`; the title alone is enough. */
const BoxResearchSource = z.object({ title: z.string().trim().min(1).max(SOURCE_TITLE_MAX), url: z.string().trim().max(2000).optional(), kind: ResearchSourceKind.optional() });

/** `<repo>/<app>`. */
const AppRef = z.object({ repo: RepoSlug, name: AppName });

/** The HEAD of each worktree in the task directory when something was verified: `{ "<repo>": "<sha>" }`. */
const Commits = z.record(RepoSlug, z.string().regex(/^[0-9a-f]{7,64}$/)).refine((c) => Object.keys(c).length <= 50, "too many repositories");

/** `--source <repo>:<path>`: a repository file a monitor was written from. */
const MonitorSourceRef = z.object({ repo: RepoSlug, path: SourcePath });
/**
 * How `yard flow create`, `yard cron create` and `yard env set --create` make a draft: `draft` puts its block in the
 * workspace's own document. In a project's box what they make is always a draft of that project, whatever is sent.
 * `sources`: the files it was written from.
 */
const DraftOptions = { draft: z.boolean().optional(), sources: z.array(MonitorSourceRef).max(50).optional() };

/** A file named from a box: relative, inside where the chat works. */
const ChatMessagePath = z
	.string()
	.trim()
	.min(1)
	.max(500)
	.regex(/^(?!\/|~)(?!.*(?:^|\/)\.\.(?:\/|$))[^\0]+$/, "A path relative to where the chat works, with no `..`.");

export const BoxCliOp = z.discriminatedUnion("op", [
	z.object({ op: z.literal("whoami") }),
	z.object({ op: z.literal("repos.list") }),
	z.object({ op: z.literal("projects.list") }),
	/**
	 * `yard project create`: a follow-up project, set up but not started, with its spec draft seeded from
	 * `instructions` (none: an empty project). Each repository gets a fresh `<slug>` branch from `base` (default:
	 * the workspace's main branch of the repository, fetched first), except one named in `onBranch` (`--repo <repo>@<branch>`), whose
	 * existing branch the project works on as it is. `repos` and `blockIds` default to those of `followUpOf`, the calling
	 * project (always the box's own in a project's box). `attachments` are files under the workspace home it should get.
	 */
	z.object({
		op: z.literal("projects.create"),
		title: z.string().trim().min(1).max(80),
		instructions: z.string().trim().max(20_000).default(""),
		repos: z.array(RepoSlug).max(20).optional(),
		onBranch: z
			.record(
				RepoSlug,
				z
					.string()
					.trim()
					.min(1)
					.max(200)
					.regex(/^(?!-)[A-Za-z0-9._/-]+$/, "Not a branch name."),
			)
			.optional(),
		base: z
			.string()
			.trim()
			.min(1)
			.max(200)
			.regex(/^(?!-)[A-Za-z0-9._/-]+$/, "Not a branch name.")
			.optional(),
		blockIds: z.array(z.string().max(100)).max(100).optional(),
		attachments: z.array(z.string().min(1).max(500)).max(20).optional(),
		followUpOf: Slug.optional(),
		/** `--parent <project>`: a sub-project of that project instead of the calling one. */
		parent: Slug.optional(),
		/** `--top-level`: not a sub-project of anything (in a project's box, a sub-project of it is the default). */
		topLevel: z.boolean().optional(),
	}),
	/**
	 * `yard project create --batch <file.jsonl>`: many sub-projects of the calling project (or of `parent`) in one call,
	 * each set up but not started, its instructions as its spec draft, from the parent's branch unless `base` is
	 * `main`. Counted per sub-project against its own limit, not the top-level projects'.
	 */
	z.object({
		op: z.literal("projects.createBatch"),
		items: z
			.array(z.object({ title: z.string().trim().min(1).max(80), instructions: z.string().trim().max(20_000).default(""), repos: z.array(RepoSlug).max(20).optional() }))
			.min(1)
			.max(100),
		parent: Slug.optional(),
		base: z.enum(["parent", "main"]).optional(),
	}),
	/** `yard project family [--project <name>]`: the project's parent, siblings and sub-projects, with state and branch. */
	z.object({ op: z.literal("projects.family"), project: Slug.optional() }),
	/**
	 * `yard project message <project>`: a message from this project's agent to another open project of the workspace,
	 * in that project's first chat, marked as coming from this one. With `wake` (the default) it starts that project's
	 * agent on it (after the current turn when it is busy); without, or when that project is not started yet, it is only
	 * posted. A turn that a project message started never wakes another agent.
	 */
	z.object({ op: z.literal("projects.message"), to: Slug.optional(), family: z.enum(["parent", "siblings", "children"]).optional(), text: z.string().trim().min(1).max(20_000), wake: z.boolean().optional() }),
	/**
	 * `yard comments list [--all]`: the box's project's comment threads on lines of its diff (open ones; `all`: resolved
	 * too), answered as `BoxCommentsList`. Only in a project's box.
	 */
	z.object({ op: z.literal("comments.list"), all: z.boolean().optional() }),
	/**
	 * `yard comments resolve <thread> [--note "<what was done>"]`: resolves one of the project's diff threads, as the
	 * turn's agent (the person, in a terminal); `note` is added first as a comment by the same author. Answered as
	 * `BoxCommentThread`. Not for a viewer.
	 */
	z.object({ op: z.literal("comments.resolve"), thread: CommentThreadId, note: z.string().trim().min(1).max(8000).optional() }),
	/** `yard comments reply <thread> "<text>"`: answers in one of the project's diff threads, as `comments.resolve` writes; an answer opens a resolved thread again. */
	z.object({ op: z.literal("comments.reply"), thread: CommentThreadId, text: z.string().trim().min(1).max(8000) }),
	/**
	 * `yard task list [--all]`: the tasks of the box's project (started from it, or linked to it) — every task of the
	 * workspace in the workspace's box — open ones unless `all`. Answered as `BoxTaskList`.
	 */
	z.object({ op: z.literal("task.list"), all: z.boolean().optional() }),
	/**
	 * `yard conversation read <id> [--before <seq>] [--thread <message id>] [--limit 50]`: older messages of a
	 * conversation the asker is in, for an agent asked there (`@claude`). Each read is named in the answer's "Read:" line.
	 */
	z.object({ op: z.literal("conversation.read"), conversation: z.string().min(1).max(64), before: z.number().int().positive().optional(), thread: z.string().min(1).max(64).optional(), limit: z.number().int().min(1).max(200).optional() }),
	/** `yard proposal project|change --file <json>`: a proposal card in the conversation the agent was asked in; nothing is made until it is confirmed. */
	z.object({ op: z.literal("proposal.create"), kind: z.enum(["project", "change"]), payload: z.record(z.string(), z.unknown()) }),
	/** `yard proposal update <id> --file <json>`: new fields for a proposal that waits; the card shows what changed. */
	z.object({ op: z.literal("proposal.update"), id: z.string().min(1).max(64), payload: z.record(z.string(), z.unknown()) }),
	/**
	 * `yard task add "<title>" [--body "<text>"] [--agent <name>|--rule <name>] [--when-free]`: a new task in the workspace,
	 * handed to a workspace agent or crew rule (by name or id) when given. Not for a viewer. Answered as `BoxTask`.
	 */
	z.object({ op: z.literal("task.add"), title: z.string().trim().min(1).max(200), body: z.string().max(20_000).optional(), agent: z.string().trim().min(1).max(120).optional(), rule: z.string().trim().min(1).max(120).optional(), whenFree: z.boolean().optional() }),
	/** `yard task show <T-42>`: one of those tasks, with its notes and comments. Answered as `BoxTask`. */
	z.object({ op: z.literal("task.show"), task: TaskRef }),
	/** `yard task update <T-42> [--status <status>] [--note "<text>"]`: changes its status; `note` is added as a comment. Not for a viewer. */
	z.object({ op: z.literal("task.update"), task: TaskRef, status: z.enum(["todo", "doing", "review", "done", "dropped"]).optional(), note: z.string().trim().min(1).max(8000).optional() }),
	/** `yard task comment <T-42> "<text>"`: a comment on the task, as the turn's agent (the person, in a terminal). Not for a viewer. */
	z.object({ op: z.literal("task.comment"), task: TaskRef, text: z.string().trim().min(1).max(8000) }),
	/** `yard item show <KEY-n>`: an item of the org the person may open, with its description (wave 21). Answered as `BoxItem`. */
	z.object({ op: z.literal("item.show"), item: z.string().trim().min(1).max(64) }),
	/**
	 * `yard item describe <KEY-n> (--file <md>|-) [--base <version>]`: saves `markdown` as the item's next description
	 * version; with `base`, refused when someone saved a newer one since. Not for a viewer. Answered as `BoxItem`.
	 */
	z.object({ op: z.literal("item.describe"), item: z.string().trim().min(1).max(64), markdown: z.string().max(100_000), base: z.number().int().min(0).optional() }),
	/** `yard item create "<title>" [--file <md>] [--start]`: a new item of the project, this turn's chat attached to it; `start`: an agent starts on it. Not for a viewer. Answered as `BoxItem`. */
	z.object({ op: z.literal("item.create"), title: z.string().trim().min(1).max(200), markdown: z.string().max(100_000).default(""), start: z.boolean().default(false) }),
	/** `yard item attach <KEY-n>`: this turn's chat becomes that item's chat too. Answered as `BoxItem`. */
	z.object({ op: z.literal("item.attach"), item: z.string().trim().min(1).max(64) }),
	/** `yard automation create "<title>"`: an empty draft automation, off, this turn's chat attached to it. Answered as `BoxAutomation`. */
	z.object({ op: z.literal("automation.create"), title: z.string().trim().min(1).max(80) }),
	/** `yard chat list`: the chats of the workspace this person may write to (their own, and block and investigation chats), with what each is about. */
	z.object({ op: z.literal("chat.list") }),
	/**
	 * `yard chat message <chat|doc:<id>|project:<slug>>`: a message from this box's chat to another
	 * chat of the workspace, shown there as coming from the sending chat. A turn that such a message started never wakes
	 * another chat.
	 */
	z.object({ op: z.literal("chat.message"), to: z.string().trim().min(1).max(200), text: z.string().trim().min(1).max(20_000), wake: z.boolean().optional(), attachments: z.array(ChatMessagePath).max(20).optional() }),
	/**
	 * `yard crew run <rule> "<task>"`: a child chat that does `task`, and only that, through the workspace's rule. A running
	 * turn's only. `key` makes a retry return the same child; `agent` picks one from the rule's list.
	 */
	z.object({ op: z.literal("crew.run"), rule: z.string().trim().min(1).max(100), task: z.string().trim().min(1).max(20_000), agent: z.string().trim().min(1).max(80).optional(), role: z.string().trim().min(1).max(80).optional(), key: z.string().trim().min(1).max(120).optional() }),
	/** `yard crew status [<child>]`: this chat's children. `waiting`: `--wait` is asking, and reads the answer it gets. */
	z.object({ op: z.literal("crew.status"), child: z.string().trim().min(1).max(60).optional(), waiting: z.boolean().optional() }),
	/** `yard crew cancel <child>`: stops one of this chat's children. */
	z.object({ op: z.literal("crew.cancel"), child: z.string().trim().min(1).max(60) }),
	/**
	 * `yard agent call <agent> --task <file> [--computer <name>]` (plan 10): a child chat where that agent does the task,
	 * under its name; `--wait` reads `crew.status`. `computer`: one's name, what it needs (`windows`, `gpu`), or `any` for
	 * the workspace's own. 409 `no_computer` when none that fits is online.
	 */
	z.object({ op: z.literal("agent.call"), agent: z.string().trim().min(1).max(80), task: z.string().trim().min(1).max(20_000), computer: z.string().trim().min(1).max(80).optional(), key: z.string().trim().min(1).max(120).optional() }),
	/** `yard agent list`: the workspace's agents with their tags, first tasks and computers. */
	z.object({ op: z.literal("agent.list") }),
	/**
	 * `yard project note <project>`: a Markdown note on another open project's canvas, titled `title` and ending with a
	 * line naming this project. Nothing is posted in its chat and no turn starts.
	 */
	z.object({ op: z.literal("projects.note"), to: Slug.optional(), family: z.enum(["parent", "siblings", "children"]).optional(), title: z.string().trim().min(1).max(80), markdown: z.string().trim().min(1).max(20_000) }),
	/** In a project's box the project is always that one; in the workspace's box it must be named. */
	z.object({ op: z.literal("worktrees.list"), project: Slug.optional() }),
	/** `yard doc edit <doc> --before <file> --after <file>`: an edit to a doc, applied at once (with Undo) when the person asked for it, else proposed for Accept. */
	z.object({ op: z.literal("docs.edit"), doc: z.string().trim().min(1).max(200), before: z.string().max(200_000), after: z.string().max(200_000) }),
	/** `yard doc create "<title>" [--file <page.md>]`: a new doc in the workspace's Docs, from a turn or a terminal. */
	z.object({ op: z.literal("docs.create"), title: z.string().trim().min(1).max(200), markdown: z.string().max(200_000).default("") }),
	/** `yard worktree order <repo>…`: the order they deploy and merge in, first first. */
	z.object({ op: z.literal("worktrees.order"), project: Slug.optional(), repos: z.array(z.string().max(120)).min(1).max(30) }),
	/** `yard worktree add <repo> [--base <branch>]`: a checkout the project does not have yet starts from `base` (its pull request going into it) instead of the workspace's branch. */
	z.object({
		op: z.literal("worktrees.add"),
		project: Slug.optional(),
		repo: RepoSlug,
		readonly: z.boolean().optional(),
		base: z
			.string()
			.trim()
			.min(1)
			.max(200)
			.regex(/^(?!-)[A-Za-z0-9._/-]+$/, "Not a branch name.")
			.optional(),
	}),
	/** Refreshes `origin/*` in a project's checkouts (one, or all of them): Yard fetches, the box needs no token. */
	z.object({ op: z.literal("worktrees.fetch"), project: Slug.optional(), repo: RepoSlug.optional() }),
	/**
	 * Pushes a project's branches (`yard git push`), from a person's own terminal only: Yard pushes with their token to
	 * the repository's stored URL. A terminal's shell holds no token that can push, and an agent's turn never pushes.
	 */
	z.object({ op: z.literal("git.push"), project: Slug.optional() }),
	/** A project's apps on the runner that hosts them (`yard app …`). Without `app`, an action is for every app of the project. */
	z.object({ op: z.literal("apps.list"), project: Slug.optional() }),
	z.object({ op: z.enum(["apps.start", "apps.stop", "apps.restart"]), project: Slug.optional(), app: AppRef.optional() }),
	z.object({ op: z.literal("apps.reset"), project: Slug.optional(), app: AppRef.optional(), keepData: z.boolean().optional() }),
	z.object({ op: z.literal("apps.logs"), project: Slug.optional(), app: AppRef, tail: z.number().int().min(1).max(2000).optional(), since: z.number().int().min(0).optional() }),
	z.object({ op: z.literal("apps.db.tables"), project: Slug.optional(), app: AppRef }),
	z.object({ op: z.literal("apps.db.rows"), project: Slug.optional(), app: AppRef, table: z.string().min(1).max(200), limit: z.number().int().min(1).max(500).optional(), offset: z.number().int().min(0).optional() }),
	z.object({ op: z.literal("apps.db.query"), project: Slug.optional(), app: AppRef, sql: z.string().min(1).max(20_000) }),
	z.object({ op: z.literal("apps.config.show"), project: Slug.optional(), repo: RepoSlug.optional() }),
	/** Every variable one app runs with, its source and status; secret values are left out (`yard app env`). In the workspace box with no project named: the workspace's own app. */
	z.object({ op: z.literal("apps.env"), project: Slug.optional(), app: AppRef }),
	/** An app's device links, filled in while it and the apps they name run; `qr` adds each as lines of a terminal QR code (`yard app links`). */
	z.object({ op: z.literal("apps.links"), project: Slug.optional(), app: AppRef, qr: z.boolean().optional() }),
	/** Writes a project-layer app; people promote it to the workspace. */
	z.object({ op: z.literal("apps.config.set"), project: Slug.optional(), repo: RepoSlug, name: AppName, spec: AppSpec }),
	/**
	 * `yard run --memory`: this box borrows memory for a check run, up to the workspace's "check runs may use up to"
	 * (the default size). `lower` gives one raise back when the command ends.
	 */
	z.object({ op: z.literal("box.memory.raise"), memoryMb: z.number().int().min(256).max(4_194_304).optional() }),
	z.object({ op: z.literal("box.memory.lower") }),
	/** The ports this project's box listens on, each with its private preview address (docs/previews.md). */
	z.object({ op: z.literal("previews.list"), project: Slug.optional() }),
	/** Publishes a port on the box's runner, or changes how it is: the address the app would propose unless named (docs/previews.md). */
	z.object({
		op: z.literal("previews.publish"),
		project: Slug.optional(),
		port: z.number().int().min(1).max(65535),
		label: z.string().min(1).max(63).optional(),
		domain: z.string().min(1).max(253).optional(),
		visibility: z.enum(["team", "public"]).optional(),
		until: z.enum(["process", "box", "manual"]).optional(),
	}),
	z.object({ op: z.literal("previews.unpublish"), project: Slug.optional(), port: z.number().int().min(1).max(65535) }),
	/** A short-lived ticket for one of this project's `team` app URLs (or a preview's), for `curl -H` or `yard-shot`. */
	z.object({ op: z.literal("apps.ticket"), project: Slug.optional(), url: z.string().url().max(2000) }),
	/**
	 * The project's acceptance criteria (`yard criteria`), numbered as in spec.md. Ticking one (`index` from 1) stores
	 * the tick with the worktrees' commits on the API; opening one unticks it with its `Open:` reason.
	 */
	z.object({ op: z.literal("criteria.list"), project: Slug.optional() }),
	/**
	 * `yard context add <path>…`: files of the workspace home (a doc's file, a note, a prototype's page, an upload), each
	 * read as the thing it is and linked into the project with everything it depends on, as anything is linked
	 * (`container.applyPlan`). `yard context show`: what the project was given (`.yard/context.json`).
	 */
	z.object({ op: z.literal("context.add"), project: Slug.optional(), paths: z.array(z.string().min(1).max(500)).min(1).max(50) }),
	z.object({ op: z.literal("context.show"), project: Slug.optional() }),
	z.object({ op: z.literal("criteria.tick"), project: Slug.optional(), index: z.number().int().min(1).max(1000), note: z.string().max(2000).optional(), commits: Commits }),
	z.object({ op: z.literal("criteria.untick"), project: Slug.optional(), index: z.number().int().min(1).max(1000), reason: z.string().trim().min(1).max(1000) }),
	/**
	 * The project's stage (`yard spec status`), and setting it (`yard spec status done|draft`). `done` from an agent
	 * turn is applied when that turn ends well, from a person's terminal at once, as **Mark done**. `draft` is an
	 * agent's only, for a plan it wrote after the work: applied when its turn ends, so the project gets **Start work**.
	 */
	z.object({ op: z.literal("spec.status"), project: Slug.optional() }),
	z.object({ op: z.literal("spec.setStatus"), project: Slug.optional(), status: z.enum(["done", "draft"]) }),
	/** What a `yard check -- <command>` returned, with the commits it ran on. */
	z.object({ op: z.literal("checks.record"), project: Slug.optional(), command: z.string().min(1).max(2000), exitCode: z.number().int(), durationMs: z.number().int().min(0), outputTail: z.string().max(8192), commits: Commits }),
	/** How Yard runs a repository's tests in this workspace (`yard tests config show`). */
	z.object({ op: z.literal("tests.config.show"), project: Slug.optional(), repo: RepoSlug }),
	/** Sets it for the workspace (there is no project layer: a baseline is the workspace's). */
	z.object({ op: z.literal("tests.config.set"), project: Slug.optional(), repo: RepoSlug, config: TestConfigBody }),
	/** Takes a baseline at the head of the workspace's branch. `job`: where one started earlier is. */
	z.object({ op: z.literal("tests.baseline"), project: Slug.optional(), repo: RepoSlug, job: z.string().uuid().optional() }),
	/**
	 * Runs the project's checkout and compares it with the baseline. `cached`: the last run instead. `criterion`:
	 * the spec criterion this run is about, marked blocked by the base branch when only the base's failures remain.
	 */
	/**
	 * `yard feedback`: an agent reports something its environment lacks to the people who build Yard, when the
	 * organization lets agents do so. Stored as the person's, marked as sent by an agent.
	 */
	z.object({ op: z.literal("feedback"), title: z.string().trim().max(140).default(""), details: z.string().trim().max(5000).default(""), area: z.enum(["environment"]).optional() }),
	/**
	 * `yard feedback connect`: what an agent needs to connect an app to this workspace's Feedback inbox — the hosted
	 * form (published or a draft, or none yet), the address an app's server posts entries to, and the fields it takes.
	 * Reads only; anyone who can open the workspace may ask.
	 */
	z.object({ op: z.literal("feedback.connect") }),
	/**
	 * Monitors of the workspace (`yard flow|cron|env|insight`), with the same checks as the routes: viewers read,
	 * editors write and run. Ids are the monitors' own (`flw_…`, `cmon_…`, `ibrd_…`); an environment may be named.
	 */
	z.object({ op: z.literal("monitors.flows.list") }),
	z.object({ op: z.literal("monitors.flows.show"), id: z.string().max(64) }),
	z.object({ op: z.literal("monitors.flows.create"), flow: CreateFlowBody, ...DraftOptions }),
	/** Changing a flow's steps confirms its linked files (the flow now stands for them as they are); `sources` links more. */
	z.object({ op: z.literal("monitors.flows.update"), id: z.string().max(64), patch: PatchFlowBody, sources: z.array(MonitorSourceRef).max(50).optional() }),
	/** Runs a flow now; a long one answers `pending` with a `job` to ask again with. */
	z.object({ op: z.literal("monitors.flows.run"), id: z.string().max(64), environment: z.string().max(64).optional(), job: z.string().uuid().optional() }),
	z.object({ op: z.literal("monitors.flows.runs"), id: z.string().max(64), limit: z.number().int().min(1).max(100).optional() }),
	z.object({ op: z.literal("monitors.runs.show"), id: z.string().max(64) }),
	z.object({ op: z.literal("monitors.cron.list") }),
	z.object({ op: z.literal("monitors.cron.show"), id: z.string().max(64) }),
	z.object({ op: z.literal("monitors.cron.create"), monitor: CreateCronMonitorBody, ...DraftOptions }),
	z.object({ op: z.literal("monitors.env.list") }),
	/**
	 * Sets a variable; a secret's value is never shown again. The environment is created when `create` is set. Without
	 * a `value` the variable is only named, for a person to fill in; in a draft environment a secret is always made
	 * that way (an agent never writes a secret into a draft).
	 */
	z.object({
		op: z.literal("monitors.env.set"),
		environment: z.string().min(1).max(64),
		name: EnvVarName,
		value: z.string().max(10_000).nullable().optional(),
		secret: z.boolean().optional(),
		/** A secret's value sealed to the org vault by the runner, which drops `value` (decision 22): the API never sees it. */
		sealed: SealedSecret.optional(),
		create: z.boolean().optional(),
		...DraftOptions,
	}),
	/**
	 * `yard action …` (docs/public/features/actions.md). An agent lists and calls the actions its project or chat may
	 * call as tools; in the workspace's box it also creates them and proposes changes, which a person applies. Paths
	 * are absolute in the box (the CLI resolves them against its working directory) and must be in the workspace home.
	 */
	z.object({ op: z.literal("actions.list") }),
	z.object({ op: z.literal("actions.show"), name: z.string().max(64) }),
	z.object({ op: z.literal("actions.create"), title: z.string().trim().min(1).max(200), kind: z.enum(["action", "workflow"]).optional(), from: z.string().max(1000).optional(), describe: z.string().max(20_000).optional() }),
	z.object({ op: z.literal("actions.edit"), name: z.string().max(64), to: z.string().max(1000) }),
	z.object({ op: z.literal("actions.propose"), name: z.string().max(64), from: z.string().max(1000), summary: z.string().max(500).optional(), branch: z.string().max(150).optional(), fromRun: z.string().max(64).optional() }),
	z.object({
		op: z.literal("actions.run"),
		name: z.string().max(64),
		params: z.record(z.string(), z.string().max(4000)).default({}),
		files: z.record(z.string(), z.array(z.string().max(1000)).max(200)).default({}),
		/** Try a proposed version (`acv_…`) as a test run. */
		version: z.string().max(64).optional(),
	}),
	z.object({ op: z.literal("actions.runs.show"), id: z.string().max(64) }),
	z.object({ op: z.literal("actions.secret.ask"), name: z.string().regex(/^[A-Z_][A-Z0-9_]*$/).max(128), action: z.string().max(64).optional() }),
	z.object({ op: z.literal("actions.tool.add"), name: z.string().regex(/^[a-z][a-z0-9_.-]*$/).max(64), version: z.string().max(100).optional(), script: z.string().min(1).max(64 * 1024), source: z.string().max(300).optional() }),
	/**
	 * `yard mod …` (docs/public/mods/): the mods on where the agent works, running their actions, and proposing a change
	 * to a mod as a draft a person approves. The CLI reads the folder and sends its files; nothing is live until approved.
	 */
	z.object({ op: z.literal("mods.list") }),
	/** Read the project's own `.yard/mods` again now (Yard keeps a read up to a minute); the mods on here after. */
	z.object({ op: z.literal("mods.reload") }),
	z.object({ op: z.literal("mods.run"), action: z.string().max(120), params: z.record(z.string(), z.string().max(4000)).default({}) }),
	z.object({ op: z.literal("mods.show"), mod: z.string().max(64) }),
	z.object({ op: z.literal("mods.draft"), mod: z.string().max(64), summary: z.string().trim().min(1).max(500), files: z.record(z.string().max(200), z.string().max(256 * 1024).nullable()), home: z.enum(["org", "workspace", "user"]).optional() }),
	/**
	 * Mods on GitHub (plan 04): install some or all of a repo's mods (and those they need; `.yard/mods.lock` follows),
	 * propose a newer version as a draft, remove one, check a folder as a publish would, and publish (only with `yes`:
	 * without it, the plan). An install is for the person unless they say otherwise.
	 */
	z.object({ op: z.literal("mods.add"), repo: z.string().max(201), ref: z.string().max(200).optional(), mods: z.array(z.string().max(200)).max(50).optional(), for: z.enum(["me", "workspace", "org"]).default("me"), as: z.string().max(40).optional() }),
	z.object({ op: z.literal("mods.update"), mod: z.string().max(64) }),
	z.object({ op: z.literal("mods.remove"), mod: z.string().max(64) }),
	z.object({ op: z.literal("mods.check"), mod: z.string().max(64), files: z.record(z.string().max(200), z.string().max(256 * 1024)) }),
	z.object({ op: z.literal("mods.publish"), mod: z.string().max(64), repo: z.string().max(201).optional(), path: z.string().max(200).optional(), version: z.string().max(20).optional(), changelog: z.string().max(10_000).optional(), yes: z.boolean().default(false) }),
	/** `yard incident …`: the workspace's incidents (status pages), an update, and an AI postmortem draft for review. */
	z.object({ op: z.literal("incidents.list") }),
	z.object({ op: z.literal("incidents.show"), id: z.string().max(64) }),
	z.object({ op: z.literal("incidents.update"), id: z.string().max(64), status: z.enum(["investigating", "identified", "monitoring", "resolved"]), body: z.string().trim().min(1).max(10_000) }),
	z.object({ op: z.literal("incidents.postmortem"), id: z.string().max(64), kind: z.enum(["brief", "postmortem"]).optional(), job: z.string().uuid().optional() }),
	z.object({ op: z.literal("insights.list") }),
	z.object({ op: z.literal("insights.ask"), board: z.string().max(64), question: z.string().trim().min(3).max(1000), job: z.string().uuid().optional() }),
	/**
	 * `yard insight ask --sql …` in a stat block's own chat: the query the agent wrote for the block's question. It is
	 * kept as a proposal on the block's card and never runs before a person approves it.
	 */
	z.object({
		op: z.literal("insights.propose"),
		sql: z.string().trim().min(1).max(20_000),
		title: z.string().trim().min(1).max(200),
		viz: z.enum(["stat", "table", "line", "bar"]).optional(),
		mapping: z.object({ x: z.string().max(200).optional(), y: z.array(z.string().max(200)).max(20).optional(), value: z.string().max(200).optional(), label: z.string().max(200).optional() }).optional(),
	}),
	/**
	 * `yard insight add "<question>"` in the workspace's chat: a stat block on the workspace's own document, whose own
	 * chat turns the question into a query for a person to approve.
	 */
	z.object({ op: z.literal("insights.add"), question: z.string().trim().min(3).max(1000), source: z.string().max(100).optional(), viz: z.enum(["stat", "table", "line", "bar"]).optional(), job: z.string().uuid().optional() }),
	/**
	 * `yard insight tables [--source <name>] [--refresh]`: a connected database's tables and columns (names, types and
	 * who gets each column's values; never a value). Read from the database in the box when they never were, or with
	 * `refresh`; reading needs edit access. A slow read answers `pending` with a `job` to ask again with.
	 */
	z.object({ op: z.literal("insights.tables"), source: z.string().max(100).optional(), refresh: z.boolean().optional(), job: z.string().uuid().optional() }),
	/** An agent's failing `yard run` run again on the base branch (`TestBaselines.checkOnBase`). */
	z.object({ op: z.literal("tests.base"), project: Slug.optional(), repo: RepoSlug, command: z.string().min(1).max(2000).optional(), setup: z.string().min(1).max(2000).optional(), job: z.string().uuid().optional() }),
	z.object({ op: z.literal("tests.compare"), project: Slug.optional(), repo: RepoSlug, cached: z.boolean().optional(), criterion: z.string().min(1).max(1000).optional(), job: z.string().uuid().optional() }),
	// A goal's agent (`yard goal …`): the goal is the one whose chat the turn runs in, or the one `goal` names (its slug).
	z.object({ op: z.literal("goal.show"), goal: Slug.optional() }),
	z.object({ op: z.literal("goal.iteration"), goal: Slug.optional() }),
	z.object({ op: z.literal("goal.project.add"), goal: Slug.optional(), title: z.string().trim().min(1).max(80), plan: z.string().trim().min(1).max(20_000) }),
	z.object({ op: z.literal("goal.met"), goal: Slug.optional() }),
	z.object({ op: z.literal("goal.section"), goal: Slug.optional(), heading: z.string().trim().min(1).max(200) }),
	z.object({ op: z.literal("goal.update"), goal: Slug.optional(), health: z.enum(["on-track", "at-risk", "off-track"]), text: z.string().trim().min(1).max(2000) }),
	z.object({ op: z.literal("goal.repo"), goal: Slug.optional(), repo: RepoSlug, branch: z.string().trim().max(200).optional() }),
	/**
	 * Remote runs (docs/runner.md → Remote runs), from a project's box only: what the project needs from a machine, the
	 * org's runners that could meet it, and commands run on the one a person picked. `remote.status` answers the run's
	 * state and its log from `since` (a line count), so `yard remote run` can follow it.
	 */
	z.object({ op: z.literal("needs.set"), need: Need }),
	z.object({ op: z.literal("needs.show") }),
	z.object({ op: z.literal("remote.runners") }),
	z.object({ op: z.literal("remote.run"), command: z.string().trim().min(1).max(4096), timeoutMinutes: z.number().int().min(1).max(120).optional() }),
	z.object({ op: z.literal("remote.status"), run: z.string().max(64).optional(), since: z.number().int().min(0).optional() }),
	z.object({ op: z.literal("remote.cancel"), run: z.string().max(64) }),
	/**
	 * The research library (`yard research …`, wave 17): own, shared and org research the box's project sees. `show`
	 * records a use with the turn's run; `example.add` has the runner copy a folder of the box's home (relative to it)
	 * into a `.yexample` bundle. Markdown is capped below the 64 KiB a request file may be.
	 */
	z.object({ op: z.literal("research.search"), query: z.string().trim().min(1).max(200), layer: ResearchLayer.optional(), category: z.string().trim().max(200).optional() }),
	z.object({ op: z.literal("research.list"), layer: ResearchLayer.optional(), category: z.string().trim().max(200).optional(), scope: z.enum(["mine", "shared", "org"]).optional() }),
	z.object({ op: z.literal("research.show"), ref: ResearchRef, depth: ResearchDepth.optional() }),
	z.object({
		op: z.literal("research.new"),
		title: z.string().trim().min(1).max(200),
		/** Left out, Yard chooses: `topic`, and a category the library has that the research names. */
		layer: ResearchLayer.optional(),
		category: z.string().trim().min(1).max(200).optional(),
		tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
		scope: z.enum(["project", "org"]).optional(),
		summary: z.string().trim().max(2000).optional(),
		markdown: z.string().max(60_000),
		sources: z.array(BoxResearchSource).max(200).optional(),
		refreshDays: z.number().int().min(1).max(3650).optional(),
	}),
	z.object({ op: z.literal("research.update"), ref: ResearchRef, markdown: z.string().max(60_000), sources: z.array(BoxResearchSource).max(200).optional(), summary: z.string().trim().max(2000).optional(), category: z.string().trim().min(1).max(200).optional() }),
	z.object({ op: z.literal("research.cite"), ref: ResearchRef, item: z.string().trim().max(40).optional(), file: ChatMessagePath.optional() }),
	z.object({ op: z.literal("research.share"), ref: ResearchRef, scope: z.enum(["project", "projects", "org"]), projects: z.array(z.string().trim().min(1).max(64)).max(50).optional(), pinned: z.boolean().optional() }),
	z.object({
		op: z.literal("research.example.add"),
		ref: ResearchRef,
		kind: ExampleKind,
		title: z.string().trim().min(1).max(200),
		/** The folder, relative to the box's home (`~/workspace`). */
		dir: ChatMessagePath,
		entry: z.string().trim().max(400).optional(),
		/** From the folder's own `example.json`, when it has one. */
		viewer: ExampleViewerChoice.optional(),
		params: z.record(z.string().max(60), z.unknown()).optional(),
		measurements: z.record(z.string().max(60), z.union([z.number(), z.string()])).optional(),
		citations: z.array(z.number().int().min(1).max(999)).max(100).optional(),
	}),
]);
export type BoxCliOp = z.infer<typeof BoxCliOp>;

/** A task as `yard task` prints it. */
export const BoxTask = z.object({
	ref: z.string(),
	title: z.string(),
	status: z.string(),
	assignee: z.string().nullable(),
	cycle: z.string().nullable(),
	plannedOn: z.string().nullable(),
	dueOn: z.string().nullable(),
	body: z.string().nullable(),
	comments: z.array(z.object({ author: z.string(), agent: z.boolean(), text: z.string(), at: z.string() })),
	/**
	 * What is attached to it (and only that): each thing with the files the agent reads for it, from the task
	 * directory, or in a repository (`repo`) with the lines that matter. What it mentions is not here.
	 */
	attached: z
		.array(
			z.object({
				kind: z.string(),
				title: z.string(),
				files: z.array(z.object({ path: z.string(), repo: z.string().optional(), lines: z.object({ from: z.number().int(), to: z.number().int().optional() }).optional() })),
			}),
		)
		.optional(),
	/** The task on the Plan page. */
	url: z.string(),
});
export type BoxTask = z.infer<typeof BoxTask>;
export const BoxTaskList = z.object({ scope: z.string(), tasks: z.array(BoxTask.omit({ body: true, comments: true, attached: true })) });
export type BoxTaskList = z.infer<typeof BoxTaskList>;

/** An item as `yard item show|describe` prints it: its description is the newest saved version (0: never saved). */
export const BoxItem = z.object({
	key: z.string(),
	title: z.string(),
	status: z.string(),
	description: z.string().nullable(),
	version: z.number().int(),
	updatedBy: z.string().nullable(),
	updatedAt: z.string().nullable(),
	/** Whether `item.describe` saved a new version (false: the same text again). */
	changed: z.boolean().optional(),
	/** `item.create`: why an agent did not start on it, when it was asked to. */
	notStarted: z.string().optional(),
	/** Whether this turn's chat is attached to it now. */
	attached: z.boolean().optional(),
	url: z.string(),
});
export type BoxItem = z.infer<typeof BoxItem>;

/** An automation as `yard automation create` prints it: its folder under `~/workspace`, and how it is written. */
export const BoxAutomation = z.object({ id: z.string(), title: z.string(), slug: z.string(), path: z.string(), instructions: z.string(), url: z.string() });
export type BoxAutomation = z.infer<typeof BoxAutomation>;

/** One diff comment thread as `yard comments` prints it. */
export const BoxCommentThread = z.object({
	id: z.string(),
	repo: z.string(),
	path: z.string(),
	line: z.number().int(),
	side: z.enum(["old", "new"]),
	/** The line as it read when the comment was written. */
	quote: z.string(),
	/** The diff no longer has that line as it read; null when the diff could not be read (the runner is offline). */
	outdated: z.boolean().nullable(),
	resolved: z.boolean(),
	resolvedBy: z.string().nullable(),
	sentAt: z.string().nullable(),
	comments: z.array(z.object({ author: z.string(), agent: z.boolean(), text: z.string(), at: z.string() })),
	/** The thread in the Changes tab. */
	url: z.string(),
});
export type BoxCommentThread = z.infer<typeof BoxCommentThread>;

/** `comments.list`'s answer: the project and its threads, oldest first. */
export const BoxCommentsList = z.object({ project: z.string(), threads: z.array(BoxCommentThread) });
export type BoxCommentsList = z.infer<typeof BoxCommentsList>;

/** What the box writes. `session` is `$YARD_BOX_SESSION`, handed to the turn or terminal the command runs in. */
/**
 * What a request file proves itself with instead of the session, so the session never lies on disk in the box
 * (`/run/yard/cli`), where any process of the workspace's uid can read it. `claims` is the session's public half; `mac`
 * is HMAC-SHA256, keyed with the session's signature, of `<nonce>\n<sha256 of the request's JSON>`. The runner works
 * out that digest from the file it read; the API rebuilds the session from `claims`, checks the MAC, and takes each
 * nonce once, within ten minutes of its time (`BoxSessions.fromProof`). Read off a box, a proof is good for that one
 * request only.
 */
export const BoxCliProof = z.object({
	claims: z.string().min(1).max(2048),
	nonce: z.string().regex(/^\d{13}-[0-9a-f]{32}$/),
	mac: z.string().regex(/^[0-9a-f]{64}$/),
});
export type BoxCliProof = z.infer<typeof BoxCliProof>;

/** A request file: the session itself (a `yard` from before proofs), or a proof of it. */
export const BoxCliRequest = z.object({ session: z.string().min(1).max(2048).optional(), proof: BoxCliProof.optional(), request: BoxCliOp }).refine((r) => !!r.session !== !!r.proof, { message: "A request carries a session or a proof." });
export type BoxCliRequest = z.infer<typeof BoxCliRequest>;

export const BoxCliResult = z.union([z.object({ ok: z.literal(true), data: z.unknown() }), z.object({ ok: z.literal(false), code: z.string(), error: z.string() })]);
export type BoxCliResult = z.infer<typeof BoxCliResult>;
