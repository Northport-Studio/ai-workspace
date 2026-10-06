import type { AgentTurnParams, RunnerEvent, RunnerMethod, RunnerStream } from "@yard/shared/protocol";
import type { ApiChannel } from "../rpc.ts";

/**
 * Private content mode: which link RPCs carry customer content.
 *
 * `content` means the call returns or accepts file contents, diffs, document state, chat or prompt text, terminal
 * I/O or commit messages. With private mode on (`yard runner private on`, `RUNNER_PRIVATE=1`) the runner refuses
 * these on the link to the API with `private_runner`; they are served only to browsers on the direct server.
 *
 * `control` is everything the API may still see: names, ids, paths, status, counts and timing (docs/security.md →
 * Private mode lists what is metadata). A call that returns a path to a file instead of the file is control.
 *
 * Every method and stream must be listed: the `Record` makes a missing one a type error, and `policy.test.ts` fails on
 * a handler registered without a class.
 */
export type ContentClass = "control" | "content";

/** What a private runner sends the API in place of a command line. */
export const PRIVATE_COMMAND = "(command kept on the runner)";

export const methodPolicy: Record<RunnerMethod, ContentClass> = {
	"runner.info": "control",
	"runner.rotateToken": "control",
	"runner.setConcurrency": "control",
	"runner.setLoadPolicy": "control",
	"runner.update": "control",

	"workspace.provision": "control",
	"workspace.usage": "control",
	"workspace.stopBoxes": "control",
	"workspace.unarchive": "control",
	"workspace.recover": "control",
	"workspace.list": "control",
	"workspace.status": "control",
	"workspace.restore": "control",
	"workspace.archive": "control",
	"workspace.remove": "control",
	"workspace.freeze": "control",
	// Paths and content hashes, no contents.
	"workspace.manifest": "control",

	"box.ensure": "control",
	"box.stop": "control",
	"box.status": "control",
	// Command lines: arguments can hold anything a person typed.
	"box.processes": "content",
	"box.kill": "control",
	"box.userStopped": "control",
	"box.memory": "control",
	// Ids, pids and who asked; the processes' command lines are not returned.
	"agent.background.watch": "control",
	"agent.background.stop": "control",
	// Command lines in, test names and output back.
	"tests.run": "content",

	// Paths are metadata; bytes and matches are not.
	"fs.list": "control",
	"fs.stat": "control",
	"fs.read": "content",
	"fs.write": "content",
	"fs.mkdir": "control",
	"fs.move": "control",
	"fs.remove": "control",
	"fs.grep": "content",
	"fs.transfer": "control",

	"git.status": "control",
	// Commit subjects and bodies.
	"git.log": "content",
	"git.files": "control",
	"git.diffFiles": "control",
	"git.diff": "content",
	"git.commit": "content",
	"git.revert": "control",
	"git.discard": "control",
	"git.push": "control",
	"git.fetch": "control",
	"git.pull": "control",
	"git.updateFromBase": "control",
	"git.conflictPreview": "control",
	"git.abort": "control",

	"doc.load": "content",
	"doc.apply": "content",
	"doc.adopt": "content",
	"doc.archive": "control",
	// Named operations whose results are ids and counts (`docOps`).
	"doc.op": "control",
	"doc.recheck": "control",
	"history.save": "content",
	"history.restore": "control",
	"history.push": "control",
	"history.status": "control",

	"repo.ensure": "control",
	"repo.branches": "control",
	"repo.checkout": "control",
	"repo.remove": "control",

	// The URL comes from a note or a chat; the answer is what the page says.
	"link.preview": "content",

	"container.create": "control",
	"container.remove": "control",
	"container.close": "control",
	"container.reopen": "control",
	"container.dropWorktrees": "control",
	"container.restoreWorktrees": "control",
	"container.attachRepos": "control",
	"container.worktrees": "control",
	"container.copyBlocks": "control",
	"container.status": "control",
	// The tarball goes to the org's own bucket with a signed PUT (private mode requires one); the API gets its sha.
	"container.sourceArchive": "control",
	"container.pathsExist": "control",

	"conflict.list": "control",
	"conflict.read": "content",
	"conflict.blob": "content",
	// A merged resolution carries the merged text.
	"conflict.resolve": "content",

	// Returns the path of the PNG, not the picture.
	"screen.capture": "control",

	"storage.pull": "control",
	"sync.now": "control",

	// Secrets a private runner keeps (Phase 4): they go one way, into this runner, and none of them returns a value.
	"agent.forget": "control",
	// Files a comment the browser gave the runner; answers the names it mentions, not its text.
	"comment.claim": "control",
	"github.storeToken": "control",
	"github.forget": "control",
};

