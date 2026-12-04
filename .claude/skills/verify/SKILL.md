---
name: verify
description: End-to-end check of gaplee.space before a commit or push. Starts the site locally, opens the changed pages in the browser pane at 375px and desktop width, runs the main flows (inquiry form, plans sheet, service tabs, FAQ), checks for console and network errors, and runs the DESIGN.md done checks that can be automated. Use after any change under site/ or functions/, when asked to "verify", "check it works", "test the site", or before /code-review and pushing.
---

# Verify gaplee.space

Static HTML, no build step. `site/` is what Cloudflare Pages publishes; `functions/api/contact.js`
handles the inquiry form. `DESIGN.md` is locked and is the source of truth for what "right" looks
like. This skill only checks: it doesn't commit, push or deploy, and it fixes nothing without
asking.

## 1. Decide what changed

Run `git status --short` and `git diff --stat` (add `master...HEAD` on a branch). Map files to
routes:

| Changed file | Route(s) to check |
|---|---|
| `site/index.html` | `/` (all flows in step 4) |
| `site/card/index.html` | `/card/` |
| `site/privacy.html` | `/privacy.html` locally (`/privacy` on Pages) |
| `site/404.html` | any missing path, e.g. `/nope` (wrangler server only) |
| `site/_redirects`, `site/_headers` | wrangler server only; see step 2 |
| `functions/api/contact.js` | `/` form submit, on the wrangler server |
| `DESIGN.md`, `README.md`, `_parked/` only | nothing to open; say so and stop |

If nothing under `site/` or `functions/` changed, check `/` anyway when asked to verify.

## 2. Start a server

- **Page changes only:** `preview_start` with name `site` from `.claude/launch.json`
  (Python serving `site/` at http://127.0.0.1:5181). Don't use the `static` config: it serves
  the repo root, so the homepage sits at `/site/` and every absolute path breaks. The Python
  server has no redirects, headers, 404 page or `/api/contact`, so a form submit there gets a
  501 and shows the error state, which is useful.
- **Redirects, headers, 404 or the contact function changed:** run
  `npx --no-install wrangler pages dev --port 8788` in the background from the repo root and open
  http://127.0.0.1:8788. If wrangler isn't installed, ask before installing it.

**Never send a real inquiry.** Before using the wrangler server, check that `.dev.vars` does not
exist. With no `.dev.vars`, EmailJS rejects the request and nothing is sent. If it does exist,
don't submit the form unless the user says to in this conversation.

**Check you're looking at this site.** After the first load, confirm `document.title` starts
with "GapLee". Other projects run dev servers on nearby ports, and a cached service worker from
one of them can answer instead of your server (it happened on port 5174). If the title is wrong,
use a different free port.

## 3. Check every changed route, at two widths

For each route, at `resize_window` 375×812 (mobile) and then 1440×900:

1. Load it, then `read_console_messages` with `onlyErrors: true`. Any error fails the check,
   except the 501 or 500 from `/api/contact` after the form test in step 4.
2. `read_network_requests` with `urlPattern` set to your port (the list keeps requests from
   earlier pages in the tab): any 4xx or 5xx for a page asset (fonts, icons, og image) fails.
3. **Wait for the reveal animations before every screenshot.** Headings and sections fade in
   on load and on scroll. Wait about 2 seconds after a load or scroll, and up to 5 if
   `tabs_context` says the pane is hidden (a hidden pane runs throttled). A blank hero or
   half-drawn section in a screenshot usually means you shot too early: wait and retake it
   before calling it a bug.
4. Screenshot the top, then scroll through the page and screenshot each section. Look at every
   one. At 375px: nothing overflows sideways
   (`document.documentElement.scrollWidth <= innerWidth`), no text is clipped, and tap targets
   are at least 44px. The skip link (only shown on focus) and the hidden honeypot field
   `#f-trap` are allowed to be smaller. Watch for the floating back-to-top button covering form
   options near the bottom-right corner.
4. Spot-check the breakpoints in DESIGN.md: 720px (the "Email us" link appears in the bar) and
   960px (section nav, two columns).

The site is **light only** (DESIGN.md). Don't screenshot dark mode. Do one check with
`colorScheme: "dark"` that the page still renders light and nothing turns unreadable, then set it
back to light.

Reset with `resize_window` preset `desktop` when you're done.

## 4. Run the main flows on `/`

- **Inquiry form** (`#inquiry`): submit it empty. Each required field (Name, Company, Email,
  Message) shows its message in `--error` and gets `aria-invalid="true"`. Enter `not-an-email`
  in Email and check it's rejected. Then fill it in with obvious test data (name "Verify Test",
  email `test@example.com`) and submit. The button shows "Sending…" and is disabled. On the static
  server, the error box `#f-error` appears with the mailto link and the button comes back. Note
  that the success state (`#f-sent`) can't be reached locally without a real send. Say so; don't
  fake it.
