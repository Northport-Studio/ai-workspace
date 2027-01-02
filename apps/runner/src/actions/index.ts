import { formatDuration } from "@yard/shared";
import type { ActionOutputFile, ActionStepEvent } from "@yard/shared/contract";
import type { MethodResult, runnerMethods } from "@yard/shared/protocol";
import type { z } from "zod";
import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { assertUnderRoot } from "../fs/jail.ts";
import { runtimePath } from "../fs/layout.ts";
import { safeMkdir, safeRemove, safeWrite } from "../fs/safe.ts";
import { redact, unredact } from "../log.ts";
import { RpcError } from "../rpc.ts";

/**
 * Actions on a runner (docs/public/features/actions.md). Everything runs **inside the workspace's box** as the
 * workspace user: git on the `actions/` repository, the run folders and the steps' scripts. This process only
 * validates paths (the path jail) and writes the files of a save through `safe.ts`.
 *
 * Layout in the workspace home:
 * - `actions/` the git repository, one folder per action; its work tree shows the actions branch.
 * - `files/` folders actions share.
 * - `.yard/toolbox/` programs the toolbox's install scripts put there (`bin/` is on every step's PATH).
 * - `.yard/action-runs/<run>/` a run: `action/` (the version's files), `inputs/`, `inputs.json`, `home/`.
 * - `.yard/action-state/<slug>/<step>/` folders a step keeps between runs (a sign-in).
 */

type Methods = typeof runnerMethods;
type Params<M extends keyof Methods> = z.output<Methods[M]["params"]>;
type Result<M extends keyof Methods> = MethodResult<Methods, M>;

export interface ActionsBox {
	spec: BoxSpec;
	/** The workspace home on this machine. */
	home: string;
}

export interface ActionsDeps {
	driver: BoxDriver;
	box(workspaceId: string): Promise<ActionsBox>;
	/** Opens sealed values (the vault); only for the step that needs them. */
	open(sealed: Params<"actions.step">["sealedEnv"]): Promise<Record<string, string>>;
	emit(payload: { workspaceId: string; runId: string; stepId: string; waiting: boolean; label: string | null; event: ActionStepEvent | null }): void;
}

/** What a script step runs, in its own process group: a file of the action (by its extension), or a command line. */
const STEP_BODY = `unset KEEP STEP_BODY
F="$YARD_ACTION_DIR/$RUNCMD"
if [ -f "$F" ]; then
  case "$F" in
    *.py) exec python3 "$F" "$YARD_INPUTS" ;;
    *.sh) exec bash "$F" "$YARD_INPUTS" ;;
    *.js|*.mjs) exec node "$F" "$YARD_INPUTS" ;;
    *.ts) exec bun "$F" "$YARD_INPUTS" ;;
    *) chmod +x "$F" 2>/dev/null; exec "$F" "$YARD_INPUTS" ;;
  esac
fi
exec bash -c "$RUNCMD"`;

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const MAX_LOG = 256 * 1024;
const MAX_READ = 2 * 1024 * 1024;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const REF = /^[A-Za-z0-9._\-/]{1,200}$/;
const SLUG = /^[a-z][a-z0-9-]{0,63}$/;

/** A relative path with nothing that climbs out or starts at the root. */
export function cleanRel(path: string, what = "path"): string {
	const p = path.replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/\/+$/, "");
	if (!p || p.startsWith("/") || p.includes("\0") || p.split("/").some((part) => part === ".." || part === "")) throw new RpcError("invalid_path", `${what} must be a relative path inside the workspace: ${path}`);
	return p;
}

const checkRef = (ref: string) => {
	if (!REF.test(ref) || ref.includes("..") || ref.startsWith("-")) throw new RpcError("invalid_params", `not a branch or commit: ${ref}`);
	return ref;
};
const checkSlug = (slug: string) => {
	if (!SLUG.test(slug)) throw new RpcError("invalid_params", `not an action slug: ${slug}`);
	return slug;
};

/** Env lines for the wrapper's stdin: values travel there, never on a command line the host can list. */
export function envLines(env: Record<string, string>): string {
	let out = "";
	for (const [k, v] of Object.entries(env)) {
		if (!NAME.test(k)) throw new RpcError("invalid_params", `not a variable name: ${k}`);
		out += `${k} ${Buffer.from(v).toString("base64")}\n`;
	}
	return `${out}\n`;
}

