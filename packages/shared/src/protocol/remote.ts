/**
 * Remote runs on the runner link (docs/runner.md → Remote runs): a project's command run on another runner of its org.
 * The API packs the project's worktrees on the workspace's runner (`container.sourceArchive`), hands the target runner
 * signed URLs for them and for the output (`remote.run`), follows it by its events, and has the workspace's runner
 * unpack the output into the project (`container.remoteArtifacts`).
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";
import { Need, RemoteRunChoice, RemoteRunPreview, RemoteRunState } from "../needs.ts";

const Ok = z.object({ ok: z.literal(true) });
const RunId = z.string().regex(/^rrn_[A-Za-z0-9_-]{4,60}$/, "a remote run id");
const RepoName = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,99}$/, "a repository slug");

export const RemoteRunParams = z.object({
	runId: RunId,
	need: Need,
	/** Run with `bash -lc` in the run's directory, each repository under its slug; empty for a probe. */
	command: z.string().max(4096),
	timeoutMs: z.number().int().min(1000).max(120 * 60_000),
	/** The project's worktrees, packed: signed GETs, with the tree sha each was packed from. */
	sources: z.array(z.object({ repo: RepoName, url: z.string().max(4096), sha: z.string().regex(/^[0-9a-f]{40,64}$/) })).max(20),
	/** Signed PUT for what the command left in `$YARD_OUT` (a tar.gz). */
	outputUrl: z.string().max(4096),
	maxOutputBytes: z.number().int().positive(),
	/** A probe (`Run probe` on the card): no source and no command; the runner checks the OS and takes a screenshot. */
	probe: z.boolean().default(false),
	/** Who let it run, and how (the permission prompt): said in the run's log. Left out by APIs from before it. */
	approval: z.object({ by: z.string().max(120).nullable(), choice: RemoteRunChoice.exclude(["deny"]), via: z.enum(["web", "inbox", "desktop", "standing"]) }).optional(),
});
export type RemoteRunParams = z.infer<typeof RemoteRunParams>;

/** A remote agent session's id: its folder's name on the computer it runs on (`sessions/<id>`). */
export const RemoteSessionId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "a session id");
/** The first runner version that runs remote agent sessions (`session` on `agent.turn`). */
export const REMOTE_SESSION_RUNNER_VERSION = "0.62.0";

/** `session` of an `agent.turn` (plan 20): the folder the turn works in on this computer, and what goes into it first. */
export const RemoteSessionParams = z.object({
	id: RemoteSessionId,
	/** The project's worktrees, packed as for a remote run: unpacked into the folder when the session makes it. */
	sources: z.array(z.object({ repo: RepoName, url: z.string().max(4096), sha: z.string().regex(/^[0-9a-f]{40,64}$/) })).max(20),
	/** Ask for a GPU or KVM in the box, as a remote run's need does. */
	gpu: z.boolean().optional(),
	kvm: z.boolean().optional(),
});
export type RemoteSessionParams = z.infer<typeof RemoteSessionParams>;

export const RemoteLogLine = z.object({ stream: z.enum(["out", "err", "yard"]), text: z.string().max(4000) });
export type RemoteLogLine = z.infer<typeof RemoteLogLine>;

export const RemoteRunStatus = z.object({
	runId: RunId,
	state: RemoteRunState,
	exitCode: z.number().int().nullable(),
	error: z.string().max(2000).nullable(),
	/** The packed output's size once it was uploaded; null when there was none. */
	outputBytes: z.number().int().nullable(),
});
export type RemoteRunStatus = z.infer<typeof RemoteRunStatus>;

export const RemoteArtifact = z.object({ path: z.string().max(1000), size: z.number().int() });
export type RemoteArtifact = z.infer<typeof RemoteArtifact>;

/** Methods the API calls on runners for remote runs. */
export const remoteMethods = {
	/** On the target runner: starts the run and answers once it is under way; it ends with a `remote.status` event. */
	"remote.run": defineMethod(RemoteRunParams, z.object({ accepted: z.literal(true) })),
	/** Stops a run (its command is killed; the status event says `cancelled`). Ok for a run that is not there. */
	"remote.cancel": defineMethod(z.object({ runId: RunId }), Ok),
	/**
	 * On the target runner, before anything is sent there (since 0.76.0): a run waits for permission. The desktop app
	 * on that computer shows the prompt; the owner's answer comes back as a `remote.decision` event. Nothing runs
	 * from this call: `remote.run` still follows once someone says yes.
	 */
	"remote.ask": defineMethod(z.object({ preview: RemoteRunPreview }), z.object({ shown: z.boolean() })),
	/** The run was answered elsewhere, or cancelled: the prompt on this computer goes away. Ok for one it never showed. */
	"remote.settled": defineMethod(z.object({ runId: RunId }), Ok),
	/**
	 * On the workspace's runner: fetches a run's output and unpacks its regular files into the project's
	 * `.yard/remote/<runId>/` through the path jail, copying PNGs to `.yard/screenshots/remote-<runId>-<name>.png`.
	 */
	"container.remoteArtifacts": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), runId: RunId, url: z.string().max(4096), maxBytes: z.number().int().positive() }),
		z.object({ files: z.array(RemoteArtifact), screenshots: z.array(z.string()) }),
	),
} as const;

/** Events a target runner sends while a run goes. */
export const remoteEvents = {
	"remote.log": z.object({ runId: RunId, lines: z.array(RemoteLogLine).max(500) }),
	"remote.status": RemoteRunStatus,
	/** The owner answered a `remote.ask` on this computer (the desktop app). The API applies it as the runner's owner. */
	"remote.decision": z.object({ runId: RunId, choice: RemoteRunChoice }),
} as const;
