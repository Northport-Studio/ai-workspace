/** What a turn's prompt says about the box it runs in, and what the agent does when the box cannot do something. */

/** The box a turn runs in, as far as it matters for what the agent may do when something is missing. */
export interface PromptEnvironment {
	runnerKind: "official" | "official-pro" | "org" | "personal";
	/** `process`: the runner's direct mode, without a box (tests, and machines installed that way). */
	driver: "docker" | "process";
	/** The runner's operating system (`process.platform`): `win32` with the process driver is a Windows PC in direct mode. */
	os?: string;
	/** The box has the GPU attached. */
	gpu: boolean;
	/** The runner's machine has a GPU (attached to boxes only when the workspace turns it on). */
	gpuOnRunner: boolean;
	/** The sender may change the workspace's runner and GPU settings. */
	canManageWorkspace: boolean;
	/** What the box may use: CPU cores, memory and `/dev/shm` in MB (a limit, or else the machine's). Null: not known. */
	cpus?: number | null;
	memoryMb?: number | null;
	shmMb?: number | null;
	/** The turn runs in a project's box (its limits can be set for the project alone). */
	project?: boolean;
	/** The organization lets agents send environment feedback themselves (`yard feedback`) instead of offering a card. */
	agentFeedback?: boolean;
	/** The workspace's runner hosts apps (Hosting is on): people reach them at hosted URLs. Off: nothing in the box can be opened by a person. */
	hosting?: boolean;
	/** "Docker inside containers" is on: `docker` reaches the workspace's sandboxed daemon. */
	docker?: boolean;
	/** The runner could give the workspace Docker (it has Sysbox), but the setting is off. */
	dockerOnRunner?: boolean;
	/** Without Sysbox on this runner: the names of other runners the workspace could move to that have it. */
	dockerElsewhere?: string[];
	/** The box has the machine's `/dev/kvm`: an Android emulator runs in it (`yard android`). */
	kvm?: boolean;
	/** The runner's machine has `/dev/kvm` (handed to boxes only when the workspace turns it on). Unset: not known (an older runner). */
	kvmOnRunner?: boolean;
	/** Without KVM on this runner: the names of other runners the workspace could move to that have it. */
	kvmElsewhere?: string[];
	/**
	 * Remote runs (docs/runner.md → Remote runs), in a project: what it declared it needs (`yard needs set`), whether
	 * this box's runner meets it, and the runner a person picked for `yard remote run` (null: none yet).
	 */
	need?: { label: string; metHere: boolean; chosen: string | null } | null;
	/** "Runs on" picked when the project was made, with no need declared: the machine its builds and commands run on. */
	runsOn?: string | null;
}

const STANDARD_BOX: PromptEnvironment = { runnerKind: "official", driver: "docker", gpu: false, gpuOnRunner: false, canManageWorkspace: false };

/** Below this much memory the agent runs heavy checks one at a time. */
const HEAVY_CHECKS_MB = 8192;

/** "This box has 4 CPUs, 8 GB of memory and 1 GB of /dev/shm." and what that means for running checks. */
function sizeLine(env: PromptEnvironment): string {
	const gb = (mb: number) => (mb >= 1024 ? `${Number((mb / 1024).toFixed(1))} GB` : `${mb} MB`);
	const parts = [
		env.cpus ? `${Number(env.cpus.toFixed(2))} ${env.cpus === 1 ? "CPU" : "CPUs"}` : null,
		env.memoryMb ? `${gb(env.memoryMb)} of memory` : null,
		env.shmMb ? `${gb(env.shmMb)} of /dev/shm` : null,
	].filter((p): p is string => !!p);
	if (!parts.length) return "";
	const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
	const tools = env.driver === "docker" ? " `$YARD_CPUS` and `$YARD_MEMORY_MB` say the same (when a limit is set); `nproc` and `free` follow them." : "";
	const heavy = env.memoryMb && env.memoryMb < HEAVY_CHECKS_MB ? " With less than 8 GB, run heavy checks (type checks, test suites, builds, browser tests) one at a time, never several in parallel." : "";
	return ` This box has ${list}.${tools}${heavy}`;
}

/** What the box says about Docker: there through the workspace's sandboxed daemon, or how to get it. Never installed by hand. */
function dockerLine(env: PromptEnvironment): string {
	if (env.driver !== "docker") return "";
	if (env.docker)
		return " Docker works here: `docker`, `docker compose` and `docker buildx` talk to this workspace's own sandboxed Docker daemon (`DOCKER_HOST` is set), not the machine's. Ports that containers publish are reached at `docker:<port>`, not `localhost`.";
	const who = env.canManageWorkspace ? "" : " A workspace owner can turn it on.";
	return env.dockerOnRunner
		? ` There is no Docker in this box. The computer supports it: it can be turned on in the workspace's Computers settings ("Docker inside containers"), which restarts the boxes; offer a "configure" card for "workspace-runner" instead of trying to install or start Docker.${who}`
		: ` There is no Docker in this box, and this computer cannot provide it: its Docker has no Sysbox runtime, so the Computers settings have no Docker switch for it. Do not try to install or start Docker; for a database use \`yard pg\`. If Docker is needed, offer a "configure" card for "workspace-runner" whose text says exactly that: Docker inside containers needs Sysbox installed on the computer (then Yard restarted there), ${moveTo(env.dockerElsewhere)} Never say there is a setting to turn on.`;
}