/** Reads the env lines and exports them; then runs the rest of the script. */
export const READ_ENV = `while IFS=' ' read -r __n __v; do [ -z "$__n" ] && break; export "$__n=$(printf %s "$__v" | base64 -d)"; done`;

interface ShResult {
	code: number;
	stdout: string;
	stderr: string;
}

/** Secrets of steps in flight, counted: two steps sharing a value must not unmask it when the first ends. */
const inFlight = new Map<string, number>();
export function hold(values: string[]): () => void {
	const real = values.filter((v) => v.length >= 4);
	for (const v of real) {
		inFlight.set(v, (inFlight.get(v) ?? 0) + 1);
		redact(v);
	}
	return () => {
		for (const v of real) {
			const n = (inFlight.get(v) ?? 1) - 1;
			if (n > 0) inFlight.set(v, n);
			else {
				inFlight.delete(v);
				unredact(v);
			}
		}
	};
}

/** Every secret value in `text` replaced by `••••`. Longest first, so a value inside another is masked whole. */
export function maskSecrets(text: string, values: string[]): string {
	let out = text;
	for (const v of [...values].filter((x) => x.length >= 4).sort((a, b) => b.length - a.length)) out = out.split(v).join("••••");
	return out;
}

export class ActionsHost {
	private readonly running = new Map<string, { kill(): void }>();

	/** Ends a step's process group (TERM, then KILL): killing a `docker exec` client does not reach the box. */
	private async killGroup(box: ActionsBox, run: string, stepId: string): Promise<void> {
		await this.sh(box, `p=$(cat "$YH/$RUN/.pid-$STEP" 2>/dev/null || true)\n[ -n "$p" ] || exit 0\nkill -TERM -- -"$p" 2>/dev/null || true\nsleep 2\nkill -KILL -- -"$p" 2>/dev/null || true`, { RUN: run, STEP: stepId }, 15_000).catch(() => undefined);
	}

	constructor(private readonly deps: ActionsDeps) {}

	private boxHome(box: ActionsBox): string {
		return this.deps.driver.boxPath(box.spec, box.home);
	}

	/** Runs a bash script in the box with `env` (from stdin) and the workspace home as `$YH`. */
	private async sh(box: ActionsBox, script: string, env: Record<string, string> = {}, timeoutMs = 120_000, input = ""): Promise<ShResult> {
		const full = `set -e\n${READ_ENV}\n${script}`;
		const handle = this.deps.driver.exec(box.spec, ["bash", "-c", full], { stdin: envLines({ YH: this.boxHome(box), ...env }) + input, cwd: box.spec.home });
		const timer = setTimeout(() => handle.kill(), timeoutMs);
		try {
			const [stdout, stderr, code] = await Promise.all([new Response(handle.stdout).text(), new Response(handle.stderr).text(), handle.exited]);
			return { code, stdout, stderr };
		} finally {
			clearTimeout(timer);
		}
	}

	private async ok(box: ActionsBox, script: string, env: Record<string, string> = {}, what = "git"): Promise<string> {
		const r = await this.sh(box, script, env);
		if (r.code !== 0) throw new RpcError("action_git", `${what} failed: ${(r.stderr || r.stdout).trim().slice(-800)}`);
		return r.stdout;
	}

	/** The `actions/` repository exists, with `branch` as its first branch. */
	private async ensureRepo(box: ActionsBox, branch: string): Promise<void> {
		await this.ok(
			box,
			`mkdir -p "$YH/actions" "$YH/files"
cd "$YH/actions"
if [ ! -d .git ]; then
  git init -q -b "$BR"
  git -c user.name=Yard -c user.email=actions@yard.invalid commit -q --allow-empty -m "Actions of this workspace"
fi`,
			{ BR: checkRef(branch) },
			"setting up actions/",
		);
	}

