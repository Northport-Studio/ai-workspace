/** The words of `yard server …`, and the older forms machines still run (cli.ts dispatches them). */

/** `yard server <command>`: what runs this machine. */
export const SERVER_COMMANDS = new Set([
	"connect",
	"up",
	"setup",
	"enroll",
	"start",
	"service",
	"list",
	"config",
	"status",
	"doctor",
	"check",
	"install",
	"direct",
	"hosting",
	"add-org",
	"remove-org",
	"org-layout",
	"adopt-data-dir",
	"isolate",
	"update-guard",
]);

/**
 * What machines set up before `yard runner` became `yard server` still run, and nobody types: a service's unit
 * (`<yard> runner start`, or `yard-runner start` from older installs), a Compose runner container's entrypoint
 * (`yard runner up|status|connect`) and the update guard an older build starts. Not in the usage, and not offered
 * to people: anything else under `yard runner` is refused. `yard server service install` writes a unit that no
 * longer needs it. Returns the argv as `yard server …` reads it, or null when it is not one of these.
 */
export function legacyMachineArgv(argv: string[]): string[] | null {
	const [first, second] = [argv[2], argv[3]];
	if (first === "start") return [...argv.slice(0, 2), "server", ...argv.slice(2)];
	if (first === "runner" && second && ["start", "up", "status", "connect", "update-guard"].includes(second)) return [...argv.slice(0, 2), "server", ...argv.slice(3)];
	return null;
}
