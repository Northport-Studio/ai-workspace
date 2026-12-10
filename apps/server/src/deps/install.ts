/**
 * `yard runner install <docker|git|python|wsl> [--json] [--yes]`: installs what `yard runner check` found missing,
 * the way a person would on this platform, then checks again. The desktop app asks the person first and passes
 * `--yes`; in a terminal without `--yes` the command asks, and with no terminal it refuses. Elevation, where the OS
 * needs it, is the OS's own prompt (winget's UAC, macOS's password sheet, pkexec), never a stored password.
 *
 * The plans are pure (tested for each platform); cli.ts runs them.
 */
import type { RunnerErrorCode } from "@yard/shared";
import type { Dep } from "@yard/shared/desktop";

export interface InstallStep {
	/** What the person reads while it runs. */
	label: string;
	argv: string[];
	/** It needs an administrator: the OS asks for one (UAC, pkexec, the macOS password sheet). */
	elevated?: boolean;
	/** Exit codes that still mean success (winget: already installed). */
	okCodes?: number[];
}

export type InstallPlan = { ok: true; dep: Dep; steps: InstallStep[]; after: string | null } | { ok: false; dep: Dep; reason: string; code: RunnerErrorCode };

export const DEPS: Dep[] = ["docker", "git", "python", "wsl"];
export const isDep = (s: string | undefined): s is Dep => DEPS.includes(s as Dep);

/** winget answers this when the package is installed already: not a failure. */
export const WINGET_ALREADY = [-1978335189, 0x8a15002b];

const winget = (id: string, label: string): InstallStep => ({
	label,
	argv: ["winget", "install", "--id", id, "-e", "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"],
	elevated: true,
	okCodes: WINGET_ALREADY,
});

/** Docker Desktop's download for this Mac's processor. */
export const dockerDmgUrl = (arch: string) => `https://desktop.docker.com/mac/main/${arch === "arm64" ? "arm64" : "amd64"}/Docker.dmg`;

export function installPlan(dep: Dep, input: { platform: NodeJS.Platform; arch: string; root: boolean; wslPresent?: boolean; tmpDir: string }): InstallPlan {
	const { platform } = input;
	if (platform === "win32") {
		switch (dep) {
			case "docker":
				return { ok: true, dep, steps: [winget("Docker.DockerDesktop", "Installing Docker Desktop")], after: "Start Docker Desktop once and accept its terms; Yard then starts it with your computer." };
			case "git":
				return { ok: true, dep, steps: [winget("Git.Git", "Installing Git for Windows")], after: null };
			case "python":
				return { ok: true, dep, steps: [winget("Python.Python.3.12", "Installing Python 3")], after: null };
			case "wsl":
				return {
					ok: true,
					dep,
					steps: [input.wslPresent ? { label: "Updating WSL", argv: ["wsl", "--update"], elevated: true } : { label: "Installing WSL", argv: ["wsl", "--install", "--no-distribution"], elevated: true }],
					after: "Restart the computer when Windows asks, then open Yard again.",
				};
		}
	}
	if (platform === "darwin") {
		const dmg = `${input.tmpDir}/Docker.dmg`;
		switch (dep) {
			case "docker":
				return {
					ok: true,
					dep,
					steps: [
						{ label: "Downloading Docker Desktop", argv: ["curl", "-fL", "--retry", "3", "-o", dmg, dockerDmgUrl(input.arch)] },
						{ label: "Opening the download", argv: ["hdiutil", "attach", "-nobrowse", "-quiet", "-mountpoint", `${input.tmpDir}/docker-dmg`, dmg] },
						{ label: "Copying Docker to Applications", argv: ["ditto", `${input.tmpDir}/docker-dmg/Docker.app`, "/Applications/Docker.app"] },
						{ label: "Closing the download", argv: ["hdiutil", "detach", "-quiet", `${input.tmpDir}/docker-dmg`] },
						{ label: "Starting Docker Desktop", argv: ["open", "-a", "Docker"] },
					],
					after: "Docker Desktop asks for your password once to finish its setup, and to accept its terms.",
				};
			case "git":
				// Apple's own installer window: Git comes with the Command Line Developer Tools.
				return { ok: true, dep, steps: [{ label: "Opening Apple's developer tools installer", argv: ["xcode-select", "--install"], okCodes: [1] }], after: "Press Install in the window that opened; it takes a few minutes." };
			case "python":
				return { ok: false, dep, reason: "a Mac runs workspaces in containers, which bring their own Python", code: "YRD-PY-001" };
			case "wsl":
				return { ok: false, dep, reason: "WSL is for Windows only", code: "YRD-WSL-001" };
		}
	}
	if (platform === "linux") {
		const sh = (script: string): string[] => (input.root ? ["sh", "-c", script] : ["pkexec", "sh", "-c", script]);
		switch (dep) {
			case "docker":
				return { ok: true, dep, steps: [{ label: "Installing Docker Engine (get.docker.com)", argv: sh("curl -fsSL https://get.docker.com | sh && systemctl enable --now docker"), elevated: !input.root }], after: input.root ? null : "Sign out and in again so this account may use Docker (or run: newgrp docker)." };
			default:
				return { ok: false, dep, reason: "install it with this system's package manager (apt install git, dnf install git, …)", code: dep === "python" ? "YRD-PY-001" : dep === "wsl" ? "YRD-WSL-001" : "YRD-GIT-001" };
		}
	}
	return { ok: false, dep, reason: `not supported on ${platform}`, code: dep === "docker" ? "YRD-DOCKER-001" : "YRD-GIT-001" };
}

/** The check that says whether an install worked. */
export const checkFor = (dep: Dep): "engine" | "git" | "wsl" | "python" => (dep === "docker" ? "engine" : dep);