	/** Git operations on `actions/`, all as plumbing: the work tree only ever shows the actions branch. */
	async git(p: Params<"actions.git">): Promise<Result<"actions.git">> {
		const box = await this.deps.box(p.workspaceId);
		const op = p.op;
		await this.ensureRepo(box, p.mainBranch);
		const G = `cd "$YH/actions"`;
		switch (op.op) {
			case "head": {
				const out = await this.sh(box, `${G}\ngit rev-parse -q --verify "refs/heads/$BR^{commit}" || true`, { BR: checkRef(op.branch) });
				return { op: "head", sha: out.stdout.trim() || null };
			}
			case "list": {
				const out = await this.ok(box, `${G}\ngit ls-tree -r -l "$REF" -- "$SLUG/"`, { REF: checkRef(op.ref), SLUG: checkSlug(op.slug) });
				const files = out
					.split("\n")
					.filter(Boolean)
					.map((line) => {
						const m = /^\S+ blob \S+\s+(\d+|-)\t(.*)$/.exec(line);
						return m ? { path: m[2]!.slice(op.slug.length + 1), size: Number(m[1]) || 0 } : null;
					})
					.filter((f): f is { path: string; size: number } => !!f);
				return { op: "list", files };
			}
			case "read": {
				const rel = cleanRel(op.path);
				const out = await this.sh(box, `${G}\nsize=$(git cat-file -s "$REF:$SLUG/$P" 2>/dev/null || echo -1)\n[ "$size" -ge 0 ] || exit 3\n[ "$size" -le ${MAX_READ} ] || exit 4\ngit cat-file blob "$REF:$SLUG/$P"`, { REF: checkRef(op.ref), SLUG: checkSlug(op.slug), P: rel });
				if (out.code === 3) return { op: "read", content: null };
				if (out.code === 4) throw new RpcError("too_large", `${rel} is larger than 2 MB`);
				if (out.code !== 0) throw new RpcError("action_git", out.stderr.trim().slice(-500));
				return { op: "read", content: out.stdout };
			}
			case "diff": {
				const env = { BASE: op.base ? checkRef(op.base) : EMPTY_TREE, HEAD: checkRef(op.head), SLUG: checkSlug(op.slug) };
				const [numstat, patch] = await Promise.all([this.ok(box, `${G}\ngit diff --numstat "$BASE" "$HEAD" -- "$SLUG/"`, env), this.ok(box, `${G}\ngit diff "$BASE" "$HEAD" -- "$SLUG/" | head -c 1000000`, env)]);
				return { op: "diff", files: parseNumstat(numstat, op.slug), patch };
			}
			case "snapshot": {
				const slug = checkSlug(op.slug);
				let src: string;
				let tmp: string | null = null;
				if (op.from) {
					// A folder an agent edited: it must sit inside the workspace home, symlinks included.
					const rel = this.relInHome(box, op.from);
					assertUnderRoot(box.home, rel);
					src = rel;
				} else {
					// A save from the browser: the base's files, then these writes, in a folder of our own.
					tmp = runtimePath(box.home, "action-tmp", p.requestId);
					safeMkdir(box.home, tmp);
					const base = op.base ? checkRef(op.base) : null;
					if (base) await this.ok(box, `${G}\nif git cat-file -e "$BASE:$SLUG" 2>/dev/null; then git archive "$BASE" "$SLUG" | tar -x -C "$YH/$TMP" --strip-components=1; fi`, { BASE: base, SLUG: slug, TMP: tmp });
					for (const w of op.writes ?? []) {
						const rel = cleanRel(w.path);
						if (w.content === null) safeRemove(box.home, `${tmp}/${rel}`);
						else safeWrite(box.home, `${tmp}/${rel}`, w.content, 0o664);
					}
					src = tmp;
				}
				try {
					const out = await this.ok(
						box,
						`${G}
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
base=""
[ -n "$BASE" ] && base=$(git rev-parse -q --verify "$BASE^{commit}" || true)
sub=$(cd "$YH/$SRCDIR" && GIT_INDEX_FILE="$T/sub" git --git-dir="$YH/actions/.git" --work-tree=. add -A . >/dev/null && GIT_INDEX_FILE="$T/sub" git --git-dir="$YH/actions/.git" write-tree)
export GIT_INDEX_FILE="$T/idx"
if [ -n "$base" ]; then git read-tree "$base"; git rm -r --cached -q --ignore-unmatch -- "$SLUG" >/dev/null; else git read-tree --empty; fi
git read-tree --prefix="$SLUG/" "$sub"
tree=$(git write-tree)
parent=$(git rev-parse -q --verify "refs/heads/$BR^{commit}" || true)
[ -z "$parent" ] && parent="$base"
if [ -n "$parent" ] && [ "$(git rev-parse "$parent^{tree}")" = "$tree" ]; then echo "$parent"; exit 0; fi
c=$(printf '%s\\n' "$MSG" | git -c user.name="$AN" -c user.email="$AE" commit-tree "$tree" \${parent:+-p "$parent"})
git update-ref "refs/heads/$BR" "$c"
echo "$c"`,
						{ SRCDIR: src, SLUG: slug, BASE: op.base ? checkRef(op.base) : "", BR: checkRef(op.branch), MSG: op.message.slice(0, 500), AN: op.author.name.slice(0, 100), AE: op.author.email.slice(0, 200) },
						"saving the action",
					);
					const sha = out.trim().split("\n").pop()!;
					return { op: "snapshot", sha };
				} finally {
					if (tmp) await this.sh(box, `rm -rf "$YH/$TMP"`, { TMP: tmp }).catch(() => undefined);
				}
			}
			case "apply": {
				// The proposal's folder replaces the action's folder on the actions branch: what was reviewed is what lands.
				const out = await this.ok(
					box,
					`${G}
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
main=$(git rev-parse "refs/heads/$MAIN^{commit}")
# A ref that is not a commit (the empty tree) removes the action's folder.
src=$(git rev-parse -q --verify "$SRC^{commit}" || true)
export GIT_INDEX_FILE="$T/idx"
git read-tree "$main"
git rm -r --cached -q --ignore-unmatch -- "$SLUG" >/dev/null
if [ -n "$src" ] && git cat-file -e "$src:$SLUG" 2>/dev/null; then git read-tree --prefix="$SLUG/" "$src:$SLUG"; fi
tree=$(git write-tree)
if [ "$(git rev-parse "$main^{tree}")" = "$tree" ]; then echo "$main"; exit 0; fi
parents="-p $main"
[ -n "$src" ] && [ "$src" != "$main" ] && parents="$parents -p $src"
c=$(printf '%s\\n' "$MSG" | git -c user.name="$AN" -c user.email="$AE" commit-tree "$tree" $parents)
git update-ref "refs/heads/$MAIN" "$c" "$main"
unset GIT_INDEX_FILE
if [ "$(git symbolic-ref -q --short HEAD || true)" = "$MAIN" ]; then git reset -q --hard "$c"; fi
echo "$c"`,
					{ MAIN: checkRef(p.mainBranch), SRC: checkRef(op.ref), SLUG: checkSlug(op.slug), MSG: op.message.slice(0, 500), AN: op.author.name.slice(0, 100), AE: op.author.email.slice(0, 200) },
					"applying the version",
				);
				return { op: "apply", sha: out.trim().split("\n").pop()! };
			}
			case "checkout": {
				// The action's files at a ref, copied to a folder an agent edits (`yard action edit`).
				const rel = this.relInHome(box, op.to);
				assertUnderRoot(box.home, rel);
				await this.ok(box, `${G}\nmkdir -p "$YH/$TO"\nif git cat-file -e "$REF:$SLUG" 2>/dev/null; then git archive "$REF" "$SLUG" | tar -x -C "$YH/$TO" --strip-components=1; fi`, { REF: checkRef(op.ref), SLUG: checkSlug(op.slug), TO: rel }, "copying the action");
				return { op: "checkout", path: rel };
			}
			case "push": {
				const r = await this.sh(box, `${G}\ngit push -q "$URL" "refs/heads/$BR:refs/heads/$BR" 2>&1`, { URL: op.url, BR: checkRef(op.branch) }, 120_000);
				if (r.code !== 0) return { op: "push", ok: false, error: maskSecrets((r.stdout + r.stderr).trim(), [op.url]).slice(-500) };
				return { op: "push", ok: true, error: null };
			}
			case "fetch": {
				const r = await this.sh(box, `${G}\ngit fetch -q "$URL" "+refs/heads/$BR:refs/remotes/origin/$BR" 2>&1 && git rev-parse "refs/remotes/origin/$BR"`, { URL: op.url, BR: checkRef(op.branch) }, 120_000);
				if (r.code !== 0) return { op: "fetch", sha: null, error: maskSecrets((r.stdout + r.stderr).trim(), [op.url]).slice(-500) };
				return { op: "fetch", sha: r.stdout.trim().split("\n").pop() ?? null, error: null };
			}
		}
	}

