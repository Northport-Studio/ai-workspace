/**
 * How memory kills are put in words, the same in the box (`docker/box/yard-oom.sh`), the runner's turn errors and the
 * chat's system lines.
 */

const GB = 1024 ** 3;
const MB = 1024 ** 2;

/** "4 GB", "4.5 GB", "256 MB": the units people pick limits in. `exact`: a whole number of gigabytes drops the ".0". */
export function memorySize(bytes: number, exact = false): string {
	if (bytes >= GB) {
		const tenths = Math.round((bytes * 10) / GB);
		return exact && tenths % 10 === 0 ? `${tenths / 10} GB` : `${Math.floor(tenths / 10)}.${tenths % 10} GB`;
	}
	return `${Math.round(bytes / MB)} MB`;
}

/** "the box hit its 4 GB memory limit (peak 4.0 GB)"; without a limit, the machine ran out. */
export function memoryCause(memory: { limitBytes: number | null; peakBytes: number | null }): string {
	const what = memory.limitBytes ? `the box hit its ${memorySize(memory.limitBytes, true)} memory limit` : "the machine ran out of memory";
	return memory.peakBytes ? `${what} (peak ${memorySize(memory.peakBytes)})` : what;
}

/** "`bun run check` was killed: the box hit its 4 GB memory limit (peak 4.0 GB)." Without a command: a process in the box. */
export function memoryKillText(kill: { command: string | null; limitBytes: number | null; peakBytes: number | null }): string {
	const code = (text: string) => (text.includes("`") ? `\`\` ${text} \`\`` : `\`${text}\``);
	return `${kill.command ? code(kill.command) : "A process in the box"} was killed: ${memoryCause(kill)}.`;
}

/** What the chat says when a box's container ended without the runner stopping it (`box.exited`). */
export function boxExitedText(p: { exitCode: number | null; oomKilled: boolean | null }): string {
	const why = p.oomKilled ? "the machine ran out of memory and the kernel ended it" : p.exitCode === 137 ? "its main process was killed (SIGKILL), not by Yard" : p.exitCode !== null ? `Docker reports exit code ${p.exitCode}, not a stop by Yard` : "not a stop by Yard";
	return `The box stopped unexpectedly: ${why}. Everything running in it ended; Yard starts it again when it is next needed.`;
}