export const streamPolicy: Record<RunnerStream, ContentClass> = {
	// The prompt: note text, spec, chat history. Taken on the link only as references (`onlyReferences`).
	"agent.turn": "content",
	"agent.login": "control",
	"workspace.export": "content",
	"workspace.import": "content",
	"pty.open": "content",
};

/** Where a call came from: the link to the API, or a browser on the direct server. */
export type CallOrigin = "link" | "direct";

/** The class of a method or stream; `undefined` for a name the runner does not know. */
export function classify(name: string): ContentClass | undefined {
	return (methodPolicy as Record<string, ContentClass>)[name] ?? (streamPolicy as Record<string, ContentClass>)[name];
}

/**
 * Content calls a private runner still takes on the link when their params carry references only: the runner reads
 * the content itself. An agent turn names its chat, messages and documents, and the runner builds the prompt
 * (`chat/private-turn.ts`); one that carries a prompt is refused like any content.
 */
export const onlyReferences: Partial<Record<RunnerMethod | RunnerStream, (params: any) => boolean>> = {
	"agent.turn": (p: AgentTurnParams) => !!p.private && p.prompt === "",
};

/**
 * Whether a call may run: content on the link is refused when the runner is private, unless its (validated) params
 * carry references only. Unknown names are content.
 */
export function allowed(name: string, origin: CallOrigin, privateMode: boolean, params?: unknown): boolean {
	if (!privateMode || origin === "direct") return true;
	if (classify(name) === "control") return true;
	const check = (onlyReferences as Record<string, ((p: unknown) => boolean) | undefined>)[name];
	return params !== undefined && !!check?.(params);
}

/**
 * What a browser may call on its direct session (`direct/session.ts`), and the access it needs: `view` to read,
 * `edit` to change. Anything not listed is refused there, content or not: the session is for what the link no longer
 * carries, not a second way in. Every call must name the session's workspace.
 */
export const sessionAccess: Partial<Record<RunnerMethod | RunnerStream, "view" | "edit">> = {
	"fs.list": "view",
	"fs.stat": "view",
	"fs.read": "view",
	"fs.grep": "view",
	"git.files": "view",
	"git.status": "view",
	"git.log": "view",
	"git.diffFiles": "view",
	"git.diff": "view",
	"conflict.list": "view",
	"conflict.read": "view",
	"conflict.blob": "view",
	"history.status": "view",

	"fs.write": "edit",
	"fs.mkdir": "edit",
	"fs.move": "edit",
	"fs.remove": "edit",
	"fs.transfer": "edit",
	"git.commit": "edit",
	"git.discard": "edit",
	"conflict.resolve": "edit",
	"history.save": "edit",
	"history.restore": "edit",
	"box.processes": "edit",
	"link.preview": "edit",
	"pty.open": "edit",
};

/**
 * Events the runner sends the API, as a private runner sends them: `null` drops one that carries content, else what
 * may go. Document updates are Yjs state (text), and canvas changes are named after notes' titles; the API keeps
 * the count and that something changed.
 */
export function privateEvent(name: RunnerEvent, payload: unknown): unknown | null {
	switch (name) {
		case "doc.update":
			return null;
		case "canvas.dirty":
			return { ...(payload as object), changes: [] };
		// Command lines, like `box.processes`: the API follows and counts the processes without them.
		case "box.oom":
			return { ...(payload as object), command: null };
		case "agent.background": {
			const p = payload as { processes: { command: string }[] };
			return { ...p, processes: p.processes.map((x) => ({ ...x, command: PRIVATE_COMMAND })) };
		}
		default:
			return payload;
	}
}

/** The channel to the API as a private runner uses it: events filtered by `privateEvent`. */
export function privateChannel(channel: ApiChannel): ApiChannel {
	return {
		call: (method, params) => channel.call(method, params),
		emit: (name, payload) => {
			const allowed = privateEvent(name, payload);
			if (allowed !== null) channel.emit(name, allowed as never);
		},
	};
}