	/** A path from a box (absolute in the box, or relative to the home) as a path relative to the workspace home. */
	private relInHome(box: ActionsBox, path: string): string {
		const home = this.boxHome(box).replace(/\/+$/, "");
		let p = path;
		if (p.startsWith(`${home}/`)) p = p.slice(home.length + 1);
		else if (p.startsWith(`${box.home.replace(/\/+$/, "")}/`)) p = p.slice(box.home.replace(/\/+$/, "").length + 1);
		return cleanRel(p);
	}

	/** Makes a run's folder: the version's files, the inputs (files copied from the caller), `inputs.json`. */
	async prepare(p: Params<"actions.prepare">): Promise<Result<"actions.prepare">> {
		const box = await this.deps.box(p.workspaceId);
		const run = runtimePath(box.home, "action-runs", checkRef(p.runId));
		await this.ok(
			box,
			`cd "$YH/actions"
rm -rf "$YH/$RUN"
mkdir -p "$YH/$RUN/action" "$YH/$RUN/inputs" "$YH/$RUN/home" "$YH/files"
git archive "$SHA" "$SLUG" | tar -x -C "$YH/$RUN/action" --strip-components=1`,
			{ RUN: run, SHA: checkRef(p.commitSha), SLUG: checkSlug(p.slug) },
			"preparing the run",
		);
		const files: Record<string, string[]> = {};
		for (const [input, paths] of Object.entries(p.files)) {
			if (!NAME.test(input)) throw new RpcError("invalid_params", `not an input name: ${input}`);
			const rels = paths.map((path) => {
				const rel = this.relInHome(box, path);
				assertUnderRoot(box.home, rel);
				return rel;
			});
			const out = await this.sh(
				box,
				`mkdir -p "$YH/$RUN/inputs/$IN"
while IFS= read -r f; do
  [ -n "$f" ] || continue
  if [ -d "$YH/$f" ]; then cp -a -- "$YH/$f/." "$YH/$RUN/inputs/$IN/"; elif [ -f "$YH/$f" ]; then cp -a -- "$YH/$f" "$YH/$RUN/inputs/$IN/"; else echo "missing $f" >&2; exit 5; fi
done
cd "$YH/$RUN/inputs/$IN" && find . -type f | sed 's#^\\./##' | sort`,
				{ RUN: run, IN: input },
				120_000,
				`${rels.join("\n")}\n`,
			);
			if (out.code === 5) throw new RpcError("not_found", `${out.stderr.trim().replace(/^missing /, "")} does not exist`);
			if (out.code !== 0) throw new RpcError("action_run", out.stderr.trim().slice(-500));
			files[input] = out.stdout
				.split("\n")
				.filter(Boolean)
				.map((f) => `${run}/inputs/${input}/${f}`);
		}
		const inputs = { ...p.inputs };
		for (const [k, v] of Object.entries(files)) inputs[k] = v;
		safeWrite(box.home, `${run}/inputs.json`, JSON.stringify(inputs, null, 2), 0o664);
		if (p.fromRunId) {
			// Run again from a step: the earlier run's home, so the files of the steps before are there.
			await this.sh(box, `[ -d "$YH/$FROM/home" ] && cp -a "$YH/$FROM/home/." "$YH/$RUN/home/" || true`, { FROM: runtimePath(box.home, "action-runs", checkRef(p.fromRunId)), RUN: run });
		}
		// Repositories: the primary clone (just fetched by the API) at `ref`, copied into the run (a copy: what a step
		// changes there is the run's own and never reaches the clone).
		const repos: { slug: string; ref: string; sha: string }[] = [];
		for (const r of p.repos ?? []) {
			const slug = cleanRel(r.slug, "repository");
			if (slug.includes("/")) throw new RpcError("invalid_params", `not a repository: ${r.slug}`);
			const out = await this.sh(
				box,
				`cd "$YH/repos/$SLUG" 2>/dev/null || exit 6
sha=$(git rev-parse -q --verify "refs/remotes/origin/$REF^{commit}" || git rev-parse -q --verify "refs/tags/$REF^{commit}" || git rev-parse -q --verify "$REF^{commit}") || exit 7
mkdir -p "$YH/$RUN/repos/$SLUG"
git archive "$sha" | tar -x -C "$YH/$RUN/repos/$SLUG"
echo "$sha"`,
				{ RUN: run, SLUG: slug, REF: checkRef(r.ref) },
				10 * 60_000,
			);
			if (out.code === 6) throw new RpcError("not_found", `The repository ${slug} is not cloned in this workspace.`);
			if (out.code === 7) throw new RpcError("not_found", `${slug} has no branch, tag or commit ${r.ref}.`);
			if (out.code !== 0) throw new RpcError("action_run", `Could not copy ${slug}: ${out.stderr.trim().slice(-400)}`);
			repos.push({ slug, ref: r.ref, sha: out.stdout.trim() });
		}
		return { dir: run, files, repos };
	}

