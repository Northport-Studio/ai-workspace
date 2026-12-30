/**
 * The source half of moving a live run to another machine (DM34, W46): `run.checkpoint`. The agent is stopped first
 * (the API pauses the turn). Everything runs in the workspace's box, as its user: the runner never follows a path in
 * the home itself.
 *
 * Each checkout's work in progress (changes, staged or not, and untracked files; never ignored ones) becomes a commit
 * on its HEAD, written through a copy of the index, so the working tree, the index and the branch stay exactly as they
 * were: the run can carry on here if the move is cancelled. The commit goes to the run's `refs/yard/wip/<item>/<run>`
 * and, with the branch, into a git bundle. The chat's CLI session folder goes along, and everything is packed into one
 * archive, `.yard/run/moves/<moveId>.tgz` (never synced, never in history), for `run.pack` to stream out.
 */
import { join } from "node:path";
import type { RunMoveCheckout } from "@yard/shared/protocol";
import { type BoxDriver, type BoxSpec, runInBox } from "../box/driver.ts";

/** Where a move's archive and staging live in a home. `.yard/run/` is left out of history and sync. */
export const MOVES_DIR = join(".yard", "run", "moves");
export const moveArchive = (home: string, moveId: string) => join(home, MOVES_DIR, `${moveId}.tgz`);
export const moveStage = (home: string, moveId: string) => join(home, MOVES_DIR, moveId);

const CHECKPOINT = `set -eu
ref=$1 stage=$2 archive=$3 session=$4; shift 4
rm -rf "$stage"; mkdir -p "$stage/repos"
while [ $# -ge 2 ]; do
	repo=$1 dir=$2; shift 2
	if [ ! -e "$dir/.git" ] || ! git -C "$dir" rev-parse -q --verify HEAD >/dev/null 2>&1; then printf 'skip\\t%s\\n' "$repo"; continue; fi
	(
		cd "$dir"
		head=$(git rev-parse HEAD)
		branch=$(git symbolic-ref -q --short HEAD || true)
		idx="$stage/index-$repo"
		index=$(git rev-parse --git-path index)
		if [ -f "$index" ]; then cp "$index" "$idx"; fi
		GIT_INDEX_FILE="$idx" git add -A
		tree=$(GIT_INDEX_FILE="$idx" git write-tree)
		rm -f "$idx"
		wip=$(git -c user.name=Yard -c user.email=yard@localhost commit-tree "$tree" -p "$head" -m "Yard: work in progress of a run moving to another computer")
		git update-ref "$ref" "$wip"
		dirty=0
		[ "$tree" = "$(git rev-parse "$head^{tree}")" ] || dirty=1
		if [ -n "$branch" ]; then git bundle create -q "$stage/repos/$repo.bundle" "$ref" "refs/heads/$branch"
		else git bundle create -q "$stage/repos/$repo.bundle" "$ref"; fi
		printf 'repo\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$repo" "$branch" "$head" "$wip" "$dirty"
	)
done
if [ -d "$session" ]; then mkdir -p "$stage/session"; cp -a "$session/." "$stage/session/"; printf 'session\\n'; fi
mkdir -p "$(dirname "$archive")"
tar -czf "$archive.part" -C "$stage" .
mv -f "$archive.part" "$archive"
rm -rf "$stage"
printf 'bytes\\t%s\\n' "$(wc -c < "$archive" | tr -d ' ')"
`;

export interface CheckpointInput {
	moveId: string;
	ref: string;
	/** Each checkout, by repository slug, at its host directory. One without a commit yet is left out. */
	checkouts: { repo: string; dir: string }[];
	/** The chat's session folder on the host (`<userhome>/.yard/agent-sessions/<chatId>`); may not exist. */
	sessionDir: string;
}

export interface CheckpointResult {
	checkouts: RunMoveCheckout[];
	session: boolean;
	bytes: number;
}

/** Commits the work in progress and packs it with the session. Throws with git's or tar's first line when it fails. */
export async function checkpointRun(driver: BoxDriver, spec: BoxSpec, home: string, input: CheckpointInput): Promise<CheckpointResult> {
	const box = (p: string) => driver.boxPath(spec, p);
	const argv = ["sh", "-c", CHECKPOINT, "sh", input.ref, box(moveStage(home, input.moveId)), box(moveArchive(home, input.moveId)), box(input.sessionDir)];
	for (const c of input.checkouts) argv.push(c.repo, box(c.dir));
	const res = await runInBox(driver, spec, argv, { timeoutMs: 30 * 60_000, maxBytes: 1024 * 1024 });
	if (res.code !== 0) throw new Error(`checkpoint failed: ${firstLine(res.stderr) || `exit ${res.code}`}`);
	return parseCheckpoint(res.stdout);
}

export function parseCheckpoint(stdout: string): CheckpointResult {
	const out: CheckpointResult = { checkouts: [], session: false, bytes: 0 };
	for (const line of stdout.split("\n")) {
		const [kind, ...f] = line.split("\t");
		if (kind === "repo" && f.length === 5) out.checkouts.push({ repo: f[0]!, branch: f[1] || null, head: f[2]!, wip: f[3]!, dirty: f[4] === "1" });
		else if (kind === "session") out.session = true;
		else if (kind === "bytes") out.bytes = Number(f[0]) || 0;
	}
	return out;
}

/** Drops a move's archive and staging. */
export async function discardMove(driver: BoxDriver, spec: BoxSpec, home: string, moveId: string): Promise<void> {
	await runInBox(driver, spec, ["rm", "-rf", driver.boxPath(spec, moveStage(home, moveId)), driver.boxPath(spec, moveArchive(home, moveId))], { timeoutMs: 60_000 });
}

/** `cat`s the archive, for `run.pack`. */
export const packArgs = (driver: BoxDriver, spec: BoxSpec, home: string, moveId: string) => ["cat", driver.boxPath(spec, moveArchive(home, moveId))];
/** Writes stdin to the archive, for `run.unpack` (through a part file, so a cut-off transfer never looks complete). */
export const unpackArgs = (driver: BoxDriver, spec: BoxSpec, home: string, moveId: string) => [
	"sh",
	"-c",
	'set -e; mkdir -p "$(dirname "$1")"; cat > "$1.part"; mv -f "$1.part" "$1"',
	"sh",
	driver.boxPath(spec, moveArchive(home, moveId)),
];

export const firstLine = (text: string) =>
	text
		.trim()
		.split("\n")
		.find((l) => l.trim())
		?.slice(0, 300) ?? "";
