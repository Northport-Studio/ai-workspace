/**
 * Claude Code's `PreToolUse` hook on Bash (merged into its settings by `CLAUDE_FIRST_RUN` in
 * `apps/runner/src/agent/adapters/claude.ts`): denies a command that runs Python which rewrites files, the throwaway
 * `str.replace` scripts that silently do nothing on a mismatch, and points the agent to its edit tool or `yard edit`.
 * Python that only reads or computes passes. Needs no Python itself.
 *
 * The Python it looks at: a `-c` argument, a heredoc (or here-string) fed to Python, the heredoc body of a file the
 * same command writes with `cat` or `tee` and then runs, and a heredoc piped into Python. It is a nudge against that
 * common pattern, not a boundary: `bash -c "python3 …"` or a script written in an earlier call go through.
 *
 * Reads the hook's JSON on stdin. A denial is printed as `hookSpecificOutput`; anything else (and anything it cannot
 * read) exits 0 with no output, so a fault here never blocks a command.
 */

export const DENIAL =
	"This command runs Python that rewrites files. Edit source with your edit tool for one or two edits, or with `yard edit` for more, in one call: every edit is checked, and nothing is written unless all of them match (`yard edit --help`). Use your write tool for a new file or a full rewrite. To generate a data file, print it and redirect with `>`.";

type Command = { words: string[]; heredocs: string[]; redirects: { op: string; target: string }[]; pipedFrom: Command | null };

const SEPARATORS = new Set([";", "&", "|", "(", ")", "\n"]);

/**
 * A small shell lexer: the simple commands of a command line, with their words unquoted, their redirections, and the
 * bodies of their heredocs. Command substitutions are lexed as commands of their own.
 */
