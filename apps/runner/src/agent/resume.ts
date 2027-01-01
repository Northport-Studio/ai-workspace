/**
 * The target half of moving a live run (DM34, W46): `run.restore`, after `run.unpack` put the source's archive at
 * `.yard/run/moves/<moveId>.tgz`. In the workspace's box, as its user:
 *
 * - each checkout is put on the branch and commit it had: an existing checkout must have nothing uncommitted (it is
 *   switched, never overwritten); a missing one is added as a worktree of the repository's clone here, or cloned from
 *   the bundle when this machine has no clone;
 * - the work in progress is put back into its working tree, uncommitted again (the index is the commit's, so changes
 *   show as unstaged and new files as untracked, as they were for the agent);
 * - the chat's session folder is unpacked, so the next turn resumes the CLI session.
 *
 * The archive is removed once it has been used.
 */
import type { RunMoveCheckout } from "@yard/shared/protocol";
import { type BoxDriver, type BoxSpec, runInBox } from "../box/driver.ts";
import { firstLine, moveArchive, moveStage } from "./checkpoint.ts";

const RESUME = `set -eu
ref=$1 archive=$2 stage=$3 session=$4; shift 4
[ -f "$archive" ] || { echo "the run's checkpoint has not arrived on this computer" >&2; exit 3; }
rm -rf "$stage"; mkdir -p "$stage"
tar -xzf "$archive" -C "$stage"
while [ $# -ge 6 ]; do
	repo=$1 dir=$2 primary=$3 branch=$4 head=$5 wip=$6; shift 6
	b="$stage/repos/$repo.bundle"
	[ -f "$b" ] || { echo "$repo is missing from the checkpoint" >&2; exit 4; }
	made=0
	if [ -e "$dir/.git" ]; then
		if [ -n "$(git -C "$dir" status --porcelain)" ]; then echo "$repo has uncommitted changes on this computer" >&2; exit 5; fi
		git -C "$dir" fetch -q "$b" "+$ref:$ref"
		if [ -n "$branch" ]; then git -C "$dir" checkout -q -B "$branch" "$head"; else git -C "$dir" checkout -q --detach "$head"; fi
	elif [ -e "$primary/.git" ]; then
		git -C "$primary" fetch -q "$b" "+$ref:$ref"
		mkdir -p "$(dirname "$dir")"
		if [ -n "$branch" ]; then git -C "$primary" worktree add -q -B "$branch" "$dir" "$head"; else git -C "$primary" worktree add -q --detach "$dir" "$head"; fi
		made=1
	else
		mkdir -p "$(dirname "$dir")"
		git clone -q -n "$b" "$dir"
		git -C "$dir" fetch -q "$b" "+$ref:$ref"
		if [ -n "$branch" ]; then git -C "$dir" checkout -q -B "$branch" "$head"; else git -C "$dir" checkout -q --detach "$head"; fi
		made=1
	fi
	git -C "$dir" read-tree -u --reset "$wip"
	git -C "$dir" reset -q "$head"
	printf 'repo\\t%s\\t%s\\n' "$repo" "$made"
done
if [ -d "$stage/session" ]; then mkdir -p "$session"; cp -a "$stage/session/." "$session/"; printf 'session\\n'; fi
rm -rf "$stage" "$archive"
`;

export interface ResumeInput {
	moveId: string;
	ref: string;
	/** What the checkpoint returned, each with its host directories here: the checkout and the repository's clone. */
	checkouts: (RunMoveCheckout & { dir: string; primary: string })[];
	sessionDir: string;
}

export interface ResumeResult {
	restored: { repo: string; made: boolean }[];
	session: boolean;
}

export async function resumeRun(driver: BoxDriver, spec: BoxSpec, home: string, input: ResumeInput): Promise<ResumeResult> {
	const box = (p: string) => driver.boxPath(spec, p);
	const argv = ["sh", "-c", RESUME, "sh", input.ref, box(moveArchive(home, input.moveId)), box(moveStage(home, input.moveId)), box(input.sessionDir)];
	for (const c of input.checkouts) argv.push(c.repo, box(c.dir), box(c.primary), c.branch ?? "", c.head, c.wip);
	const res = await runInBox(driver, spec, argv, { timeoutMs: 30 * 60_000, maxBytes: 1024 * 1024 });
	if (res.code !== 0) throw new Error(`resume failed: ${firstLine(res.stderr) || `exit ${res.code}`}`);
	const out: ResumeResult = { restored: [], session: false };
	for (const line of res.stdout.split("\n")) {
		const [kind, ...f] = line.split("\t");
		if (kind === "repo" && f.length === 2) out.restored.push({ repo: f[0]!, made: f[1] === "1" });
		else if (kind === "session") out.session = true;
	}
	return out;
}
