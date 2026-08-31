# Accessibility and device fit

Target: **WCAG 2.1 level AA**. A shop floor is not an office — the same screens
have to work for a planner on a 32-inch monitor, a supervisor on a tablet in
gloves, and an auditor driving entirely from the keyboard.

Verified automatically on every push by `tests/server-smoke.js`.

---

## Structure

* One `<h1>` per screen; no heading level is ever skipped (verified).
* Landmarks: `<nav aria-label="Main">`, `<main role="main">`, `<header role="banner">`.
* A skip link is the first thing Tab reaches.
* `<html lang="en">`.
* Every interactive control has an accessible name — icon-only buttons carry
  `aria-label`, every input has a `<label for>` (verified across all 46 screens).
* The current page carries `aria-current="page"`.

## Keyboard

Everything is reachable and operable without a mouse.

| Key | Action |
| --- | --- |
| `⌘K` / `Ctrl K` | command palette — screens, work orders, items, IMEIs, commands |
| `g` then `d` `w` `f` `q` `a` `s` `t` `i` | jump to dashboard, work orders, floor, NCR, analytics, system, terminal, inventory |
| `/` | focus the search box on the current screen |
| `r` | refresh the current screen |
| `?` | keyboard shortcut sheet |
| `Escape` | close the top-most dialog |
| `Tab` / `Shift Tab` | move between controls; focus stays inside an open dialog |

Dialogs trap focus while open and return it to whatever opened them (verified).
Focus outlines appear as soon as the keyboard is used, and can be pinned on
permanently.

## Announcements

Other people's changes arrive continuously, which is disorienting if it happens
silently. A polite live region announces connection state changes and screen
changes; errors use `role="alert"`; toasts sit in a `role="status"` region.

The interface never re-renders underneath an open dialog — a remote change
while someone is mid-form defers until the form closes.

## Display preferences

**Account menu → Display & accessibility**, or `⌘K` → "Display". Saved per
browser and applied before first paint, so nothing flashes.

| Preference | Options |
| --- | --- |
| Theme | dark, light |
| Contrast | standard, high |
| Text size | 90 % – 150 % |
| Density | comfortable, compact |
| Display scale | desktop, tablet, shop floor |
| Motion | follow the system, reduced |
| Focus outline | on keyboard use, always |
| Link underlines | off, on |

**High contrast** redefines the whole token set — foreground, background,
border, accent and status colours — for both light and dark, and adds borders
to badges and tags so status is never carried by colour alone.

**Shop floor scale** raises the base size and gives every control a 44 px
minimum touch target (verified), for gloved hands on a wall-mounted tablet.

**Reduced motion** follows `prefers-reduced-motion` by default and can be forced
on; it collapses every animation and transition rather than merely shortening
them.

## Colour

No status is conveyed by colour alone — every badge carries its text, every
chart series is labelled, and control-chart violations are annotated as well as
coloured. The high-contrast palette pushes every foreground/background pair past
the AA ratio; the standard palette meets AA for body text and UI components.

## Devices

Verified at 390 px (phone), 820 px (tablet) and 1920 px (desktop) with no
horizontal overflow at any width. Wide content — grids, Gantt charts, control
charts — scrolls inside its own container rather than pushing the page sideways.
Coarse-pointer devices get larger targets automatically. There is a print
stylesheet, so any screen prints as a clean report.

## Installable app

The hosted build is a progressive web app: web manifest, standalone display,
maskable icon, and jump-list shortcuts to the command centre, station terminal,
live floor and work orders.

The service worker caches only the shell. **API traffic is never cached** — a
stale work-order quantity is worse than no answer — so a tablet that loses
Wi-Fi opens instantly and shows a clear offline state rather than a browser
error page, and writes stay blocked until the connection returns.

## What is not claimed

* Not audited against a screen reader end to end. The structure, names, roles
  and live regions are correct and machine-verified, but JAWS/NVDA/VoiceOver
  transcripts have not been recorded.
* The scheduling Gantt and the SPC control charts are visual by nature. Both
  have a tabular equivalent reachable from the same screen; the charts
  themselves are labelled but are not a full substitute.
* No AAA contrast claim outside high-contrast mode.
