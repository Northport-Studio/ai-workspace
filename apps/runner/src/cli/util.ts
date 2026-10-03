/** Small helpers the `yard` CLI's commands share. */

/** The hosted Yard. `--api` / `YARD_API_URL` point the CLI at another instance. */
export const DEFAULT_API_URL = "https://api.useyard.app";

export const say = (line: string) => console.log(line);
export const fail = (line: string) => console.error(`yard: ${line}`);

export function arg(name: string): string | undefined {
	const i = process.argv.indexOf(name.length === 1 ? `-${name}` : `--${name}`);
	return i > -1 ? process.argv[i + 1] : undefined;
}
export const has = (name: string) => process.argv.includes(`--${name}`);

/** Positional arguments after the command words, skipping `--flag value` pairs. */
export function positionals(skip: number, flagsWithValues: string[] = []): string[] {
	const out: string[] = [];
	const args = process.argv.slice(2 + skip);
	for (let i = 0; i < args.length; i++) {
		const a = args[i]!;
		if (a.startsWith("--")) {
			if (flagsWithValues.includes(a.slice(2))) i++;
			continue;
		}
		out.push(a);
	}
	return out;
}