	/**
	 * Runs one script step and resolves when it ends. Output goes to the log (secrets masked, last 256 KB kept). A line
	 * `::yard-wait <label>`, or one matching `wait.match`, makes the step wait for a person outside Yard: it goes on
	 * as soon as the script writes again, and fails after `wait.timeoutMs` of silence. `::yard-event <text>` adds a
	 * line to the step's card; `::yard-summary <text>` sets its summary.
	 */
	async step(p: Params<"actions.step">): Promise<Result<"actions.step">> {
		const box = await this.deps.box(p.workspaceId);
		const run = runtimePath(box.home, "action-runs", checkRef(p.runId));
		const secrets = p.sealedEnv ? await this.deps.open(p.sealedEnv) : {};
		const secretValues = [...Object.values(secrets), ...p.secretNames.map((n) => p.env[n]).filter((v): v is string => !!v)];
		const release = hold(secretValues);
		const keep = (p.wait?.keep ?? []).map((k) => cleanRel(k, "keep"));
		const home = this.boxHome(box);
		const env: Record<string, string> = {
			...p.env,
			...secrets,
			RUN: run,
			SLUG: checkSlug(p.slug),
			STEP: checkSlug(p.stepId),
			RUNCMD: p.run,
			KEEP: keep.join("\n"),
			YARD_ACTION_DIR: `${home}/${run}/action`,
			YARD_ACTION_RUN: `${home}/${run}`,
			YARD_INPUTS: `${home}/${run}/inputs.json`,
			TOOLBOX: `${home}/${runtimePath(box.home, "toolbox")}`,
			YARD_STATE_REL: runtimePath(box.home, "action-state"),
			PYTHONUNBUFFERED: "1",
			STEP_BODY: STEP_BODY,
		};
		const script = `cd "$YH"
STATE="$YH/$YARD_STATE_REL/$SLUG/$STEP"
R="$YH/$RUN"
mkdir -p "$R/home" "$TOOLBOX/bin"
# The run's repositories: $YARD_REPO_<NAME> each, and $YARD_REPO for the one the step names.
for d in "$R"/repos/*/; do
  [ -d "$d" ] || continue
  n=$(basename "$d" | tr 'a-z' 'A-Z' | sed 's/[^A-Z0-9]/_/g')
  export "YARD_REPO_$n=\${d%/}"
done
[ -n "\${YARD_STEP_REPO:-}" ] && export YARD_REPO="$R/repos/$YARD_STEP_REPO"
if [ -n "$KEEP" ]; then while IFS= read -r k; do
  [ -n "$k" ] || continue
  if [ -e "$STATE/$k" ]; then mkdir -p "$(dirname "$R/home/$k")"; rm -rf "$R/home/$k"; mv "$STATE/$k" "$R/home/$k"; fi
done <<< "$KEEP"; fi
set +e
# The script runs in a process group of its own, so a timeout or a cancel ends everything it started. Git Bash (a
# direct-mode runner on Windows) has no setsid: job control gives it the group there.
GROUP=setsid
command -v setsid >/dev/null 2>&1 || { GROUP=; set -m; }
HOME="$R/home" PATH="$R/action:$TOOLBOX/bin:$PATH" \${GROUP:-env} bash -c "$STEP_BODY" </dev/null 2>&1 &
pid=$!
echo "$pid" > "$R/.pid-$STEP"
wait "$pid"
code=$?
rm -f "$R/.pid-$STEP"
if [ -n "$KEEP" ]; then while IFS= read -r k; do
  [ -n "$k" ] || continue
  mkdir -p "$(dirname "$STATE/$k")"; rm -rf "$STATE/$k"
  [ -e "$R/home/$k" ] && mv "$R/home/$k" "$STATE/$k"
done <<< "$KEEP"; else rm -rf "$STATE"; fi
exit $code`;
		const started = Date.now();
		const handle = this.deps.driver.exec(box.spec, ["bash", "-c", `${READ_ENV}\n${script}`], { stdin: envLines({ YH: home, ...env }), cwd: box.spec.home });
		this.running.set(`${p.runId}/${p.stepId}`, { kill: () => void this.killGroup(box, run, p.stepId).finally(() => handle.kill()) });
		const events: ActionStepEvent[] = [];
		let summary: string | null = null;
		let log = "";
		let truncated = false;
		let waiting: { label: string; since: number } | null = null;
		let failure: string | null = null;
		const waitRe = p.wait?.match ? safeRegex(p.wait.match) : null;
		const waitMs = p.wait?.timeoutMs ?? 15 * 60_000;
		const label = p.wait?.label ?? "a person";
		const now = () => new Date().toISOString();
		const addEvent = (e: ActionStepEvent) => {
			events.push(e);
			if (events.length > 50) events.shift();
			this.deps.emit({ workspaceId: p.workspaceId, runId: p.runId, stepId: p.stepId, waiting: !!waiting, label: waiting?.label ?? null, event: e });
		};
		const stop = () => {
			void this.killGroup(box, run, p.stepId);
			handle.kill();
		};
		let stepTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
			failure = `The step ran longer than ${fmtDuration(p.timeoutMs)}.`;
			stop();
		}, p.timeoutMs);
		let waitTimer: ReturnType<typeof setTimeout> | null = null;
		const endWait = () => {
			if (!waiting) return;
			const waited = Math.round((Date.now() - waiting.since) / 1000);
			const l = waiting.label;
			waiting = null;
			if (waitTimer) clearTimeout(waitTimer);
			waitTimer = null;
			addEvent({ at: now(), kind: "ok", text: `${l} confirmed · waited ${waited} s` });
		};
		const startWait = (l: string) => {
			if (waiting) return;
			waiting = { label: l, since: Date.now() };
			addEvent({ at: now(), kind: "wait", text: `Waiting for ${l}` });
			waitTimer = setTimeout(() => {
				failure = `Nobody confirmed ${l} within ${fmtDuration(waitMs)}.`;
				stop();
			}, waitMs);
			// While a person is asked, the step's own clock stops: the wait has its own.
			if (stepTimer) {
				clearTimeout(stepTimer);
				stepTimer = null;
			}
		};
		const onLine = (raw: string) => {
			const line = maskSecrets(raw, secretValues);
			if (waiting && !/^::yard-wait\b/.test(line)) endWait();
			const wait = /^::yard-wait\s+(.+)$/.exec(line);
			const ev = /^::yard-event\s+(.+)$/.exec(line);
			const sum = /^::yard-summary\s+(.+)$/.exec(line);
			if (wait) startWait(wait[1]!.trim().slice(0, 100));
			else if (ev) addEvent({ at: now(), kind: "info", text: ev[1]!.trim().slice(0, 500) });
			else if (sum) summary = sum[1]!.trim().slice(0, 300);
			else if (waitRe?.test(line)) startWait(label);
			log += `${line}\n`;
			if (log.length > MAX_LOG * 2) {
				log = log.slice(-MAX_LOG);
				truncated = true;
			}
		};
		const pump = async (stream: ReadableStream<Uint8Array>) => {
			const reader = stream.getReader();
			const decoder = new TextDecoder();
			let buffer = "";
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				let nl: number;
				while ((nl = buffer.indexOf("\n")) !== -1) {
					onLine(buffer.slice(0, nl).replace(/\r$/, ""));
					buffer = buffer.slice(nl + 1);
				}
				// A prompt without a newline ("Steam Guard code:") still counts.
				if (buffer && waitRe?.test(buffer)) startWait(label);
			}
			if (buffer) onLine(buffer);
		};
		try {
			await Promise.all([pump(handle.stdout), pump(handle.stderr)]);
			const exitCode = await handle.exited;
			if (failure) addEvent({ at: now(), kind: "error", text: failure });
			if (log.length > MAX_LOG) {
				log = log.slice(-MAX_LOG);
				truncated = true;
			}
			return { exitCode: failure ? exitCode || 124 : exitCode, durationMs: Date.now() - started, log, truncated, events, summary, error: failure };
		} finally {
			if (stepTimer) clearTimeout(stepTimer);
			if (waitTimer) clearTimeout(waitTimer);
			this.running.delete(`${p.runId}/${p.stepId}`);
			release();
		}
	}

	/** Files that match the patterns, relative to the workspace home, with their sizes. */
	async outputs(p: Params<"actions.outputs">): Promise<Result<"actions.outputs">> {
		const box = await this.deps.box(p.workspaceId);
		const patterns = p.patterns.map((pat) => cleanRel(pat, "output"));
		if (!patterns.length) return { files: [] };
		const out = await this.sh(box, `cd "$YH"\nshopt -s nullglob globstar\nwhile IFS= read -r pat; do for f in $pat; do [ -f "$f" ] && [ ! -L "$f" ] && printf '%s\\t%s\\n' "$(stat -c %s -- "$f")" "$f"; done; done | sort -u -k2 | head -n 500`, {}, 60_000, `${patterns.join("\n")}\n`);
		const files: ActionOutputFile[] = out.stdout
			.split("\n")
			.filter(Boolean)
			.map((line) => {
				const [size, ...rest] = line.split("\t");
				return { path: rest.join("\t"), bytes: Number(size) || 0 };
			});
		return { files };
	}

	cancel(p: Params<"actions.cancel">): Result<"actions.cancel"> {
		let n = 0;
		for (const [key, handle] of this.running) {
			if (key.startsWith(`${p.runId}/`)) {
				handle.kill();
				n++;
			}
		}
		return { killed: n };
	}

	/** Removes run folders older than `days`, and a step's kept folders when asked. */
	async sweep(p: Params<"actions.sweep">): Promise<Result<"actions.sweep">> {
		const box = await this.deps.box(p.workspaceId);
		const out = await this.sh(box, `d="$YH/$RUNS"\n[ -d "$d" ] || { echo 0; exit 0; }\nfind "$d" -mindepth 1 -maxdepth 1 -type d -mtime +"$DAYS" -print -exec rm -rf {} + | wc -l`, { DAYS: String(Math.max(0, Math.floor(p.olderThanDays))), RUNS: runtimePath(box.home, "action-runs") });
		if (p.clearState) await this.sh(box, `rm -rf "$YH/$YARD_STATE_REL/$SLUG/$STEP"`, { SLUG: checkSlug(p.clearState.slug), STEP: checkSlug(p.clearState.stepId), YARD_STATE_REL: runtimePath(box.home, "action-state") });
		return { removed: Number(out.stdout.trim()) || 0 };
	}

	/** Installs a toolbox program with its script (in the box), and says which version it reports. */
	async installTool(p: Params<"actions.tool">): Promise<Result<"actions.tool">> {
		const box = await this.deps.box(p.workspaceId);
		const name = cleanRel(p.name, "tool name");
		safeWrite(box.home, `actions/.toolbox/${name}.sh`, p.script, 0o775);
		const r = await this.sh(box, `mkdir -p "$YH/$TB/bin"\nexport TOOLBOX="$YH/$TB" PATH="$YH/$TB/bin:$PATH"\ncd "$YH/$TB"\nbash "$YH/actions/.toolbox/$N.sh" 2>&1 | tail -c 4000`, { N: name, TB: runtimePath(box.home, "toolbox") }, 30 * 60_000);
		return { ok: r.code === 0, log: r.stdout.slice(-4000) };
	}

	/** Sizes of `files/` folders. */
	async folderSizes(p: Params<"actions.folders">): Promise<Result<"actions.folders">> {
		const box = await this.deps.box(p.workspaceId);
		const paths = p.paths.map((f) => cleanRel(f, "folder"));
		const out = await this.sh(box, `cd "$YH"\nwhile IFS= read -r f; do [ -d "$f" ] && printf '%s\\t%s\\n' "$(du -sb -- "$f" | cut -f1)" "$f"; done`, {}, 60_000, `${paths.join("\n")}\n`);
		const sizes: Record<string, number> = {};
		for (const line of out.stdout.split("\n").filter(Boolean)) {
			const [size, path] = line.split("\t");
			if (path) sizes[path] = Number(size) || 0;
		}
		return { sizes };
	}
}

export function parseNumstat(text: string, slug: string): { path: string; added: number; removed: number }[] {
	return text
		.split("\n")
		.filter(Boolean)
		.map((line) => {
			const [a, r, ...rest] = line.split("\t");
			const path = rest.join("\t");
			return { path: path.startsWith(`${slug}/`) ? path.slice(slug.length + 1) : path, added: Number(a) || 0, removed: Number(r) || 0 };
		});
}

function safeRegex(source: string): RegExp | null {
	try {
		return new RegExp(source, "i");
	} catch {
		return null;
	}
}

const fmtDuration = (ms: number): string => formatDuration(ms, { units: "spaced", from: "s" });
