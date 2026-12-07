<script lang="ts">
	/**
	 * A view's `canvas`: draw steps (`canvasOps`: numbers, path strings, token colour names) replayed on a 2D canvas.
	 * No code from the view runs here; colours come from the theme's tokens. Stateless: the drawing is redone when the
	 * steps or the size change.
	 */
	import { CANVAS_COLOR_VARS, type CanvasOp } from "../../src/view/index.ts";

	interface Props {
		ops: CanvasOp[];
		width: number;
		height: number;
		/** What the drawing shows, for assistive technology. */
		title?: string;
		background?: "none" | "surface" | "subtle" | "bg";
	}

	let { ops, width, height, title, background = "none" }: Props = $props();

	function draw(canvas: HTMLCanvasElement, input: { ops: CanvasOp[]; width: number; height: number; background: string }) {
		const paint = ({ ops, width, height, background }: typeof input) => {
			const ratio = window.devicePixelRatio || 1;
			canvas.width = Math.round(width * ratio);
			canvas.height = Math.round(height * ratio);
			const ctx = canvas.getContext("2d");
			if (!ctx) return;
			const css = getComputedStyle(canvas);
			const color = (name: string | null) => (name ? css.getPropertyValue(CANVAS_COLOR_VARS[name as keyof typeof CANVAS_COLOR_VARS] ?? "").trim() || "transparent" : null);
			ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
			ctx.clearRect(0, 0, width, height);
			if (background !== "none") {
				ctx.fillStyle = color(background) ?? "transparent";
				ctx.fillRect(0, 0, width, height);
			}
			for (const op of ops) {
				ctx.globalAlpha = op.style.opacity;
				ctx.lineWidth = op.style.lineWidth;
				const fill = color(op.style.fill);
				const stroke = color(op.style.stroke);
				if (op.op === "text") {
					ctx.font = `${op.size}px ${css.fontFamily}`;
					ctx.textAlign = op.align === "center" ? "center" : op.align === "end" ? "right" : "left";
					if (fill) {
						ctx.fillStyle = fill;
						ctx.fillText(op.text, op.x, op.y);
					}
					continue;
				}
				let path: Path2D;
				if (op.op === "path") path = new Path2D(op.d);
				else {
					path = new Path2D();
					if (op.op === "rect") path.roundRect(op.x, op.y, op.w, op.h, op.r);
					else if (op.op === "circle") path.arc(op.x, op.y, op.r, 0, Math.PI * 2);
					else {
						op.points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
						if (op.closed) path.closePath();
					}
				}
				if (fill && !(op.op === "lines" && !op.closed)) {
					ctx.fillStyle = fill;
					ctx.fill(path);
				}
				if (stroke) {
					ctx.strokeStyle = stroke;
					ctx.stroke(path);
				}
			}
			ctx.globalAlpha = 1;
		};
		paint(input);
		return { update: paint };
	}
</script>

<canvas class="block h-auto w-full max-w-full" style={`aspect-ratio:${width}/${height};max-width:${width}px`} role="img" aria-label={title ?? "Drawing"} use:draw={{ ops, width, height, background }} data-view-canvas></canvas>
