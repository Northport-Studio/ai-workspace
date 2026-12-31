/** Streams the API opens on a runner (agent turns and terminals, PTYs, file transfers) and their params and chunks. */
import { z } from "zod";
import { RequestedBy } from "./control.ts";
import { SealedValue, SealTarget } from "./vault.ts";
import { RemoteSessionParams } from "./remote.ts";
import { syncStreams } from "./sync.ts";
import { runMoveStreams } from "./run-move.ts";
import { BoxRef, GitAuthor, LoadPolicy, MemberId, RootRef } from "./runner-refs.ts";
import { AgentProvider } from "../contract/agent-events.ts";
import { TerminalCwd } from "../contract/workspace.ts";

/**
 * GitHub access for a process in a box (an agent turn, a terminal's shell): the token of the person it acts for, or
 * the installation's for reading. It lives in that process's environment and nowhere else.
 */
export const BoxGithub = z.object({ token: z.string().min(8).max(4096), host: z.string().max(255).optional() });

/** Streams the API opens on a runner. Params are validated; chunks are free-form per stream. */
export const AgentTurnParams = z.object({
	workspaceId: z.string(),
	/** Who started the turn (local control: at `ask`, a turn of someone other than the owner waits for them). */
	requestedBy: RequestedBy.optional(),
	/** Container slug; omit for the workspace agent. */
	container: z.string().optional(),
	turnId: z.string(),
	provider: AgentProvider,
	/**
	 * A mod's agent (`provider` is `mod:<mod>.<name>`): the mod's files, written into the box for the turn, and the
	 * command among them that speaks ACP (run through `yard-acp`). Its key, from the secret `keyEnv` names, comes in
	 * `apiKey` / `sealedApiKey` like any other. A runner from before refuses the turn's params, so it never runs.
	 */
	modAgent: z
		.object({
			mod: z.string().max(40),
			command: z.array(z.string().max(500)).min(1).max(20),
			keyEnv: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/).optional(),
			/** Variables from the mod's setup answers, as `env` in its `mod.json` names them. */
			env: z.record(z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/), z.string().max(2000)).optional(),
			files: z.record(z.string().max(200), z.string().max(256_000)),
		})
		.optional(),
	model: z.string().optional(),
	effort: z.string().optional(),
	prompt: z.string(),
	/** The CLI's session id from the previous turn of this chat. */
	resume: z.string().max(200).optional(),
	/**
	 * The chat the turn belongs to: the CLI's transcripts are kept in a folder of its own in the box home
	 * (`~/.yard/agent-sessions/<chatId>/`), so a later turn (or a terminal) can resume the session. Without it the
	 * transcripts go with the turn's credentials.
	 */
	chatId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
	/** The acting person's agent credentials (base64 tar.gz), placed in the box for this turn only. */
	credentials: z.string().optional(),
	/** Instead of `credentials`: the acting person's API key for this provider, handed to the CLI through its environment for this turn only. */
	apiKey: z.string().optional(),
	/** `credentials` sealed to the org vault (decision 22): the runner opens them just before the turn. */
	sealedCredentials: SealedValue.optional(),
	/** `apiKey` sealed to the org vault. */
	sealedApiKey: SealedValue.optional(),
	/** With `sealedCredentials`: the vaults refreshed tokens are sealed for before they go back (`agent.credentials`). */
	sealTo: z.array(SealTarget).max(50).optional(),
	/** The agent account `credentials` belong to: tokens the CLI refreshes go back to it (`agent.credentials`), even if this stream is gone by then. */
	accountId: z.string().optional(),
	/** Who the agent's commits are attributed to. */
	author: GitAuthor.optional(),
	/** A box session for the `yard` command in the box (`box-cli.ts`): this turn's person, workspace and project. */
	boxSession: z.string().max(2048).optional(),
	/**
	 * The person the turn acts for (their Yard user id): it runs as their own uid in the box, so nobody else's process
	 * there can read its credentials, key or box session. Left out (an older API): the workspace user.
	 */
	member: MemberId.optional(),
	/** How many turns this runner runs at once, when the API holds a setting for it; omitted, the runner keeps its own. */
	concurrency: z.number().int().min(1).max(64).optional(),
	/** The load gate's settings saved for this runner, so a runner that restarted has them again; omitted, it keeps its own. */
	loadPolicy: LoadPolicy.optional(),
	/** What kind of turn this is: chat turns go ahead of project spec and implement turns in the runner's queue. */
	mode: z.enum(["chat", "spec-draft", "implement"]).optional(),
	/** A GitHub token for `git` and `gh` in this turn's process: its environment only, never a file. */
	github: BoxGithub.optional(),
	/** False: the CLI runs with no tools at all (a one-shot question such as naming a project). */
	tools: z.boolean().optional(),
	/** A new stream for the running turn `turnId` after the link dropped: what it emitted meanwhile is repeated. The runner ends the stream with error `turn_gone` when it no longer has the turn. */
	reattach: z.boolean().optional(),
	/** A turn this one carries on from: the runner stops it first if it is still running unobserved. */
	supersedes: z.string().optional(),
	/**
	 * Turns whose background work must survive this turn's start: the work this chat collects, and what other chats
	 * of the same project still track. Every other tagged process in the box whose turn is not running here is a
	 * leftover of an earlier session and is stopped before the agent starts.
	 */
	keepBackground: z.array(z.string()).max(200).optional(),
	/** Read the models the CLI offers this account after the turn and report them (`models` event): the API has none, or old ones. */
	discoverModels: z.boolean().optional(),
	/**
	 * A remote agent session (plan 20): the turn runs on this computer for a workspace that lives on another one. It
	 * runs in the box of the account that belongs to no workspace (as remote runs do), in `sessions/<id>` of its home:
	 * made on the first turn, with each packed repository unpacked there as a git repository of its own, and kept
	 * afterwards for review. `workspaceId` and `container` then only name where the turn belongs. Runners from 0.62.0.
	 */
	session: RemoteSessionParams.optional(),
});
export type AgentTurnParams = z.infer<typeof AgentTurnParams>;

