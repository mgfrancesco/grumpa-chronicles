# Grumpa's Chronicle

A history game Matthew is building for his father, "Grumpa" (late 70s). Grumpa is the most knowledgeable person on Roman history Matthew knows, holds a PhD in economics, reads Latin, speaks Italian as his first language and some French. He plays on an iPhone and a computer. Full design: `docs/spec.md` (snapshot of the live spec doc linked at its top).

The one thing that matters most: **accuracy**. Grumpa will catch a fabricated or garbled detail immediately, and one such error costs the game its credibility. Every rule below serves that.

## How the repo is laid out

- `index.html`, `css/`, `js/` — the engine. Plain HTML, CSS and ES modules. No build step, no framework, no npm dependencies at runtime. GitHub Pages serves the repo root.
- `content/` — all game content as JSON. `content/index.json` lists wings, campaigns and scene files. Schema: `content/SCHEMA.md`.
- `art/` — SVG art (Grumpa portraits live in `js/art.js` as functions so outfits can vary).
- `tools/apps-script/` — the Google Apps Script that receives disputes and syncs saves. Setup: `docs/setup.md`.
- `.claude/agents/` — `researcher` drafts content; `checker` verifies it independently.

Run locally: `python3 -m http.server 8000` from the repo root, then open http://localhost:8000. Test at iPhone size (390×844) and desktop.

## Content rules (non-negotiable)

1. Every factual statement carries `cites`: an ancient author with book.chapter(.section), a corpus number (CIL, ILS, RRC, P.Oxy., Tab. Vindol.), or a named modern study with year. No citation, no claim.
2. Every statement carries a `confidence`: `attested` (a source says it), `inferred` (scholarly inference from sources), `reconstructed` (modern reconstruction), `counterfactual` (game invention, always labelled on screen).
3. Never invent a citation, inscription number, quotation, name or figure. If you cannot find it in a source you have actually opened, leave it out.
4. Ancient numbers are reported as ancient numbers ("Livy gives…"), and where sources disagree both are shown.
5. Scholarly disputes are shown as named positions, not resolved silently.
6. Latin quotations come from the Latin text, checked against Perseus (the PerseusDL `canonical-latinLit` repo on GitHub is reachable from the shell; its OCR has errors such as `ranus` for `manus`, so correct obvious typos and say so in `verified.notes`). Every quotation carries an English rendering, Roberts 1912 or ours: Roberts 1912 (public domain) for Livy, marked `"en_src": "Roberts 1912"`, or our own, marked `"ours"`. The game shows the original, with English on tap; there is no Italian rendering. Never paste a modern copyrighted translation.
7. Nothing ships with `"status": "draft"`. A scene becomes `"checked"` only after the `checker` agent has verified every cite against a source it opened, and its findings are fixed. Record the check in `verified`.
8. Each scene needs at least one Tier 2 or Tier 3 fact (see spec, Content depth standard).

## Writing style

- Dry, precise, plain prose. Short sentences. Grumpa is treated as the most learned man in the room.
- Latin terms he would know stay in Latin without gloss (sponsio, fetiales, consilium).
- No "it's not X, it's Y" constructions. No exclamation marks. No cute narration.
- Counterfactual consequences are short, plausible, and say plainly that no source tests them.
- Voice: briefs, decision prompts and option consequences are told in the scene's own voice, in the moment ("The Romans are content with the skirmishes. Your leaders are not."), not as "Livy says…". The source sits behind the † (the block's `cites`). Name an author only where accounts disagree, and then in the reveal ("What happened") or a Codex card, as named positions. Where dropping the author would make a claim sound firmer than the source (a figure, a rumour, a motive the source only guesses at), keep the hedge in the scene's voice ("It is said…", "Some say…"). Option `kind_note`s are short tags: "What the Samnites did", "Diodorus' version", "No Samnite is recorded proposing this".
- Keep the text between decisions short: 3–5 short paragraphs per brief or reveal step. Detail goes into Codex cards, but anything a decision or quotation depends on stays in the scene.

## Workflow for new content

1. `researcher` agent drafts the scene or card set into `content/` with status `draft`, saving the source text it used under `sources/` notes in its report.
2. `checker` agent (fresh context, did not write it) verifies every claim and quotation and returns a list of failures.
3. Fix or cut every failure, then have the checker re-verify the changed blocks. Set `status: "checked"`, fill `verified`, and run `python3 tools/validate.py` (must pass).
4. Matthew reviews in the browser, then commits and pushes. Do not push without Matthew's say-so.

## Grumpa's disputes

Disputes arrive in Matthew's Google Sheet (see `docs/setup.md`). To process them: for each, find the card or scene by id, check the dispute against sources, and propose one of three outcomes to Matthew: (a) Grumpa is right, so correct the content and add `"ruling": {"by": "Grumpa", "date": …, "note": …}`; (b) genuine scholarly disagreement, so add his view as a named position; (c) sources are against him, so keep the content and draft a short note explaining why. Matthew decides.

## Art

Grumpa: white hair parted to the side, round dark-framed glasses, hook nose, fair skin, solid blocky build (squarer and less round than his avatar in Lucia's game, `mgfrancesco/lucia-adventures`). Dressed correctly for each wing and rank. Flat vector style in each wing's period idiom (see spec).

Diagrams and maps: every scene carries at least one drawn diagram or map wherever a source describes ground, a route or march, a battle order, an object, or a procedure closely enough to draw (the trap at the Caudine Forks, Livy's Samnite shield, a night march, the fetial rite). Photos are welcome but do not replace a diagram where one is possible. Place it where every player sees it (a brief or reveal), unless it belongs to a card's subject.
- Draw it as SVG in `art/scenes/` (or `art/cards/` for a card), by hand or with a script in `tools/maps/`, in the flat style and parchment palette of `art/scenes/caudine-trap.svg`: 760-wide viewBox, serif labels at 19 px or more, `role="img"` and an `aria-label`.
- Draw only what the source says. Where it is silent (scale, direction, which side, numbers), leave it out or mark it as ours in the caption. The caption says it is a diagram of the source's words, names what is our guess, cites the passage, and gives alt text; confidence is `reconstructed`.
- Real sites on maps come from Pleiades (ids in the cites); unlocated places are labelled boxes, never points. The checker verifies a drawing element by element against its passage, like any other claim, and it is looked at in an iPhone screenshot before it ships.

### When a diagram earns steps

Build a diagram in steps (`figure.steps`, see `content/SCHEMA.md`) only for a set piece where the sequence is the point: the reader cannot understand it from the finished picture without knowing what happened first (the Romans entering the Caudine trap and finding both ends shut; a battle line that changes as reserves come in; the stages of a rite). Follow the source's own order, one step per thing the source says happened, and cite each step to its sentence. Do not step a map, a single object, a plan, or anything whose order would be our invention. Everything else stays static.

## Readability (hard rules)

Body text ≥ 20 px with a size control to 28 px; serif for reading; high contrast; tap targets ≥ 48 px; no swipes, drags, double-taps or timers; autosave after every choice.
