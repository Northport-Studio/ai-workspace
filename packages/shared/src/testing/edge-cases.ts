/**
 * Inputs nobody designed for, in one place: the unit tests run the shared helpers over them, the monkey seed
 * (`apps/web/scripts/seed.ts` → `seedMonkey`) puts them in a workspace, and `e2e/monkey.test.ts` types and drops
 * them through the interface. Each case has an `id` (used in shot and test names) and says `why` it is here.
 *
 * Plain data, no imports: bun scripts, browser tests and unit tests all load it.
 */

export interface EdgeCase {
	id: string;
	value: string;
	why: string;
}

/** Contract limits the length cases are built from (packages/shared/src/contract). */
export const EDGE_LIMITS = { projectTitle: 80, workspaceName: 60, orgName: 60, personName: 80, comment: 8000, instructions: 20_000 } as const;

const word = (n: number) => "Supercalifragilisticexpialidocious".repeat(Math.ceil(n / 34)).slice(0, n);
const sentence = (n: number) => "The quick brown fox jumps over the lazy dog. ".repeat(Math.ceil(n / 45)).slice(0, n).trimEnd().padEnd(n, "x");

export const EDGE_LENGTH: EdgeCase[] = [
	{ id: "one-char", value: "a", why: "the shortest title the contract accepts" },
	{ id: "project-title-max", value: sentence(EDGE_LIMITS.projectTitle), why: "a project title at its 80-character max" },
	{ id: "project-title-over", value: sentence(EDGE_LIMITS.projectTitle + 1), why: "one past the project title max: refused, not a 500" },
	{ id: "name-max", value: sentence(EDGE_LIMITS.workspaceName), why: "a workspace or org name at its 60-character max" },
	{ id: "person-name-max", value: sentence(EDGE_LIMITS.personName), why: "a person's name at its 80-character max" },
	{ id: "comment-max", value: sentence(EDGE_LIMITS.comment), why: "a comment at its 8000-character max" },
	{ id: "note-20k", value: sentence(20_000), why: "a 20 000-character note body" },
];

