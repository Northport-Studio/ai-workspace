import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
// Every file `docker/box/Dockerfile` copies in, plus the GPU variant. Imported
// as files so a compiled runner carries the box build context inside the
// executable and can build the image anywhere, with no checkout.
import dockerfile from "../../../../docker/box/Dockerfile" with { type: "file" };
import dockerfileGpu from "../../../../docker/box/Dockerfile.gpu" with { type: "file" };
// The workspaces' Docker sidecar (Sysbox): built only on a runner that has the runtime.
import dockerfileDocker from "../../../../docker/box/Dockerfile.docker" with { type: "file" };
import dockerd from "../../../../docker/box/yard-dockerd.sh" with { type: "file" };
import askpass from "../../../../docker/box/askpass.sh" with { type: "file" };
import gitAuth from "../../../../docker/box/yard-git-auth.py" with { type: "file" };
import display from "../../../../docker/box/yard-display.sh" with { type: "file" };
import oomHook from "../../../../docker/box/yard-oom.sh" with { type: "file" };
import procs from "../../../../docker/box/yard-procs.sh" with { type: "file" };
// `bun` in a box: a wrapper around /opt/bun/bin/bun that leaves installs writable to the other members.
import bunTool from "../../../../docker/box/yard-bun.sh" with { type: "file" };
import freeTool from "../../../../docker/box/free" with { type: "file" };
import pty from "../../../../docker/box/yard-pty.py" with { type: "file" };
// Direct mode on Windows only: `yard-shot screen` there (no virtual display).
import shotWindows from "../../../../docker/box/yard-shot-windows.ps1" with { type: "file" };
// Direct mode on Windows only: terminals over ConPTY (`yard-pty.py` hands over to it there).
import conpty from "../../../../docker/box/yard-conpty.py" with { type: "file" };
// @ts-expect-error TypeScript resolves this as a module; Bun embeds it as a file and gives back its path.
import shot from "../../../../docker/box/yard-shot.ts" with { type: "file" };
// @ts-expect-error As above.
import canvasTool from "../../../../docker/box/yard-canvas.ts" with { type: "file" };
// @ts-expect-error As above.
import yardTool from "../../../../docker/box/yard.ts" with { type: "file" };
// @ts-expect-error As above.
import acpTool from "../../../../docker/box/yard-acp.ts" with { type: "file" };
// @ts-expect-error As above.
import editTool from "../../../../docker/box/yard-edit.ts" with { type: "file" };
// @ts-expect-error As above.
import editGuard from "../../../../docker/box/yard-edit-guard.ts" with { type: "file" };
// @ts-expect-error The bundle is generated JavaScript (scripts/build-yard-check.ts); Bun embeds it as a file.
import checkTool from "../../../../docker/box/yard-check.js" with { type: "file" };

const BOX_FILES: Record<string, string> = {
	Dockerfile: dockerfile,
	"Dockerfile.gpu": dockerfileGpu,
	"Dockerfile.docker": dockerfileDocker,
	"yard-dockerd.sh": dockerd,
	"askpass.sh": askpass,
	"yard-git-auth.py": gitAuth,
	"yard-display.sh": display,
	"yard-oom.sh": oomHook,
	"yard-procs.sh": procs,
	"yard-bun.sh": bunTool,
	free: freeTool,
	"yard-pty.py": pty,
	"yard-shot-windows.ps1": shotWindows,
	"yard-conpty.py": conpty,
	"yard-shot.ts": shot as string,
	"yard-canvas.ts": canvasTool as string,
	"yard.ts": yardTool as string,
	"yard-acp.ts": acpTool as string,
	"yard-edit.ts": editTool as string,
	"yard-edit-guard.ts": editGuard as string,
	"yard-check.js": checkTool as string,
};

/** The runner's own copy of a box tool (a path to read it from), e.g. `yard-check.js` for boxes built before it. */
export const boxToolFile = (name: string): string | null => BOX_FILES[name] ?? null;

/**
 * Writes the box build context to `dir` (replacing what was there) and
 * returns it. Mode 0644 so Docker's build context can read the files
 * whoever runs the daemon.
 */
export async function materializeBoxContext(dir: string): Promise<string> {
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	for (const [name, source] of Object.entries(BOX_FILES)) {
		const target = join(dir, name);
		await Bun.write(target, Bun.file(source));
		chmodSync(target, 0o644);
	}
	return dir;
}

/**
 * The tools the Dockerfile copies to `/opt/yard`, with the mode it gives each. A box whose image was built from an
 * older context gets these copied in (`DockerDriver.syncTools`), so it never lacks a command its agents are told to use.
 */
const BOX_TOOLS: Record<string, number> = {
	"askpass.sh": 0o755,
	"yard-git-auth.py": 0o755,
	"yard-display.sh": 0o755,
	"yard-procs.sh": 0o755,
	"yard-bun.sh": 0o755,
	"yard-pty.py": 0o755,
	free: 0o755,
	"yard-oom.sh": 0o644,
	"yard-shot.ts": 0o644,
	"yard-canvas.ts": 0o644,
	"yard.ts": 0o644,
	"yard-acp.ts": 0o644,
	"yard-edit.ts": 0o644,
	"yard-edit-guard.ts": 0o644,
	"yard-check.js": 0o644,
};

/** In a box's tools directory: the hash of the context its tools were last copied from. An image's own tools have none. */
export const BOX_TOOLS_MARKER = ".context";

/** Writes the box's tools and the marker to `dir` (replacing what was there), with the modes they have in the image. */
export async function materializeBoxTools(dir: string): Promise<string> {
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	for (const [name, mode] of Object.entries(BOX_TOOLS)) {
		const target = join(dir, name);
		await Bun.write(target, Bun.file(BOX_FILES[name]!));
		chmodSync(target, mode);
	}
	await Bun.write(join(dir, BOX_TOOLS_MARKER), `${await boxContextHash()}\n`);
	chmodSync(join(dir, BOX_TOOLS_MARKER), 0o644);
	return dir;
}

/**
 * A short hash of the embedded build context. Built images carry it as the `yard.box-context` label, so a runner can
 * tell an image built from an older context (one without a tool this runner's agents are told to use) and build again.
 */
export async function boxContextHash(): Promise<string> {
	const hash = createHash("sha256");
	for (const name of Object.keys(BOX_FILES).sort()) {
		hash.update(`${name}\0`);
		hash.update(new Uint8Array(await Bun.file(BOX_FILES[name]!).arrayBuffer()));
		hash.update("\0");
	}
	return hash.digest("hex").slice(0, 16);
}
