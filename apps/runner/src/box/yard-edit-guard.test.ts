import { describe, expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { DENIAL, verdict } from "../../../../docker/box/yard-edit-guard.ts";

/**
 * Claude Code's edit guard (`docker/box/yard-edit-guard.ts`): a Bash command that runs Python which rewrites files is
 * denied; Python that only reads or computes, and everything else, runs.
 */
const GUARD = join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "yard-edit-guard.ts");

const DENIED: Record<string, string> = {
	"inline open(…, 'w')": `python3 -c "open('a.ts','w').write(s)"`,
	"heredoc with write_text": `python3 - <<'EOF'\nfrom pathlib import Path\nPath('a.ts').write_text(Path('a.ts').read_text().replace('a', 'b'))\nEOF`,
	"heredoc with mode='a'": `python3 <<'EOF'\nf = open(p, mode='a'); f.write(s)\nEOF`,
	"a .py file written and run in one command": `cat > x.py <<'EOF'\nimport re\nsrc = open('a.ts').read()\nopen('a.ts', 'w').write(src.replace('x', 'y'))\nEOF\npython3 x.py`,
	"the same, joined with ;": `cat > /tmp/x.py <<'EOF'\np = 'a.ts'\nwith open(p, "w") as f:\n    f.write("x")\nEOF\ncd app; python3 /tmp/x.py && rm /tmp/x.py`,
	"cd, an assignment and a full path": `cd app && FOO=1 /usr/bin/python3 -c "import pathlib; pathlib.Path('a').write_text('b')"`,
	"python3.12 with options": `python3.12 -u -X utf8 -c "with open('a', 'w+') as f: f.write('x')"`,
	"Path.open('w')": `python3 -c "from pathlib import Path; Path('a').open('w').write('x')"`,
	"a heredoc piped in": `cat <<'EOF' | python3\nopen('a', 'w').write('x')\nEOF`,
	"a .py file written with tee": `tee fix.py >/dev/null <<'EOF'\nopen('a', 'wb').write(b'x')\nEOF\npython fix.py`,
	"inside a command substitution": `out=$(python3 -c "open('a','w').write('x'); print(1)")`,
	"write_bytes": `env PYTHONPATH=. python3 -c 'import pathlib; pathlib.Path("a").write_bytes(b"x")'`,
};

const ALLOWED: Record<string, string> = {
	"computing": `python3 -c "print(1+1)"`,
	"reading stdin": `cat a.json | python3 -c "import json,sys; print(json.load(sys.stdin))"`,
	"reading a file": `python3 -c "print(open('a.txt').read())"`,
	"open with mode 'r'": `python3 -c "print(open('a.txt', 'rb').read())"`,
	"writing to stdout": `python3 -c "import sys; sys.stdout.write('x'); sys.stderr.write('y'); sys.stdout.buffer.write(b'z')"`,
	"printing into a redirect": `python3 -c "import json; print(json.dumps({'a': 1}))" > out.json`,
	"a .py file that only computes": `cat > x.py <<'EOF'\nimport json\nprint(json.load(open('a.json'))['n'] * 2)\nEOF\npython3 x.py`,
	"a script not written in this command": `python3 tools/gen.py`,
	"a module": `python3 -m http.server 4173`,
	"python in a commit message": `git commit -m "stop python3 -c open('x','w')"`,
	"python in a quoted message after ;": `echo "done; python3 -c open('x','w').write(1)"`,
	"a Markdown file that mentions python": `cat > notes.md <<'EOF'\nRun python3 -c "Path('a').write_text('b')" to fix it.\nEOF`,
	"yard edit with Python in its text": `yard edit <<'EOF'\n<<<<edit a.md\npython3 -c "open('a','w').write(s)"\n====edit\nuse yard edit\n>>>>edit\nEOF`,
	"sed": `sed -i 's/a/b/' x.ts`,
	"node writing a file": `node -e "require('fs').writeFileSync('a', 'b')"`,
	"a pip install": `python3 -m pip install -r requirements.txt`,
	"a venv python reading": `.venv/bin/python -c "import sys; print(sys.version)"`,
};

/** The hook as Claude Code runs it, with a PATH that has bun on it and no python. */
function hook(input: string) {
	const res = Bun.spawnSync(["bun", GUARD], { stdin: Buffer.from(input), env: { PATH: dirname(process.execPath) } });
	return { code: res.exitCode, out: res.stdout.toString(), err: res.stderr.toString() };
}

describe("the edit guard", () => {
	for (const [name, command] of Object.entries(DENIED)) test(`denies: ${name}`, () => expect(verdict(command)).toBe(DENIAL));
	for (const [name, command] of Object.entries(ALLOWED)) test(`allows: ${name}`, () => expect(verdict(command)).toBeNull());

	test("the denial points to the edit tool and yard edit", () => {
		expect(DENIAL).toContain("yard edit");
		expect(DENIAL).toContain("edit tool");
		expect(DENIAL).toContain("write tool");
	});

	test("as a hook: a denial is Claude Code's PreToolUse JSON, anything else is silent, and it needs no Python", () => {
		const denied = hook(JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: DENIED["a .py file written and run in one command"] } }));
		expect(denied.code).toBe(0);
		expect(JSON.parse(denied.out)).toEqual({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: DENIAL } });
		expect(hook(JSON.stringify({ tool_name: "Bash", tool_input: { command: "python3 -c 'print(1)'" } }))).toEqual({ code: 0, out: "", err: "" });
		// What it cannot read never blocks a command.
		for (const input of ["", "not json", "null", JSON.stringify({ tool_input: { command: 3 } })]) expect(hook(input)).toEqual({ code: 0, out: "", err: "" });
	});
});