export function commandsOf(text: string): Command[] {
	const out: Command[] = [];
	let cmd: Command = { words: [], heredocs: [], redirects: [], pipedFrom: null };
	let word: string | null = null;
	let pending: { delim: string; strip: boolean; cmd: Command }[] = [];
	let i = 0;
	const endWord = () => {
		if (word !== null) cmd.words.push(word);
		word = null;
	};
	const endCommand = (pipe: boolean) => {
		endWord();
		const done = cmd;
		if (done.words.length || done.redirects.length) out.push(done);
		cmd = { words: [], heredocs: [], redirects: [], pipedFrom: pipe ? done : null };
	};
	const append = (s: string) => {
		word = (word ?? "") + s;
	};
	/** A word after a redirection operator, quotes removed. */
	const readTarget = (): string => {
		while (text[i] === " " || text[i] === "\t") i++;
		let t = "";
		while (i < text.length && !/[\s;&|()<>]/.test(text[i]!)) {
			const c = text[i]!;
			if (c === "'" || c === '"') {
				const end = text.indexOf(c, i + 1);
				t += text.slice(i + 1, end === -1 ? text.length : end);
				i = end === -1 ? text.length : end + 1;
			} else if (c === "\\") {
				t += text[i + 1] ?? "";
				i += 2;
			} else {
				t += c;
				i++;
			}
		}
		return t;
	};
	while (i < text.length) {
		const c = text[i]!;
		if (c === "\n") {
			endCommand(false);
			i++;
			for (const h of pending) {
				const body: string[] = [];
				while (i < text.length) {
					const nl = text.indexOf("\n", i);
					const line = text.slice(i, nl === -1 ? text.length : nl);
					i = nl === -1 ? text.length : nl + 1;
					if ((h.strip ? line.replace(/^\t+/, "") : line) === h.delim) break;
					body.push(line);
				}
				h.cmd.heredocs.push(body.join("\n"));
			}
			pending = [];
		} else if (c === " " || c === "\t") {
			endWord();
			i++;
		} else if (c === "#" && word === null) {
			while (i < text.length && text[i] !== "\n") i++;
		} else if (c === "\\") {
			if (text[i + 1] !== "\n") append(text[i + 1] ?? "");
			i += 2;
		} else if (c === "'") {
			const end = text.indexOf("'", i + 1);
			append(text.slice(i + 1, end === -1 ? text.length : end));
			i = end === -1 ? text.length : end + 1;
		} else if (c === '"') {
			let s = "";
			i++;
			while (i < text.length && text[i] !== '"') {
				if (text[i] === "\\" && /["\\$`\n]/.test(text[i + 1] ?? "")) {
					s += text[i + 1];
					i += 2;
				} else s += text[i++];
			}
			append(s);
			i++;
		} else if (c === "$" && text[i + 1] === "'") {
			const end = text.indexOf("'", i + 2);
			const raw = text.slice(i + 2, end === -1 ? text.length : end);
			append(raw.replace(/\\(n|t|'|\\)/g, (_, e: string) => ({ n: "\n", t: "\t", "'": "'", "\\": "\\" })[e]!));
			i = end === -1 ? text.length : end + 1;
		} else if (c === "$" && text[i + 1] === "(") {
			let depth = 0;
			let j = i + 1;
			for (; j < text.length; j++) {
				if (text[j] === "(") depth++;
				else if (text[j] === ")" && --depth === 0) break;
			}
			const inner = text.slice(i + 2, j);
			out.push(...commandsOf(inner));
			append(`$(${inner})`);
			i = j + 1;
		} else if (c === ">" || c === "<" || (c === "&" && text[i + 1] === ">")) {
			// A file descriptor right before the operator (`2>`) is part of it, not a word.
			if (word !== null && /^\d+$/.test(word)) word = null;
			endWord();
			const op = /^(<<<|<<-|<<|>>|>&|<&|>\||&>>|&>|>|<)/.exec(text.slice(i))![0];
			i += op.length;
			const target = readTarget();
			if (op === "<<" || op === "<<-") pending.push({ delim: target, strip: op === "<<-", cmd });
			else if (op === "<<<") cmd.heredocs.push(target);
			else cmd.redirects.push({ op, target });
		} else if (SEPARATORS.has(c)) {
			const pipe = c === "|" && text[i + 1] !== "|";
			endCommand(pipe);
			i += c === text[i + 1] || (c === "|" && text[i + 1] === "&") ? 2 : 1;
		} else {
			append(c);
			i++;
		}
	}
	endCommand(false);
	// Heredocs whose body never ended run to the end of the text.
	return out;
}

const WRAPPERS = new Set(["env", "sudo", "exec", "time", "nohup", "command", "nice"]);
const PYTHON = /^python(\d+(\.\d+)?)?$/;
const OPTION_WITH_VALUE = new Set(["-W", "-X", "-Q"]);

/** The program a command runs and its arguments, past `VAR=value`, `env` and the like. */
function program(words: string[]): { name: string; args: string[] } | null {
	let k = 0;
	while (k < words.length) {
		const w = words[k]!;
		if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) k++;
		else if (WRAPPERS.has(w)) {
			k++;
			while (k < words.length && words[k]!.startsWith("-")) k++;
		} else break;
	}
	if (k >= words.length) return null;
	return { name: words[k]!.split("/").pop()!, args: words.slice(k + 1) };
}

/** Each piece of Python a command line runs, as far as it can be read from the line itself. */
export function pythonOf(text: string): string[] {
	const commands = commandsOf(text);
	// Files the same line writes from a heredoc: `cat > x.py <<'EOF'`, `tee x.py <<'EOF'`.
	const written = new Map<string, string>();
	const norm = (p: string) => p.replace(/^\.\//, "");
	for (const c of commands) {
		const p = program(c.words);
		if (!p || !c.heredocs.length) continue;
		if (p.name === "cat") for (const r of c.redirects) if (r.op === ">" || r.op === ">>" || r.op === ">|") written.set(norm(r.target), c.heredocs.at(-1)!);
		if (p.name === "tee") for (const a of p.args) if (!a.startsWith("-")) written.set(norm(a), c.heredocs.at(-1)!);
	}
	const code: string[] = [];
	for (const c of commands) {
		const p = program(c.words);
		if (!p || !PYTHON.test(p.name)) continue;
		let inline: string | null = null;
		let script: string | null = null;
		let module = false;
		for (let k = 0; k < p.args.length; k++) {
			const a = p.args[k]!;
			if (a === "-c") {
				inline = p.args[k + 1] ?? "";
				break;
			}
			if (a === "-m") {
				module = true;
				break;
			}
			if (OPTION_WITH_VALUE.has(a)) k++;
			else if (a === "-" || !a.startsWith("-")) {
				script = a;
				break;
			}
		}
		if (inline !== null) code.push(inline);
		else if (module) continue;
		else if (script && script !== "-") {
			const body = written.get(norm(script));
			if (body !== undefined) code.push(body);
		} else {
			// Python reads its program from stdin: a heredoc, a file written above, or what a heredoc pipes in.
			code.push(...c.heredocs);
			for (const r of c.redirects) if (r.op === "<" && written.has(norm(r.target))) code.push(written.get(norm(r.target))!);
			if (!c.heredocs.length && c.pipedFrom) code.push(...c.pipedFrom.heredocs);
		}
	}
	return code;
}

/** The arguments of the call that starts at `open` (just past its `(`), up to the matching `)`. */
function callArgs(code: string, open: number): string {
	let depth = 1;
	let quote: string | null = null;
	for (let j = open; j < code.length; j++) {
		const ch = code[j]!;
		if (quote) {
			if (ch === "\\") j++;
			else if (ch === quote) quote = null;
		} else if (ch === "'" || ch === '"') quote = ch;
		else if (ch === "(") depth++;
		else if (ch === ")" && --depth === 0) return code.slice(open, j);
	}
	return code.slice(open);
}

const WRITE_MODE = /[wax+]/;

/** Whether a piece of Python writes to files: `open(…, 'w')` and its kin, `write_text`, `write_bytes`, `.write(`. */
export function rewritesFiles(code: string): boolean {
	if (/\.write_(text|bytes)\s*\(/.test(code)) return true;
	if (/(?<!\bsys\.std(out|err)(\.buffer)?)\.write(lines)?\s*\(/.test(code)) return true;
	for (const m of code.matchAll(/(\.)?\bopen\s*\(/g)) {
		const args = callArgs(code, m.index! + m[0].length);
		const named = /\bmode\s*=\s*[rbuf]*(['"])([^'"]*)\1/.exec(args);
		if (named) {
			if (WRITE_MODE.test(named[2]!)) return true;
			continue;
		}
		// `Path(p).open('w')`: the mode is the first argument; `open(p, 'w')`: the second.
		const positional = m[1] ? /^\s*[rbuf]*(['"])([^'"]*)\1/.exec(args) : /^[^,]+,\s*[rbuf]*(['"])([^'"]*)\1/.exec(args);
		if (positional && WRITE_MODE.test(positional[2]!)) return true;
	}
	return false;
}

/** The reason to deny a Bash command, or null to let it run. */
export function verdict(command: string): string | null {
	return pythonOf(command).some(rewritesFiles) ? DENIAL : null;
}

if (import.meta.main) {
	try {
		const input = JSON.parse(await Bun.stdin.text()) as { tool_input?: { command?: unknown } };
		const command = input.tool_input?.command;
		const reason = typeof command === "string" ? verdict(command) : null;
		if (reason) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
	} catch {
		// Never block a command for a fault of the guard's own.
	}
	process.exit(0);
}