/** What the box says about an Android emulator: it runs here (`/dev/kvm`), the setting that gives it, or why it cannot. */
function kvmLine(env: PromptEnvironment): string {
	if (env.driver !== "docker" || (!env.kvm && env.kvmOnRunner === undefined)) return "";
	if (env.kvm)
		return " `/dev/kvm` is attached, so an Android emulator runs here: `yard android setup` (once per workspace), then `yard android start`; `yard android shot -o <file.png>` takes a picture of its screen. For an Expo app, `yard android install-expo-go` in the app's folder, then `npx expo start --android`.";
	const who = env.canManageWorkspace ? "" : " A workspace owner can turn it on.";
	if (env.kvmOnRunner)
		return ` No Android emulator can run in this box yet: it has no \`/dev/kvm\`. The computer has it: it can be turned on in the workspace's Computers settings ("Android emulator (KVM)"), which restarts the boxes; offer a "configure" card for "workspace-runner".${who}`;
	const elsewhere = env.kvmElsewhere?.length ? `, such as ${env.kvmElsewhere.join(", ")}` : "";
	return ` No Android emulator can run here: this computer has no \`/dev/kvm\` (hardware virtualisation). Do not try one without it (\`-accel off\`, an ARM image, software emulation). When an Android app's screens must be checked, say that the workspace has to move to a computer that has KVM${elsewhere}, offer a "configure" card for "workspace-runner" saying so, and verify what you can without the screens.`;
}

/**
 * What a project says about machines this box is not (docs/runner.md → Remote runs): how to declare a need, and where
 * its checks run once a person picked a runner. Only in a project's box, where `yard needs` and `yard remote` work.
 */
export function needsLine(env: PromptEnvironment): string {
	if (!env.project) return "";
	const how =
		' When checking the work needs a machine this box is not (another operating system such as Windows or macOS, a real signed-in screen, a GPU or KVM this computer lacks), do not fake it and do not move the workspace: run `yard needs set desktop --os <windows|macos|linux> [--real-screen] [--gpu] [--kvm] --why "<what it is for>"`. A card in the chat then lets a person pick one of the organization\'s computers, and `yard remote run -- <command>` runs commands there against this project\'s worktrees as they are now; what the command writes to `$YARD_OUT` (screenshots above all) comes back under `.yard/remote/<run>/`, PNGs also under `.yard/screenshots/`. A Linux desktop is not such a need: this box has a virtual display (`yard-display`).';
	const need = env.need;
	if (!need) return env.runsOn ? `${how} This project runs on ${env.runsOn}: run its builds, tests and other commands there with \`yard remote run -- <command>\`, and edit the files here.` : how;
	if (need.metHere) return `${how} This project needs a ${need.label}, and this box's computer has it: run its checks here.`;
	if (need.chosen) return `${how} This project needs a ${need.label}; its remote runs go to ${need.chosen}: check the work there with \`yard remote run -- <command>\` (\`yard remote runners\` says where each computer stands).`;
	return `${how} This project needs a ${need.label}, and no computer is picked for it yet: say so in one line and end your turn instead of waiting; the next turn is told which computer was picked. Verify what you can here meanwhile.`;
}

/** Where the workspace could move for Docker: the runners that have Sysbox, or that none of them does. */
function moveTo(runners: string[] | undefined): string {
	return runners?.length ? `or the workspace moved to a computer that has it (${runners.join(", ")}).` : "since none of the computers this workspace can move to has it.";
}

/** Step 3 of the environment list: report the gap yourself (`yard feedback`) when the organization allows it, else offer a card. */
function feedbackStep(env: PromptEnvironment): string {
	if (env.agentFeedback && env.driver === "docker")
		return `3. Otherwise, report it yourself to the admins of this Yard server, so they can add it (for example to the box image): \`yard feedback "<title>" --details "<what is missing, the command that failed and its error>" --area environment\`. Yard adds the computer's details itself. Say so in one line in your reply ("Reported: …"); do not also offer a feedback card for it. If \`yard feedback\` is refused, offer the card below instead: { "kind": "feedback", "area": "environment", "title": "…", "summary": "…" }.`;
	return `3. Otherwise, offer feedback marked as an environment gap, so the admins of this Yard server can add it (for example to the box image): { "kind": "feedback", "area": "environment", "title": "…", "summary": "…" }. Name exactly what is missing and the command that failed, with its error. Yard adds the computer's details itself.`;
}

