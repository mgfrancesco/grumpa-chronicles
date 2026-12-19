# Content schema

All content is JSON under `content/`. The engine reads `content/index.json`, then each scene file it lists.

## index.json

```json
{
  "wings": [
    {
      "id": "samnites",
      "title": "Samnites and Italic peoples",
      "dates": "c. 600–82 BC",
      "blurb": "One line for the shelf.",
      "palette": "samnite",
      "campaigns": [
        {
          "id": "caudium-sentinum",
          "title": "From the Caudine Forks to Sentinum",
          "release": "launch",
          "scenes": [
            { "id": "samnites-01-caudine-forks", "file": "scenes/samnites/caudine-forks.json", "title": "The Caudine Forks", "date": "321–320 BC" },
            { "id": "samnites-02-…", "title": "…", "planned": true }
          ]
        }
      ]
    }
  ],
  "lenses": [{ "id": "war", "title": "War and strategy" }]
}
```

A scene with `"planned": true` and no `file` shows as "in preparation".

Maps that the engine draws tappable places on are listed once under `maps`, with the same bounds the drawing script used (`[lon0, lon1, lat0, lat1]`, equirectangular, as in `tools/maps/*.py`):

```json
"maps": { "samnium": { "src": "art/scenes/samnite-campaign.svg", "bounds": [13.05, 15.55, 40.72, 41.85], "alt": "…", "credit": "Pleiades ids, coastline source" } }
```

A campaign with `"map": "samnium"` gets a campaign screen (`#/campaign/<id>`): the map with a marker for each scene that has a `site` (`{"label", "lon", "lat", "pleiades"}`, lit when the scene is finished), the scene list, and the record of Grumpa's counsel beside each decision's `outcome`.

## Scene file

```json
{
  "id": "samnites-01-caudine-forks",
  "wing": "samnites",
  "campaign": "caudium-sentinum",
  "title": "The Caudine Forks",
  "place": "Samnium",
  "date": "321–320 BC",
  "role": "Herennius Pontius",
  "outfit": "samnite-elder",
  "lenses": ["war", "law"],
  "status": "draft | checked",
  "verified": { "by": "checker agent", "date": "YYYY-MM-DD", "notes": "…" },
  "sources": { "Livy": { "label": "Livy, Ab urbe condita (Perseus)", "url": "…" } },

  "steps": [ <step>, … ],
  "cards": [ <card>, … ]
}
```

### Steps

Played in order. Kinds:

- `{"kind": "brief", "id", "speaker", "blocks": [<block>…]}` — narration or a character speaking.
- `{"kind": "decision", "id", "prompt", "options": [<option>…], "outcome": <block>, "map"?: {…}}` — Grumpa chooses; the chosen option's consequence is shown, and the choice is saved. `outcome` is one short block saying what was actually done; the campaign screen shows it beside his counsel. Optional `map` makes the decision answerable from a map: `{"id": "samnium", "places": [{"id", "label", "lon", "lat", "pleiades"}…], "caption": <block>}`; each option with a `place` is shown when that place is tapped. A place with no known site has no lon/lat: give `"unlocated": true`, the position of its drawn label box as `"at": [x%, y%]` and its size as `"box": [w%, h%]`, and never draw it as a point.
  Optional `stage` changes how a decision is presented; it is presentation only and adds no claims. Omit it for the plain layout.
  - `"stage": "letter"` with `"letter": {"blocks": ["b2-1"], "to": "your son"}`: the named blocks of an earlier brief are shown as a letter on parchment, and his chosen reply is shown sealed. Any Counterfactual tag stays visible.
  - `"stage": "council"` with `"council": {"seats": [{"label": "Samnites", "note": "with Gellius Egnatius", "you": true}, {"label": "Gauls"}…], "caption": "Who sat where is ours."}`: 2–4 seats round a table, his portrait at the seat marked `you`. Seat labels must name only parties the scene's own blocks already attest; never attribute an option to a seat unless a source does.
  - `"stage": "map"`: required exactly when the decision has a `map`. The plain list of options is always shown as well.
- `{"kind": "reveal", "id", "title", "blocks": [<block>…]}` — what happened, with sources.
- `{"kind": "cards", "id", "title", "cards": ["card-id", …]}` — the deeper cut; these cards unlock in the Codex.

### Block

```json
{
  "id": "unique-within-scene",
  "text": "Plain prose. No HTML.",
  "cites": ["Livy 9.3.6"],
  "confidence": "attested | inferred | reconstructed | counterfactual",
  "quote": { "la": "Latin", "en": "English", "en_src": "Roberts 1912 | ours", "cite": "Livy 9.3.12" }
}
```

Only the Counterfactual tag shows on the page; the confidence label, cites and `note` open from the small † after each passage.

`quote` is optional and is shown in the original only, with English on tap. There is no Italian rendering; `it` and `it_src` are not allowed. The original goes in `la`; for Greek add `"lang": "grc"`.

