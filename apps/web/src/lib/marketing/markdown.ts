/** Front matter of the Markdown pages built into the site: the legal documents (`docs/legal`) and the product docs (`docs/public`). */

/** The small part of YAML the front matter uses: `key: value` scalars and one-level `- item` lists. */
export function parseFrontMatter(source: string, file: string): { data: Record<string, string | string[]>; body: string } {
	source = source.replace(/\r\n/g, "\n");
	const match = source.match(/^---\n([\s\S]*?)\n---\n?/);
	if (!match) throw new Error(`${file}: no front matter`);
	const data: Record<string, string | string[]> = {};
	let list: string[] | null = null;
	for (const line of match[1]!.split("\n")) {
		if (!line.trim()) continue;
		const item = line.match(/^\s+-\s+(.*)$/);
		if (item) {
			if (!list) throw new Error(`${file}: list item outside a list: ${line}`);
			list.push(unquote(item[1]!));
			continue;
		}
		const pair = line.match(/^([a-zA-Z]+):\s*(.*)$/);
		if (!pair) throw new Error(`${file}: cannot read front matter line: ${line}`);
		if (pair[2] === "") data[pair[1]!] = list = [];
		else {
			data[pair[1]!] = unquote(pair[2]!);
			list = null;
		}
	}
	return { data, body: source.slice(match[0].length) };
}

const unquote = (value: string): string => (/^".*"$/.test(value) ? JSON.parse(value) : value);
