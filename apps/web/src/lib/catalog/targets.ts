/** Pages the screenshot capture knows about. Plain data so bun scripts can import it. */
export interface CaptureTarget {
	id: string;
	path: string;
	/** Selector that must be visible before the shot is taken. */
	waitFor: string;
	/** Needs a signed-in session and seeded data (captured by the e2e stack, not the static build). */
	needsStack?: boolean;
}

export const VIEWPORTS = [
	{ id: "desktop", width: 1440, height: 900 },
	{ id: "mobile", width: 390, height: 844 },
] as const;

export const CAPTURE_TARGETS: CaptureTarget[] = [
	{ id: "design-system", path: "/design-system", waitFor: "[data-component='Button']" },
	{ id: "design-system-primitives", path: "/design-system?section=primitives", waitFor: "[data-component='Button']" },
	{ id: "design-system-controls", path: "/design-system?section=controls", waitFor: "main" },
	{ id: "design-system-app", path: "/design-system?section=app", waitFor: "main" },
	{ id: "design-system-canvas", path: "/design-system?section=canvas", waitFor: "main" },
	{ id: "design-system-container", path: "/design-system?section=container", waitFor: "main" },
];