`figure` is optional; the block's `text` becomes its caption, and the caption's `cites` and `confidence` cover what the picture shows.

```json
"figure": {
  "kind": "drawing | map | photo",
  "src": "art/scenes/caudine-roads.svg  (or a Wikimedia Commons Special:FilePath URL for photos)",
  "alt": "What the picture shows, for screen readers.",
  "credit": "Required for anything not drawn by us: author, licence, source.",
  "credit_url": "The file's licence page."
}
```

A drawing can be built in steps. Add `"steps": [<block>…]` to the figure, one caption block per step, in order (ids such as `b1-trap-s1`). In the SVG, mark each step's group `data-step="n"` (n from 1); anything unmarked is the base, shown from the start. A group that should leave at a later step also takes `data-step-end="m"`. He taps Next to add each step and Show all to finish it; nothing advances on its own. The picture viewer and reduced-motion mode show the full diagram. The block's own `text` stays the caption of the whole diagram. Each step caption has its own cites and confidence, and the checker verifies each step's elements against its passage.

Drawings and maps live in `art/` as SVG; keep labels at 19 px or more in a 760-wide viewBox so they stay readable on a phone. Photos must be public domain or openly licensed (CC0, CC BY, CC BY-SA), with the licence confirmed on the file page and credited in `credit`. Maps take ancient site positions from Pleiades (`isawnyu/pleiades.datasets` on GitHub, `data/gis/places.csv`) and cite the Pleiades ids.

### Option

```json
{
  "id": "release",
  "label": "What Grumpa can say, first person, short.",
  "kind": "historical | attested-advice | counterfactual",
  "place": "optional: the id of a place on the decision's map",
  "kind_note": "Shown after choosing, e.g. 'Herennius's first answer (Livy 9.3.6)'.",
  "consequence": [<block>…]
}
```

### The ledger (standings carried across a campaign)

A campaign can carry a few standings from scene to scene. Nothing new is saved: both tracks are worked out from `counsel` in the save, in campaign order (`js/ledger.js`). "Your war" follows Grumpa's counsel, with any decision he has not answered counting as what was done, and a pick that is one of the things done counting everything done (so following history lands where history went); "as it was fought" follows each decision's `history`. Scenes, reveals and the campaign record never change; only the standings and the blocks marked `when` do. No standing adds or removes options.

On the campaign in `index.json`:

```json
"ledger": {
  "through": "samnites-04-peace",
  "sources": { "Livy": { "label": "…", "url": "…" } },
  "standings": [
    { "id": "anger", "title": "Rome's anger", "words": ["content", "cool", "wary", "angry", "burning for revenge"], "start": 3, "why": <block> }
  ],
  "drift": { "standing": "strength", "toward": 2, "why": <block> }
}
```

A standing may add `"inline": "strength in the field"`, the lower-case form used mid-sentence ("As it was fought, strength in the field moves…"); without it the title is used.

`through` is the last scene the ledger covers. Each standing has five steps, 0 to 4, and a `why` block for its starting place (shown on the first scene). `drift`, if given, moves one standing one step toward `toward` at the start of every scene after the first, on both tracks. `sources` are merged into each ledger scene's sources sheet. Ledger block ids must not repeat any block id in the scenes.

