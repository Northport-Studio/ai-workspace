/**
 * The runner's "service" on Windows: a per-user Scheduled Task started at logon, in the person's own desktop session.
 * Not a Windows service: services run in session 0, which has no desktop, so a game an agent starts could not open a
 * window there and `yard-shot screen` would have nothing to capture.
 *
 * The task runs a small `.cmd` launcher in `%LOCALAPPDATA%\Yard\tasks`, which sets the runner's environment, starts
 * `yard runner start` and starts it again when it exits, except on a clean stop (0) or a refused token (78). Its console
 * window stays open while the runner runs (closing it stops the runner); the task is "Running" for as long, so
 * `schtasks /End` stops it. The runner's output goes to `<dataDir>\logs\runner.log`.
 */
import { win32 } from "node:path";

/** Task Scheduler folder for the runner's tasks: `\Yard\<unit>`. */
export const TASK_FOLDER = "Yard";
export const taskName = (unit: string) => `\\${TASK_FOLDER}\\${unit}`;

/** Where the launchers live, by user: found again by `installedServices` without knowing the data directory. */
export const taskDir = (home: string, env: Record<string, string | undefined> = process.env) => win32.join(env.LOCALAPPDATA ?? win32.join(home, "AppData", "Local"), "Yard", "tasks");

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** `cmd` quoting for a `set "K=V"` line: `%` would expand, `"` would end it. */
const cmdValue = (v: string) => v.replace(/%/g, "%%").replace(/"/g, "");

/** The launcher the task runs. `vars` become `set` lines; RUNNER_DATA_DIR among them is how the file is read back. */
export function taskLauncher(argv: string[], vars: Record<string, string>, log: string, exitConfig: number): string {
	const sets = Object.entries(vars)
		.filter(([k]) => k !== "PATH" && k !== "HOME")
		.map(([k, v]) => `set "${k}=${cmdValue(v)}"`);
	const run = argv.map((a) => `"${cmdValue(a)}"`).join(" ");
	return [
		"@echo off",
		"rem Yard runner, started at logon by Task Scheduler. Written by yard runner up; changes are overwritten.",
		"setlocal",
		...sets,
		":run",
		`${run} start >> "${cmdValue(log)}" 2>&1`,
		"set CODE=%ERRORLEVEL%",
		// A clean stop or a refused token: starting it again would not help.
		`if "%CODE%"=="0" exit /b 0`,
		`if "%CODE%"=="${exitConfig}" exit /b %CODE%`,
		"timeout /t 5 /nobreak >nul",
		"goto run",
		"",
	].join("\r\n");
}

/** The data directory a launcher was written for (its RUNNER_DATA_DIR), or null. */
export function launcherDataDir(text: string): string | null {
	const m = text.match(/^set "RUNNER_DATA_DIR=(.+)"\r?$/m);
	return m ? m[1]!.replace(/%%/g, "%") : null;
}

/**
 * The task's XML (Task Scheduler schema 1.2): at logon of this user, in their interactive session, without admin
 * rights; on battery too; no time limit; one instance. `schtasks /Create /XML` wants it in UTF-16.
 */
export function taskXml(options: { user: string; launcher: string; description: string }): string {
	const comspec = "%SystemRoot%\\System32\\cmd.exe";
	const args = `/d /c "${options.launcher}"`;
	return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>${xml(options.description)}</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>${xml(options.user)}</UserId>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${xml(options.user)}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xml(comspec)}</Command>
      <Arguments>${xml(args)}</Arguments>
    </Exec>
  </Actions>
</Task>
`;
}

/** UTF-16LE with a byte-order mark, as `schtasks /XML` reads it. */
export const utf16 = (text: string) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);

/** `schtasks /Query /TN … /V /FO LIST`: `Key: value` lines. Running, enabled and the last result. */
export function parseSchtasksQuery(text: string): { loaded: boolean; running: boolean; enabled: boolean | null; lastExitCode: number | null; state: string } {
	const props = new Map<string, string>();
	for (const line of text.split(/\r?\n/)) {
		const i = line.indexOf(":");
		if (i > 0 && !props.has(line.slice(0, i).trim())) props.set(line.slice(0, i).trim(), line.slice(i + 1).trim());
	}
	const status = props.get("Status") ?? "";
	if (!status) return { loaded: false, running: false, enabled: null, lastExitCode: null, state: "not loaded" };
	const scheduled = props.get("Scheduled Task State") ?? "";
	const last = Number.parseInt(props.get("Last Result") ?? "", 10);
	return {
		loaded: true,
		running: /^running$/i.test(status),
		enabled: scheduled ? /^enabled$/i.test(scheduled) : !/^disabled$/i.test(status),
		lastExitCode: Number.isFinite(last) ? last : null,
		state: status.toLowerCase(),
	};
}
