# Motion

Motion confirms an action; it never decorates. Short, one curve.

| Token | JSON `motion` | Value | Use |
|---|---|---|---|
| `--t-fast` | `fast` | 80ms | Hover and press on controls (background, box-shadow, transform) |
| `--t` | `base` | 120ms | Menus and the bulk bar opening (`p-pop`), scrims fading (`p-fade`) |
| `--ease` | `ease` | `cubic-bezier(.2,.7,.2,1)` | Every transition |

Fixed durations in `web/css` (not tokens, used only where named):

| Where | Duration |
|---|---|
| Toast in (`p-toast-in`) | 160ms `--ease` |
| Dialog in (`p-pop`) | 140ms `--ease` |
| Phone sheet in (`p-sheet-in`) | 200ms `--ease` |
| Skeleton shimmer / indeterminate progress | 1.4s / 1.2s |
| Phone push list -> detail (`.p-push`) | 240ms `--ease` |
| Spinner rotation (`p-spin`) | 0.7s (button), 1s (`.p-i.spin`), linear |
| Status pulse (`.p-status.pulse`) | 1.6s ease-in-out |

Timers in `web/pane.js`:

| Behaviour | Delay |
|---|---|
| Tooltip shows | 450ms |
| Hover preview shows / hides | 380ms / 220ms |
| Toast auto-dismiss | 6s, 2.5s after the pointer leaves |
| Toast leave | 150ms |

Rules:

- A menu moves 2px and fades in; it never slides far or scales.
- Pressing a button moves it down 0.5px; size never changes.
- No motion on static specimens (`.p-menu.static`, `.p-toasts.static` turn animation off).
- React Native uses the same `motion` values from `tokens/`.