export const EDGE_LONG_WORDS: EdgeCase[] = [
	{ id: "long-word", value: word(200), why: "200 characters with nowhere to break" },
	{ id: "long-url", value: `https://example.com/${"a1b2c3d4e5/".repeat(18)}index.html?query=${"x".repeat(60)}`, why: "a long URL with no spaces" },
	{ id: "long-path", value: `apps/${"very-deeply-nested-folder/".repeat(8)}component-with-a-long-name.svelte`, why: "a long file path" },
	{ id: "hex-hash", value: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08", why: "a 64-character hash" },
];

export const EDGE_EMPTYISH: EdgeCase[] = [
	{ id: "empty", value: "", why: "nothing at all" },
	{ id: "spaces", value: "   ", why: "whitespace only: trims to nothing" },
	{ id: "newlines", value: "\n\n\n", why: "newlines only" },
	{ id: "zero-width", value: "​", why: "a zero-width space: looks empty, is not" },
	{ id: "dash", value: "-", why: "a lone dash: slugs to nothing" },
	{ id: "dot", value: ".", why: "a lone dot" },
];

export const EDGE_SCRIPTS: EdgeCase[] = [
	{ id: "cjk", value: "日本語のタイトル", why: "CJK only: no Latin letters for a slug" },
	{ id: "rtl-mixed", value: "مرحبا Yard שלום world", why: "right-to-left mixed with Latin" },
	{ id: "rtl-override", value: "‮evil.exe", why: "the right-to-left override character" },
	{ id: "zalgo", value: "Z̴̡̛a̷̢͝l̶̨̛g̵̡̛o̸̢͠ title", why: "stacked combining marks draw outside the line box" },
	{ id: "zwj-family", value: "👩‍👩‍👧‍👦 team", why: "a ZWJ emoji sequence: one glyph, many code points" },
	{ id: "emoji-only", value: "🚀🚀🚀", why: "emoji only" },
	{ id: "flags", value: "🇩🇪🇯🇵🇧🇷", why: "regional indicator pairs" },
	{ id: "accented", value: "Ünïcödé façade", why: "accented Latin: should slug to its plain letters" },
];

export const EDGE_MARKUP: EdgeCase[] = [
	{ id: "script-tag", value: "<script>alert(1)</script>", why: "must render as text" },
	{ id: "img-onerror", value: '<img src=x onerror="window.__monkeyXss=1">', why: "must render as text, never as an image" },
	{ id: "markdown", value: "**bold** _x_ # heading", why: "Markdown in a plain-text field" },
	{ id: "yard-ref", value: "[[block:blk_x]](label)", why: "a spec reference in a title" },
	{ id: "mention", value: "@alex", why: "a mention in a title" },
	{ id: "template", value: "{{env.HOST}}", why: "a monitor template" },
	{ id: "js-template", value: "${x}", why: "a JavaScript template" },
];

export const EDGE_PUNCTUATION: EdgeCase[] = [
	{ id: "version", value: "Release v2.0 of the app", why: "a dot that does not end a sentence" },
	{ id: "slashes", value: "a/b\\c", why: "path separators in a title" },
	{ id: "dots", value: "..", why: "a parent-directory name" },
	{ id: "reserved", value: "CON", why: "a reserved device name on Windows" },
	{ id: "quotes", value: `"quoted" 'single' \`tick\``, why: "quotes and backticks" },
];

/** Every text case, flattened. */
export const EDGE_TEXT: EdgeCase[] = [...EDGE_LENGTH, ...EDGE_LONG_WORDS, ...EDGE_EMPTYISH, ...EDGE_SCRIPTS, ...EDGE_MARKUP, ...EDGE_PUNCTUATION];

/** Titles a project, note or link can be given (the contract trims them and wants at least one character). */
export const EDGE_TITLES: EdgeCase[] = EDGE_TEXT.filter((c) => c.value.trim().length > 0 && c.value.length <= EDGE_LIMITS.projectTitle);

export interface EdgeFileName extends EdgeCase {
	/** The extension that must survive, lower-cased; null for a name without one. */
	ext: string | null;
}

export const EDGE_FILE_NAMES: EdgeFileName[] = [
	{ id: "emoji-stem", value: "🎉🎉.png", ext: "png", why: "the stem cleans away entirely" },
	{ id: "dotfile", value: ".env", ext: null, why: "a dotfile: the leading dot is the whole name" },
	{ id: "dot-dot-png", value: "..png", ext: "png", why: "leading dots before the extension" },
	{ id: "spaces", value: "name with   spaces.PNG", ext: "png", why: "runs of spaces and an upper-case extension" },
	{ id: "double-ext", value: "file.tar.gz", ext: "gz", why: "two extensions" },
	{ id: "very-long", value: `${"x".repeat(300)}.png`, ext: "png", why: "longer than the 120-character limit" },
	{ id: "cjk", value: "日本語.png", ext: "png", why: "non-Latin letters" },
	{ id: "rtl-override", value: "‮gnp.exe", ext: "exe", why: "the right-to-left override hides the real extension" },
	{ id: "no-ext", value: "README", ext: null, why: "no extension" },
	{ id: "upper-ext", value: "PHOTO.JPG", ext: "jpg", why: "an upper-case extension" },
	{ id: "path", value: "a/b\\c.png", ext: "png", why: "separators: only the last segment is kept" },
	{ id: "reserved", value: "CON.png", ext: "png", why: "a reserved device name on Windows" },
];

export interface EdgeImage {
	id: string;
	/** File under `e2e/fixtures/monkey/`. */
	file: string;
	/** Whether a browser can draw it. */
	renders: boolean;
	why: string;
}

export const EDGE_IMAGES: EdgeImage[] = [
	{ id: "one-pixel", file: "one-pixel.png", renders: true, why: "1×1: the smallest image" },
	{ id: "panorama", file: "panorama.png", renders: true, why: "8000×40: very wide" },
	{ id: "tower", file: "tower.png", renders: true, why: "40×8000: very tall" },
	{ id: "transparent", file: "transparent.png", renders: true, why: "fully transparent: draws nothing" },
	{ id: "animated", file: "animated.gif", renders: true, why: "an animated GIF" },
	{ id: "exif-rotated", file: "exif-rotated.jpg", renders: true, why: "EXIF orientation 6: stored sideways" },
	{ id: "no-size-svg", file: "no-size.svg", renders: true, why: "an SVG with a viewBox and no width or height" },
	{ id: "scripted-svg", file: "scripted.svg", renders: true, why: "an SVG with a <script>: must never run" },
	{ id: "zero-bytes", file: "zero-bytes.png", renders: false, why: "an empty file named .png" },
	{ id: "text-not-image", file: "text-not-image.png", renders: false, why: "a text file named .png" },
	{ id: "heic", file: "photo.heic", renders: false, why: "HEIC: no browser support" },
];