- **Plans sheet** (`#plans` dialog): open it from the bar link. It slides up, page scroll is
  locked, and the URL shows `#plans`. Close it with Esc, then the Close button, then a click on
  the scrim. Press Esc with `computer` action `key`: a scripted `KeyboardEvent` can't close a
  native `<dialog>`, so it would look like a false failure. Pick a plan's button: the sheet closes, that project type is ticked in the form,
  and focus is on Name.
- **Service tabs** (`#svc-tabs`): click each tab, then use the arrow keys. Only one panel shows at
  a time, and `aria-selected` follows.
- **FAQ**: open two rows in turn. Only one stays open.
- **Keyboard**: Tab from the top through the bar and the first section. The focus ring is always
  visible (2px ink, gold on the night footer).

On `/card/`: the page loads, the `.vcf` download link points to
`/card/christian-baquilid.vcf`, and the buttons are at least 44px.

## 5. Automated done checks from DESIGN.md

Run these on the changed HTML files and report anything they find:

- **Colors outside the tokens:** this prints every hex or `rgb(a)` value outside the `:root`
  block, minus the two allowed ones (the `theme-color` meta and the GL logo SVG, which use the
  token values `#0a0a0a` and `#ffffff`). Any line it prints is a finding:

  ```sh
  awk '/:root *\{/{r=1} r{ if(/\}/) r=0; next } {print FNR": "$0}' <file> \
    | grep -E "#[0-9a-fA-F]{3,8}\b|rgba?\(" | grep -vE 'theme-color|fill="#0a0a0a"'
  ```
- **Banned words** (case-insensitive) in visible copy and alt text: elevate, seamless, unlock,
  supercharge, revolutionize, cutting-edge, game-changer, effortless, delve, robust, empower,
  leverage, world-class, "in today's fast-paced world".
- **Project bans:** `grep -oE "border-radius: *[^;]+"` finds nothing but `0`; gold (`--gold`)
  is never a text color on white; no education wording on `/`. Strip tags before searching for
  it, or every `class=` attribute matches:
  `sed 's/<[^>]*>/ /g' site/index.html | grep -niwE "class|classes|teacher|students?"`
  (hits inside HTML comments are fine).
- **Reduced motion:** motion is only added under the `motion` class, which is set when
  `prefers-reduced-motion: no-preference`. New animations must follow the same gate.

- [ ] **Design research and token check:** confirm `DESIGN.md` exists and zero hardcoded hex colors
  appear in component stylesheets outside root CSS variables (the color command above; any printed
  line is a finding).
- [ ] **Anti-slop audit:** display headings use the locked display font with tight tracking, and no
  banned fonts (`Inter`, `Roboto`, `Space Grotesk`), generic purple gradients or uniform icon-circle
  grids were introduced.
- [ ] **Responsive and interactive states:** all CSS grid tracks use `minmax(0, 1fr)` (no mobile
  overflow), touch targets are `>= 44px`, and interactive controls define `:focus-visible` and
  `:disabled` states.

Things this skill can't check, so list them as open in the report: the 3-second squint test,
"real content, nothing invented", and the `break-ui` worst-case data pass. Offer to run
`break-ui` on the form if the change touched it.

## 6. Report

Finish with a short report:

- **Server and routes:** which server, which routes, which widths.
- **Pass / fail per check** from steps 3 to 5, with a screenshot for every failure.
- **Not checked:** anything skipped and why (success state, squint test, and so on).

Stop the server you started (`preview_stop`, or stop the background wrangler process). Don't fix
anything you found unless the user asks. Suggest `/code-review` as the next step before a push.
