import type { WorkspaceAppsDomain } from "@yard/shared/contract";
import { type DbCredentials, type HostingState, sealedToken } from "@yard/shared/protocol";
import { sealedAad } from "@yard/shared/vault";
import type { appEnvironment, container, containerRepo, hostedInstance, repo, runner, workspace } from "../../../db/schema/index.ts";
import type { RunnerSecret, SealedForRunner } from "../../vault.ts";
import type { MergedApp } from "../resolve.ts";

/** Types, constants and pure helpers of the apps lifecycle (`../lifecycle.ts`). */

export type ContainerRow = typeof container.$inferSelect;
export type WorkspaceRow = typeof workspace.$inferSelect;
export type RunnerRow = typeof runner.$inferSelect;
export type InstanceRow = typeof hostedInstance.$inferSelect;
type RepoRow = typeof repo.$inferSelect;
export type EnvironmentRow = typeof appEnvironment.$inferSelect;

/** A ticket is exchanged for a cookie within this long; the cookie then lasts `SESSION_MS`. */
export const TICKET_MS = 5 * 60_000;
export const SESSION_MS = 12 * 3600_000;
export const SOURCE_TIMEOUT_MS = 10 * 60_000;
/** A hosting runner answers a start once it has fetched and checked the source (`not_on_branch`), before building. */
export const START_TIMEOUT_MS = 5 * 60_000;


export interface AppTarget {
	repo: string;
	name: string;
}

/**
 * Whose apps: a project's (its preview, from its worktree), the workspace's own (from its copy of each repository), or
 * one of the workspace's environments (the same apps, from a branch of that copy chosen per repository).
 */
export type AppsOwner = ContainerRow | { workspace: WorkspaceRow; environment?: EnvironmentRow | null };
export const ownWorkspace = (o: AppsOwner): WorkspaceRow | null => ("workspace" in o ? o.workspace : null);
export const ownEnvironment = (o: AppsOwner): EnvironmentRow | null => ("workspace" in o ? (o.environment ?? null) : null);

/** What a workspace's apps are served under: the domain in use, the edge, and what it can choose among. */
export interface Addressing {
	/** The hosting runner's verified domain the addresses are under; null: none (or the edge alone was chosen). */
	domain: string | null;
	/** The public edge's domain when names on it are given out. */
	edge: string | null;
	/** What the Apps page marks as chosen: the stored choice while on offer, else the default. */
	current: string | null;
	options: WorkspaceAppsDomain[];
}

export interface ProjectContext {
	/** The project, or null for the workspace's own apps and an environment's. */
	row: ContainerRow | null;
	/** The environment, or null for a project's apps and the workspace's own. */
	environment: EnvironmentRow | null;
	/** An environment's branch per repository id; a repository not in it runs its base branch. */
	branches: Map<string, string>;
	/** What instances, volumes, the network and credentials are keyed by: the project's id, the environment's, or the workspace's. */
	key: string;
	ws: WorkspaceRow;
	repos: { repo: RepoRow; link: typeof containerRepo.$inferSelect | null }[];
	merged: MergedApp[];
	hidden: { repoId: string; name: string; by: "org" | "workspace" | "project" }[];
	instances: InstanceRow[];
	/** The runner the apps run on, and what it serves under: its usable domain, the public edge. */
	host: RunnerRow | null;
	domain: string | null;
	edge: { domain: string; https: boolean } | null;
	/** Every domain on offer for these apps (the runner's usable ones and the edge's), so a dev server can allow them all. */
	domains: string[];
	/** Edge labels of this project's apps, by `labelKey`. */
	labels: Map<string, string>;
	orgSlug: string;
}

/** A database's credentials as the API knows them: the user and database name, and the secret (sealed, or legacy plain JSON). */
export interface AppDbCredentials {
	/** Its key in a request's `sealed` (`db:<credId>`). */
	key: string;
	user: string;
	database: string;
	secret: RunnerSecret;
}

export const forRunnerRow = (row: { id: string; scope: "user" | "org"; ownerId: string; envelope: string }): SealedForRunner => ({ sealed: row.envelope, aad: sealedAad(row.scope, row.ownerId, row.id) });

/** A database's credentials in a sibling's env: plain, or with the password as a token the runner fills in. */
export function dbForEnv(creds: AppDbCredentials | null, sealedOut: Record<string, SealedForRunner>): DbCredentials | null {
	if (!creds) return null;
	if (creds.secret.plain !== undefined) return JSON.parse(creds.secret.plain) as DbCredentials;
	sealedOut[creds.key] = creds.secret.sealed;
	return { user: creds.user, password: sealedToken(creds.key, "password"), database: creds.database };
}

/** A database's own credentials in a runner call: `db` from before the vault, else `sealedDb`. */
export function dbParams(creds: AppDbCredentials | null): { db: DbCredentials | null; sealedDb: SealedForRunner | null } {
	if (!creds) return { db: null, sealedDb: null };
	if (creds.secret.plain !== undefined) return { db: JSON.parse(creds.secret.plain) as DbCredentials, sealedDb: null };
	return { db: null, sealedDb: creds.secret.sealed };
}

/**
 * Why a runner with hosting on cannot run apps right now, from what it reported last (`hosting.state`), or null. Docker
 * missing and a proxy that did not start are two different things to fix, so each is said with the runner's own
 * reason instead of both as "no Docker".
 */
export function hostingProblem(name: string, state: Pick<HostingState, "docker" | "dockerReason" | "proxy" | "lastError"> | null, capabilityDocker: boolean): string | null {
	if (!(state?.docker ?? capabilityDocker)) {
		const why = state?.dockerReason ? `: ${state.dockerReason.replace(/[.\s]+$/, "")}` : "";
		return `The computer ${name} cannot run apps: Docker is not available on it${why} (yard server hosting doctor).`;
	}
	if (state?.proxy === "down" && state.lastError) return `Hosting on the computer ${name} could not start: ${state.lastError.replace(/[.\s]+$/, "")}. The computer retries by itself (yard server hosting doctor).`;
	return null;
}

/** Where an instance belongs: a project (`containerId`) of a workspace, or the workspace itself. */
export interface Place {
	containerId: string | null;
	workspaceId: string | null;
	environmentId: string | null;
	repo: string;
	name: string;
}

export const labelKey = (repoId: string, app: string, port: string) => `${repoId}\u0000${app}\u0000${port}`;
const LABEL_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
/** The random part of a `link` port's address: 10 of 32 characters, about 50 bits. */
export const LINK_LABEL_CHARS = 10;
export const randomLabelPart = (n = 8) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => LABEL_ALPHABET[b % LABEL_ALPHABET.length]).join("");

export const b64u = (buf: Buffer) => buf.toString("base64url");