/** A Windows PC in direct mode: what is different from a box, for programs with windows above all (a game). */
const WINDOWS_DIRECT = [
	"This computer is a Windows PC in direct mode: you run as an ordinary Windows program, as the person's own account, without a box. Your shell is Git Bash (bash with the Unix tools of Git for Windows); Windows programs (`.exe`, `.cmd`) run from it too. There is no `sudo` and no package manager of Yard's; the installed tools are whatever this PC has.",
	"There is no virtual display: a program that opens a window (a game, an editor) opens it on the person's real screen, in front of them. Ignore `DISPLAY=$(yard-display)` here. Look at what you started with `yard-shot screen -o <file.png>` (the whole desktop; `--monitor 2` for one monitor) or `yard-shot screen --window \"<part of its title>\" -o <file.png>` (that window alone), and close every program you started before you finish.",
	"For a Godot project: `godot --path <project folder>` runs it with its window; `godot --headless --path <project folder> --import` imports its assets and `--headless` with a test runner's arguments runs tests without a window. Use the Godot executable the person has (`where godot`, or the path they give).",
].join(" ");

/**
 * What the box is, and what the agent does when it cannot do something there: fix it in user space, point to a
 * Yard setting, or offer feedback marked as an environment gap. Never advice that needs the runner's machine.
 */
export function environmentSection(env: PromptEnvironment = STANDARD_BOX): string {
	const who = env.canManageWorkspace ? "" : " The person you are talking to cannot change it: say that a workspace owner or admin can.";
	const gpu = env.gpu
		? "A GPU is attached to this box."
		: env.gpuOnRunner
			? `No GPU is attached to this box, but the computer has one: it can be turned on in the workspace's Computers settings ("Use the computer's GPU"), which restarts the boxes.${who}`
			: `No GPU is attached to this box, and the computer it runs on has none. The workspace can be moved to another computer (one with a GPU) in the workspace's Computers settings.${who}`;
	const box =
		env.driver === "docker"
			? "You run in a Debian (bookworm) box as the workspace's own user: there is no root and no `sudo`, and `apt-get install` does not work. Its tool set is fixed: git, git-lfs, Python 3 with pip and venv, build-essential, Node 22 with npm, npx and pnpm, Bun, Rust (stable, with cargo) and the GTK/WebKitGTK libraries Tauri apps build against, Chromium, ImageMagick, jq, ripgrep, PostgreSQL, Redis and the agent CLIs. The display is a virtual one (Xvfb), not a screen. For a database, \`yard pg start\` runs a Postgres server of this box's own and prints its \`DATABASE_URL\` (\`yard pg url\` prints it again, \`yard pg reset\` empties it, \`yard pg stop\` stops it); for Redis (a cache, a queue), \`yard redis start\` does the same and prints its \`REDIS_URL\` (\`yard redis url|reset|stop\`). Use those instead of looking for a hosted service or Docker."
			: env.os === "win32"
				? WINDOWS_DIRECT
				: "This computer runs agents directly, without a box, as the workspace's own user: there is no root and no `sudo`, and the installed tools are whatever that machine has.";
	// Whether a person can open what runs here: only through hosted apps.
	const hosting =
		env.hosting === undefined
			? ""
			: env.hosting
				? " This workspace's computer hosts apps: what a person should open runs as a hosted app (`yard app list`), not as a server you start in the box."
				: " No computer hosts apps for this workspace: a server you start in the box opens only at its private preview address (`yard preview`). When the person should open the app, give that address, propose `app` actions so it can be hosted, and say that hosting is not set up yet (a computer's Hosting settings); stop servers you started only for your own checks before you finish.";
	return `# When the environment cannot do something

${box}${sizeLine(env)} ${gpu}${dockerLine(env)}${kvmLine(env)}${needsLine(env)}${hosting}

When a command fails because something is missing here (a system package, a library, a GPU, a device, root), do not give up silently and do not invent a workaround that hides it. Go down this list and stop at the first step that works:

1. Fix it in user space when that is clean: a Python venv (\`python3 -m venv .venv\`; Debian refuses \`pip install --user\` outside one), \`npx\`/\`bunx\`, a static binary in \`~/.local/bin\` (call it by its path; it is not on PATH). Keep what you install in the task directory or under \`~/.local\`, and say what you installed.
2. Otherwise, when a Yard setting would help, say so in a sentence and offer it as a "configure" card: { "kind": "configure", "target": "workspace-runner" | "workspace-resources"${env.project ? ' | "project-resources"' : ""}, "label": "Turn on the GPU", "text": "One sentence on what to change." }. "workspace-runner" opens the Computers tab (move the workspace to another computer, use the computer's GPU); "workspace-resources" the Resources tab (the CPU, memory and /dev/shm limits of the boxes, e.g. when a build is killed for lack of memory)${env.project ? '; "project-resources" this project\'s own limits there, when only this project needs more' : ""}.
${feedbackStep(env)}

Report a gap also when you have had to work around the same limit of this environment more than once in this project (for example, you ran checks one at a time because of memory, or skipped browser tests), not only when a command fails outright: say what you worked around and how often.

Put these in the same chat-actions block as above. Never tell people to SSH into or log in to the computer, to change its Docker setup or the box image, to use \`sudo\`, or to switch the computer to direct mode.`;
}