/**
 * An agent's interactive CLI on a terminal (`agent.terminal`): a turn's parameters without a prompt, `chatId` and
 * `credentials` (or `apiKey`) required in practice, and the terminal it is registered as, at its first size.
 */
export const AgentTerminalParams = AgentTurnParams.omit({ prompt: true, tools: true, discoverModels: true, supersedes: true }).extend({
	/** `agent-…`: `pty.open` only ever attaches to such a terminal, never starts a shell for it. */
	terminalId: z.string().regex(/^agent-[A-Za-z0-9_-]{1,64}$/),
	cols: z.number().int().min(1).max(1000),
	rows: z.number().int().min(1).max(1000),
});
export type AgentTerminalParams = z.infer<typeof AgentTerminalParams>;

/**
 * A file read or written as a stream (`fs.readStream`, `fs.writeStream`): `FILE_CHUNK_BYTES` raw bytes per `data`
 * chunk (base64), never one frame for the whole file, which the link cannot carry (`LINK_MAX_FRAME_BYTES`). The
 * sender keeps at most `FILE_STREAM_WINDOW` data chunks unacknowledged, so neither end buffers the file and pings
 * still get through.
 */
export const FILE_CHUNK_BYTES = 1024 * 1024;
export const FILE_STREAM_WINDOW = 8;
/** The largest file either stream moves: what the direct file route has always allowed. */
export const FILE_STREAM_MAX_BYTES = 512 * 1024 * 1024;

/** Chunks a file stream's sender writes. `head` comes first from `fs.readStream`; `end` follows the last `data`. */
export const FileStreamOut = z.discriminatedUnion("type", [
	z.object({ type: z.literal("head"), size: z.number().int().min(0), mtime: z.string() }),
	z.object({ type: z.literal("data"), data: z.string() }),
	z.object({ type: z.literal("end"), bytes: z.number().int().min(0) }),
	z.object({ type: z.literal("error"), code: z.string(), message: z.string() }),
]);
export type FileStreamOut = z.infer<typeof FileStreamOut>;
/** What a file stream's receiver answers: how many data chunks it has taken. */
export const FileStreamAck = z.object({ type: z.literal("ack"), n: z.number().int().min(0) });

