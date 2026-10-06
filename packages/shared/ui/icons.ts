/** Inline icon paths on a 16×16 grid, drawn with a 1.5 stroke. No icon package. */
export const ICONS = {
	close: "M4 4l8 8M12 4l-8 8",
	check: "M3.5 8.5l3 3 6-7",
	plus: "M8 3v10M3 8h10",
	minus: "M3 8h10",
	"chevron-down": "M4 6l4 4 4-4",
	"chevron-right": "M6 4l4 4-4 4",
	"arrow-left": "M13 8H3M7 4L3 8l4 4",
	"arrow-right": "M3 8h10M9 4l4 4-4 4",
	gear: "M8 10.2a2.2 2.2 0 100-4.4 2.2 2.2 0 000 4.4zM8 1.8v1.6M8 12.6v1.6M2.6 4.4l1.3.9M12.1 10.7l1.3.9M2.6 11.6l1.3-.9M12.1 5.3l1.3-.9M1.8 8h1.6M12.6 8h1.6",
	terminal: "M2.5 3.5h11v9h-11zM5 6.5l2 1.5-2 1.5M8.5 10h2.5",
	branch: "M5 3v10M5 13a1.5 1.5 0 100-3M5 3a1.5 1.5 0 100 3M11 6a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM11 6c0 3-6 2-6 5",
	upload: "M8 11V3M5 6l3-3 3 3M3 12.5h10",
	link: "M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 013.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 014.5 9l1-1",
	folder: "M2 4.5h4l1.5 1.5H14v6.5H2z",
	file: "M4 2h5l3 3v9H4zM9 2v3h3",
	expand: "M9.5 2.5h4v4M13.5 2.5l-5 5M6.5 13.5h-4v-4M2.5 13.5l5-5",
	trash: "M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.5 8.5h6l.5-8.5",
	send: "M2.5 8l11-5-4 11-2-4.5z",
	/** An arrow turning into a line: push a queued message into the running turn (steer). */
	steer: "M3 3v3.5A3.5 3.5 0 006.5 10H13M10 7l3 3-3 3",
	stop: "M4.5 4.5h7v7h-7z",
	play: "M5 3.5l7 4.5-7 4.5z",
	archive: "M2.5 3.5h11v3h-11zM3.5 6.5v6h9v-6M6.5 9.2h3",
	paperclip: "M11.5 7l-4.2 4.2a2 2 0 01-2.8-2.8l5-5a1.3 1.3 0 011.9 1.9L6.6 10",
	/** Dictation. */
	mic: "M8 2.5a2 2 0 012 2V8a2 2 0 01-4 0V4.5a2 2 0 012-2zM4.5 7.5a3.5 3.5 0 007 0M8 11v2.5M6 13.5h4",
	copy: "M5.5 5.5h7v7h-7zM3.5 10.5v-7h7",
	search: "M7 11.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM10.5 10.5l3 3",
	bell: "M4 11V7.5a4 4 0 018 0V11l1 1.5H3zM6.5 13.5a1.5 1.5 0 003 0",
	/** A speech bubble: send feedback. */
	feedback: "M2.5 3.5h11v7.5h-6l-3 2.5v-2.5h-2zM5.5 6.5h5M5.5 8.5h3",
	user: "M8 8a2.7 2.7 0 100-5.4A2.7 2.7 0 008 8zM3 13.5c.5-2.5 2.5-3.7 5-3.7s4.500 1.2 5 3.700",
	logout: "M6.500 2.500h-3v11h3M10 5l3 3-3 3M13 8H6.500",
	refresh: "M13 8a5 5 0 11-1.500-3.600M13 2.500v2.800h-2.800",
	image: "M2.500 3.500h11v9h-11zM2.500 10.500l3-3 3 3 2-2 3 3M10.500 6.500a.800.800 0 100-1.600.800.800 0 000 1.600z",
	note: "M3.500 2.500h9v11h-9zM5.500 5.500h5M5.500 8h5M5.500 10.500h3",
	sparkle: "M8 2l1.300 3.700L13 7l-3.700 1.300L8 12l-1.300-3.700L3 7l3.700-1.300z",
	/** Seeing: "Show hidden" on the canvas. */
	eye: "M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 10a2 2 0 100-4 2 2 0 000 4z",
	lock: "M4.500 7.500h7v6h-7zM6 7.500V5.500a2 2 0 014 0v2",
	dots: "M4 8h.01M8 8h.01M12 8h.01",
	undo: "M5.500 3.500l-3 3 3 3M2.500 6.500H10a3.500 3.500 0 010 7H7.500",
	redo: "M10.500 3.500l3 3-3 3M13.500 6.500H6a3.500 3.500 0 000 7h2.500",
	pin: "M5.500 2.500h5M6.500 2.500v3.700L4.500 9.500h7l-2-3.300V2.500M8 9.500v4",
	// Four tiles in a grid: "Organize…" on the canvas.
	grid: "M2.500 2.500h4.500v4.500H2.500zM9 2.500h4.500v4.500H9zM2.500 9h4.500v4.500H2.500zM9 9h4.500v4.500H9z",
	grip: "M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01",
	/** The arrow the Select mode shows. */
	pointer: "M4 2.5l8 6-3.6.6 2.1 4.1-1.6.8-2.1-4.1L4 12.5z",
	/** The open hand the Hand mode shows. */
	hand: "M5.5 8V3.8a1 1 0 012 0V7.5M7.5 7V2.8a1 1 0 012 0V7.5M9.5 7.2V3.8a1 1 0 012 0V9c0 3-1.8 4.5-4 4.5-1.6 0-2.6-.7-3.6-2.2L2.6 9a1 1 0 011.6-1.2L5.5 9.5",
	// A window with one side pane drawn solid: the sidebar a button hides or brings back.
	"panel-left": "M4.5 3h7a2 2 0 012 2v6a2 2 0 01-2 2h-7a2 2 0 01-2-2V5a2 2 0 012-2zM5.5 3v10M4 4.5v7",
	"panel-right": "M4.5 3h7a2 2 0 012 2v6a2 2 0 01-2 2h-7a2 2 0 01-2-2V5a2 2 0 012-2zM10.5 3v10M12 4.5v7",
	/** A page with an arrow out of it: Upload on the canvas. */
	"file-up": "M4 2h5l3 3v9H4zM9 2v3h3M8 12V7.5M6 9.5l2-2 2 2",
	/** A broom: "Organize…" tidies the canvas. */
	broom: "M13 3L8.5 7.5M8.5 7.5l-2-1-4 4.5 4.5 2.5 2.5-4zM5 12.2l1.2-2.2M3.5 11.2l1.6-1.6",
	/** Two sliders: the canvas settings. */
	sliders: "M3 5h4M10 5h3M7 3.5v3M3 11h2M8 11h5M5 9.5v3",
	/** GitHub kinds, for link cards: a pull request, an issue, a commit. */
	"pull-request": "M4.5 2a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM4.5 5v6M4.5 11a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM11.5 11a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM11.5 11V6.5a2 2 0 00-2-2H7.5M9 3L7.5 4.5 9 6",
	issue: "M8 2.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM8 7.2a.8.8 0 100 1.6.8.8 0 000-1.6z",
	commit: "M8 5.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM1.5 8h4M10.5 8h4",
	github:
		"M8 1.500a6.500 6.500 0 00-2.050 12.670c.320.060.440-.140.440-.310v-1.100c-1.800.390-2.180-.870-2.180-.870-.300-.750-.720-.950-.720-.950-.590-.400.040-.390.040-.390.650.050 1 .670 1 .670.580.990 1.520.700 1.890.540.060-.420.230-.700.410-.870-1.440-.160-2.960-.720-2.960-3.210 0-.710.250-1.290.670-1.740-.070-.170-.290-.830.060-1.720 0 0 .550-.180 1.790.660a6.200 6.200 0 013.260 0c1.240-.840 1.790-.660 1.790-.660.350.890.130 1.550.060 1.720.420.450.670 1.030.670 1.740 0 2.500-1.520 3.050-2.970 3.210.230.200.440.600.440 1.210v1.790c0 .170.120.380.450.310A6.500 6.500 0 008 1.500z",
} as const;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];
