/**
 * A QR code as lines of text for a terminal (`yard app links --qr`): two rows of modules per line with the half-block
 * characters, so it stays square in most fonts. Terminals draw text light on dark, so the light modules (and the quiet
 * zone around the code) are the blocks: a phone's camera reads it like dark on light.
 */
import { encode } from "uqr";

export function qrText(text: string): string[] {
	const rows = encode(text, { ecc: "L", border: 2 }).data;
	const light = (y: number, x: number) => !(rows[y]?.[x] ?? false);
	const lines: string[] = [];
	for (let y = 0; y < rows.length; y += 2) {
		let line = "";
		for (let x = 0; x < rows[y]!.length; x++) {
			const top = light(y, x);
			const bottom = y + 1 < rows.length ? light(y + 1, x) : true;
			line += top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " ";
		}
		lines.push(line);
	}
	return lines;
}