export const runnerStreams = {
	...syncStreams,
	...runMoveStreams,
	/**
	 * Reads a file in chunks, for files too large for one `fs.read` frame (downloads). Opening fails with `not_found`,
	 * `not_a_file`, `invalid_path`, or `too_large` above `maxBytes`. Chunks out (`FileStreamOut`): `head`, then `data`
	 * up to `head.size` bytes, then `end`, or `error` when the file could not be read to the end (it shrank). Chunks in
	 * are `ack`s; the runner stops reading when the API ends the stream. Since 0.57.0.
	 */
	"fs.readStream": z.object({ root: RootRef, path: z.string(), maxBytes: z.number().int().positive().max(FILE_STREAM_MAX_BYTES).default(FILE_STREAM_MAX_BYTES) }),
	/**
	 * Writes a file sent in chunks (relayed uploads), atomically: nothing is at `path` until every byte arrived. Chunks
	 * in (`FileStreamOut`): `data`, then `end` with the byte count. Chunks out: an `ack` per data chunk written, then
	 * `end` once the file is in place (`bytes`: its size), or `error` (`too_large` past `size`, `incomplete` when `end`
	 * counts other bytes). Ended by the API before `end`, nothing is written. Since 0.57.0.
	 */
	"fs.writeStream": z.object({ root: RootRef, path: z.string(), size: z.number().int().min(0).max(FILE_STREAM_MAX_BYTES) }),
	/**
	 * Runs one agent turn inside the workspace's or container's box. Chunks out are `AgentEvent`s. The turn outlives a
	 * dropped link for a while: `reattach` attaches a new stream to it (what it emitted meanwhile is repeated).
	 */
	"agent.turn": AgentTurnParams,
	/**
	 * Starts an agent's own interactive CLI (`claude`, `codex`) on a PTY in the box, resuming the chat's CLI session,
	 * with a turn's credentials, environment and slot. Its bytes do not go over this stream: the PTY is registered as
	 * `terminalId`, so `pty.open` attaches to it like to any terminal. Chunks out are `AgentEvent`s: `started`, what
	 * its transcript records (`terminal_input`, the reply, tools, `turn_end`, `session`), `credentials`, then one
	 * `done` when the CLI exited. Chunks in are `AgentTerminalInput`. It outlives a dropped link like a turn
	 * (`reattach`).
	 */
	"agent.terminal": AgentTerminalParams,
	/**
	 * Signs an agent CLI in, inside a throwaway sandbox. Chunks out are `AgentLoginEvent`s. The attempt outlives a
	 * dropped link for a while: `resume` attaches a new stream to the attempt `loginId` (what it said so far is
	 * repeated), and fails with an `error` event when the runner no longer has it.
	 */
	"agent.login": z.object({
		loginId: z.string(),
		provider: z.enum(["claude", "codex", "cursor", "grok", "fake"]),
		resume: z.boolean().optional(),
		/** Who is signing an agent in (local control: the owner is asked first at `approved` and `ask`). */
		requestedBy: RequestedBy.optional(),
		/** The vaults the sign-in is sealed for before it leaves the runner (decision 22): `authorized` then carries `sealed`, not `bundle`. */
		sealTo: z.array(SealTarget).max(50).optional(),
	}),
	/**
	 * One HTTP exchange or WebSocket with a port in a box, for a private preview (docs/previews.md). Chunks both ways
	 * are edge-tunnel frames (`protocol/tunnel.ts`) of stream 1: the API sends `open` and the request body, the runner
	 * answers `response` and the body (or `ws.open` and messages), with `window` for flow control. The runner reaches
	 * the port from inside the box, so a server bound to 127.0.0.1 there opens too.
	 */
	"preview.open": BoxRef.extend({ port: z.number().int().min(1).max(65535) }),
	"pty.open": z.object({
		workspaceId: z.string(),
		container: z.string().optional(),
		terminalId: z.string(),
		cols: z.number().int(),
		rows: z.number().int(),
		/** What the prompt shows instead of the POSIX account and the container id: `alex@asset-library`. */
		user: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/).optional(),
		host: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/).optional(),
		/** A box session for the `yard` command in this shell: the person who opened the terminal. */
		boxSession: z.string().max(2048).optional(),
		/** The person who opened the terminal: a new shell runs as their own uid in the box. Left out: the workspace user. */
		member: MemberId.optional(),
		/** A GitHub token for `git` and `gh` in this shell, as of when it starts. */
		github: BoxGithub.optional(),
		/** A new shell starts in this folder under the box's working folder (changed into inside the box). */
		cwd: TerminalCwd.optional(),
		/** Someone other than the opener watching: attach to a running shell only, never start one, and send no input. */
		watch: z.boolean().optional(),
		/** A shell inside this hosted app's container (`docker exec`) instead of in a box. */
		appInstanceId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
		/** Who opened it (local control: a terminal of someone other than the machine's owner waits for their approval). */
		requestedBy: RequestedBy.optional(),
	}),
	/**
	 * Moving a workspace between runners without a bucket. `export` packs the
	 * home into a gzip'd tar: chunks out are `{ type: "data", data }` (base64),
	 * then `{ type: "end", bytes }` or `{ type: "error", message }`; chunks in
	 * are `{ type: "ack", n }`. `import` is the other end: it takes the data
	 * chunks and `{ type: "end" }`, and answers `ack`, then `done` or `error`.
	 */
	"workspace.export": z.object({ workspaceId: z.string() }),
	"workspace.import": z.object({ workspaceId: z.string() }),
} as const;

export type RunnerStream = keyof typeof runnerStreams;

export const PtyClientChunk = z.discriminatedUnion("type", [
	z.object({ type: z.literal("input"), data: z.string() }),
	z.object({ type: z.literal("resize"), cols: z.number().int(), rows: z.number().int() }),
]);
export const PtyServerChunk = z.discriminatedUnion("type", [
	/** Base64 so multi-byte sequences split across reads survive transport. */
	z.object({ type: z.literal("output"), data: z.string() }),
	z.object({ type: z.literal("system"), message: z.string() }),
]);
export type PtyClientChunk = z.infer<typeof PtyClientChunk>;
export type PtyServerChunk = z.infer<typeof PtyServerChunk>;