On each decision in a ledger scene, `"history": ["yoke"]` lists the option ids that count as what was done (several, if several were done). Each must be a `historical` option. Where sources differ, it follows the version the campaign follows (Livy for the Samnite wars, by Matthew's choice of 18 Dec 2026).

On an option, `"moves": [{ "standing": "anger", "by": 1, "why": <block> }]`. `by` is a whole number, −4 to 4; standings stop at 0 and 4. A move on an option in `history` moves both tracks and cannot be counterfactual. A move on an option outside `history` moves only his war and must be `counterfactual`, unless the option is itself `historical` (another source's version), when it may be `inferred`.

On a scene, `"ledger": { "events": […], "notes": […] }`:

```json
{ "id": "ev-luceria", "label": "Luceria, 320 BC", "after": "d1",
  "when": { "chose": { "scene": "samnites-01-caudine-forks", "decision": "d1", "options": ["yoke"] } },
  "moves": [{ "standing": "anger", "by": -1 }], "why": <block> }
```

An event happens at the start of the scene, or after the decision named in `after`, on each track where its `when` holds (always, if there is none). Notes are blocks shown in the start panel where their `when` holds on his track; they describe his war, so they are `counterfactual`. At most two notes show in the panel; the rest go in a fold, "How your war differs". Notes keyed on a later scene's counsel come first, so the most recent way his war parted from the war as fought leads.

`when` is `{ "chose": {"scene", "decision", "options"} }` (that decision went one of these ways on the track, in this or an earlier scene; `chose` may also be a list of such conditions, all of which must hold) or `{ "standing": "strength", "min": 3, "max": 4 }` (within that range), or both. A consequence block may carry `when` too: it is shown only where his war meets it, as it stood just before that decision, and must be `counterfactual`.

The campaign ledger may end with `"ending"`, his war's ending, shown after the last ledger scene (its end panel, and the campaign page once that scene is done):

```json
"ending": {
  "title": "Your war after Sentinum",
  "opening": [<block>…],
  "lines": [{ "standing": "strength", "min": 3, "max": 4, "block": <block> }],
  "verdicts": [{ "when": [{ "standing": "strength", "min": 3 }, { "standing": "italy", "max": 2 }], "block": <block> }],
  "near": <block>
}
```

`opening` blocks frame the question and say what happened, and may be attested. For each standing, `lines` cover every step 0 to 4 exactly once; the line for where his war ends is shown under the standing's name. `verdicts` cover every combination of the standings they name exactly once, and are shown as "Our judgement". Each standing's name shows where it ended in his war and as it was fought. `near`, if given, replaces the verdict when every standing in his war ends within one step of the war as it was fought; it is the only judgement that may call his war close to history. Every line, verdict and `near` block is `counterfactual`, and a line's text must fit every step it covers.

### Transition

Optional, on any scene but the last playable one in a campaign that has a `map`. When the scene is finished, "On to [next scene]" plays the campaign map: a marker moves from this scene's `site` to the next scene's, the date changes from one scene's `date` to the next's, and the caption appears with its own †. Skip is always shown; under reduced motion only the end state is shown.

```json
"transition": {
  "id": "transition",
  "text": "One line, in the scene's voice.",
  "cites": ["Livy 9.12.9"],
  "confidence": "attested | inferred | reconstructed",
  "route": {
    "id": "transition-route",
    "text": "One line saying what route is drawn and whose it is.",
    "cites": ["…"], "confidence": "attested | inferred | reconstructed",
    "points": [{ "label": "…", "lon": 0, "lat": 0, "pleiades": 0 }]
  }
}
```

Without `route` the move is drawn as a straight line labelled "the line is ours". Give a `route` only where a source gives the way taken; its points are intermediate places between the two sites, with Pleiades positions. An unlocated site (a labelled box) never gets an animated point: if either site is unlocated, only the caption is shown.

### Card

```json
{
  "id": "card-sponsio-foedus",
  "title": "Sponsio, not foedus",
  "tier": 1 | 2 | 3,
  "lens": "law",
  "blocks": [<block>…],
  "ruling": { "by": "Grumpa", "date": "…", "note": "…" }
}
```

Every block that states a fact needs `cites` and `confidence`. Card and block ids are what Grumpa's "knew it / new to me / dispute" taps refer to, so never reuse or renumber an id once shipped.

## Source Desk puzzles

Listed in `index.json` under `"desk": ["desk/samnites.json", …]`; each file is `{"puzzles": [<puzzle>…]}`. A puzzle opens on the Desk (`#/desk`) once its `scene` has a laurel, and is offered after that scene as "A document from this campaign", before "On to [next scene]". Everything is tap-only.

```json
{
  "id": "desk-…",
  "type": "restore | legend | interpolation | place",
  "title": "Short title",
  "scene": "samnites-05-barbatus",
  "tier": 2,
  "status": "draft | checked",
  "verified": { "by": "checker agent", "date": "YYYY-MM-DD", "notes": "…" },
  "sources": { "Key": { "label": "…", "url": "…" } },
  "object": {
    "name": "…", "corpus": ["CIL I 29", "…"], "date": "…", "findspot": "…", "now": "…",
    "figure": { "src": "art/desk/….svg", "alt": "…", "credit": "…" },
    "shown": "the text as it stands before answering (with the gap)",
    "transcription": "the full text as the edition prints it, shown after answering",
    "lang": "la | osc | grc",
    "translation": "English, ours"
  },
  "prompt": "One short question.",
  "choices": [{ "id": "a", "text": "…" }],
  "passage": [{ "id": "p1", "text": "…" }],
  "answer": { "kind": "single", "choice": "a" },
  "reveal": [<block>…]
}
```

- `choices`: 3–4 readings or positions. For `interpolation`, `passage` holds the sentences, each a tap target; any `choices` not in the passage (such as "None of them") are offered as well.
- `answer`: `single` names the reading the evidence settles. Where scholars disagree, use `{"kind": "disputed", "printed": "<choice>", "printed_by": "edition", "positions": [{"choice", "who", "cites"}…]}`: no choice is marked simply right; the named positions are shown, with the one the editors print.
- `object.corpus`: only numbers seen in a record or edition actually opened; anything seen only in a secondary listing says so.
- `reveal` blocks are ordinary blocks with `cites` and `confidence`; Grumpa can mark or dispute them like any passage. Puzzle ids start with `desk-`, so disputes from the Desk are told apart from scene passages.
- Draw inscriptions and legends as SVG in `art/desk/` (`tools/desk/draw.py`, then `tools/fonts/embed_font.py`). Draw only what the edition or facsimile shows; letter forms and placement we could not see are ours and say so.
