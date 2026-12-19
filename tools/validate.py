"""Check content files against the rules in CLAUDE.md. Run: python3 tools/validate.py"""
import json, re, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent / 'content'
idx = json.load(open(root / 'index.json'))
problems = []
for mid, mp in idx.get('maps', {}).items():
    if not (root.parent / mp['src']).exists(): problems.append(f"map {mid}: missing file {mp['src']}")
CONF = {'attested', 'inferred', 'reconstructed', 'counterfactual'}
STAGES = {'letter', 'council', 'map'}
_scene_cache = {}
def scene_by_id(c, sid):
    for s_ in c['scenes']:
        if s_['id'] == sid and s_.get('file'):
            if sid not in _scene_cache: _scene_cache[sid] = json.load(open(root / s_['file']))
            return _scene_cache[sid]
    return None
def ledger_scene_ids(c):
    lst = [s_['id'] for s_ in c['scenes'] if s_.get('file')]
    t = c['ledger'].get('through')
    return lst[:lst.index(t) + 1] if t in lst else lst
def check_when(c, when, where, upto):
    """A `when` names a decision in this or an earlier ledger scene, or a standing range."""
    L = c['ledger']; out = []
    if not isinstance(when, dict) or not (when.get('chose') or when.get('standing')): return [f"{where}: empty or malformed when"]
    chs = when.get('chose')
    for ch in (chs if isinstance(chs, list) else [chs] if chs else []):
        ids = ledger_scene_ids(c)
        if ch.get('scene') not in ids or (upto in ids and ids.index(ch['scene']) > ids.index(upto)): out.append(f"{where}: when.chose names {ch.get('scene')}, not this or an earlier ledger scene")
        else:
            sc_ = scene_by_id(c, ch['scene'])
            d_ = next((x for x in sc_['steps'] if x['id'] == ch.get('decision') and x.get('kind') == 'decision'), None)
            if not d_: out.append(f"{where}: when.chose names missing decision {ch.get('decision')}")
            elif not ch.get('options') or any(o not in {x['id'] for x in d_['options']} for o in ch['options']): out.append(f"{where}: when.chose names missing options {ch.get('options')}")
    if when.get('standing'):
        if when['standing'] not in {x['id'] for x in L['standings']}: out.append(f"{where}: when names unknown standing {when['standing']}")
        for k in ('min', 'max'):
            if k in when and when[k] not in range(5): out.append(f"{where}: when.{k} must be 0 to 4")
        if 'min' not in when and 'max' not in when: out.append(f"{where}: a standing when needs min or max")
    return out
for w in idx['wings']:
    for c in w['campaigns']:
        if c.get('map') and c['map'] not in idx.get('maps', {}): problems.append(f"campaign {c['id']}: missing map {c['map']}")
        playable = [s['id'] for s in c['scenes'] if s.get('file')]
        L = c.get('ledger')
        lids = set()
        if L:
            def lcheck(b, where):
                if not isinstance(b, dict) or not b.get('id') or not b.get('text'): problems.append(f"campaign {c['id']} ledger: {where} needs a block with id and text"); return
                if b['id'] in lids: problems.append(f"campaign {c['id']} ledger: duplicate id {b['id']}")
                lids.add(b['id'])
                if b.get('confidence') not in CONF: problems.append(f"ledger {b['id']} bad confidence")
                if b.get('confidence') != 'counterfactual' and not b.get('cites'): problems.append(f"ledger {b['id']} no cites")
                q = b.get('quote')
                if q and (not all(q.get(k) for k in ('la', 'en', 'en_src', 'cite')) or q.get('en_src') not in ('Roberts 1912', 'ours')): problems.append(f"ledger {b['id']} incomplete quote, or en_src not 'Roberts 1912' or 'ours'")
            if L.get('through') not in playable: problems.append(f"campaign {c['id']}: ledger.through {L.get('through')} is not a playable scene")
            sids = [x.get('id') for x in L.get('standings', [])]
            if not sids or len(set(sids)) != len(sids): problems.append(f"campaign {c['id']}: ledger needs standings with unique ids")
            for x in L.get('standings', []):
                if not x.get('title') or len(x.get('words', [])) != 5: problems.append(f"ledger standing {x.get('id')}: needs a title and five words")
                if 'inline' in x and not (isinstance(x['inline'], str) and x['inline'].strip()): problems.append(f"ledger standing {x.get('id')}: inline must be text")
                if x.get('start') not in range(5): problems.append(f"ledger standing {x.get('id')}: start must be 0 to 4")
                lcheck(x.get('why'), f"standing {x.get('id')}")
            dr = L.get('drift')
            if dr:
                if dr.get('standing') not in sids or dr.get('toward') not in range(5): problems.append(f"campaign {c['id']}: ledger drift needs a known standing and toward 0 to 4")
                lcheck(dr.get('why'), 'drift')
            if not L.get('sources'): problems.append(f"campaign {c['id']}: ledger has no sources")
            E = L.get('ending')
            if E:
                if not E.get('title') or not E.get('opening'): problems.append(f"campaign {c['id']}: ledger ending needs a title and opening blocks")
                for b in E.get('opening', []): lcheck(b, 'ending opening')
                if E.get('near'):
                    lcheck(E['near'], 'ending near')
                    if E['near'].get('confidence') != 'counterfactual': problems.append(f"ending near {E['near'].get('id')} must be counterfactual")
                rng = lambda w, v: (w.get('min') is None or v >= w['min']) and (w.get('max') is None or v <= w['max'])
                for x in E.get('lines', []):
                    if x.get('standing') not in sids: problems.append(f"campaign {c['id']}: ending line names unknown standing {x.get('standing')}")
                    lcheck(x.get('block'), 'ending line')
                    if (x.get('block') or {}).get('confidence') != 'counterfactual': problems.append(f"ending line {(x.get('block') or {}).get('id')} must be counterfactual")
                for sid_ in sids:
                    for v in range(5):
                        n = sum(1 for x in E.get('lines', []) if x.get('standing') == sid_ and rng(x, v))
                        if n != 1: problems.append(f"campaign {c['id']}: ending has {n} lines for {sid_} at {v}, needs exactly one")
                named = sorted({w.get('standing') for x in E.get('verdicts', []) for w in x.get('when', [])})
                for x in E.get('verdicts', []):
                    if not x.get('when'): problems.append(f"campaign {c['id']}: ending verdict needs a when list")
                    for w in x.get('when', []):
                        if w.get('standing') not in sids or ('min' not in w and 'max' not in w): problems.append(f"campaign {c['id']}: ending verdict has a bad condition {w}")
                    lcheck(x.get('block'), 'ending verdict')
                    if (x.get('block') or {}).get('confidence') != 'counterfactual': problems.append(f"ending verdict {(x.get('block') or {}).get('id')} must be counterfactual")
                import itertools
                for combo in itertools.product(range(5), repeat=len(named)):
                    vals = dict(zip(named, combo))
                    n = sum(1 for x in E.get('verdicts', []) if all(rng(w, vals.get(w.get('standing'), 0)) for w in x.get('when', [])))
                    if n != 1: problems.append(f"campaign {c['id']}: ending has {n} verdicts for {vals}, needs exactly one"); break
        in_ledger = set(ledger_scene_ids(c)) if L else set()
        for s in c['scenes']:
            if s.get('site') and not s['site'].get('pleiades'): problems.append(f"{s['id']}: site without Pleiades id")
            if not s.get('file'):
                continue
            sc = json.load(open(root / s['file']))
            ids = set()
            def check(b, where):
                if b['id'] in ids: problems.append(f"{sc['id']}: duplicate id {b['id']}")
                ids.add(b['id'])
                if b.get('confidence') not in CONF: problems.append(f"{sc['id']}:{b['id']} bad confidence")
                if b.get('confidence') != 'counterfactual' and not b.get('cites'): problems.append(f"{sc['id']}:{b['id']} no cites")
                f = b.get('figure')
                if f and not f.get('alt'): problems.append(f"{sc['id']}:{b['id']} figure without alt text")
                if f and f.get('src', '').startswith('http') and not f.get('credit'): problems.append(f"{sc['id']}:{b['id']} external figure without credit")
                if f and not f.get('src', '').startswith('http') and not (root.parent / f['src']).exists(): problems.append(f"{sc['id']}:{b['id']} missing file {f['src']}")
                if f and f.get('steps'):
                    for s in f['steps']: check(s, b['id'] + ' step')
                    svg = (root.parent / f['src']).read_text() if (root.parent / f['src']).exists() else ''
                    have = {int(x) for x in re.findall(r'data-step="(\d+)"', svg)}
                    want = set(range(1, len(f['steps']) + 1))
                    if have != want: problems.append(f"{sc['id']}:{b['id']} stepped figure: SVG has data-step {sorted(have)}, captions need {sorted(want)}")
                q = b.get('quote')
                if q and not all(q.get(k) for k in ('la', 'en', 'en_src', 'cite')): problems.append(f"{sc['id']}:{b['id']} incomplete quote")
                if q and q.get('en_src') not in ('Roberts 1912', 'ours'): problems.append(f"{sc['id']}:{b['id']} quote en_src must be 'Roberts 1912' or 'ours'")
                if q and ('it' in q or 'it_src' in q): problems.append(f"{sc['id']}:{b['id']} quote has an Italian rendering (dropped; remove it and it_src)")
            card_ids = {c['id'] for c in sc.get('cards', [])}
            brief_ids = set()  # block ids of briefs seen so far, for letter stages
            for st in sc['steps']:
                if st.get('kind') == 'brief': brief_ids |= {b['id'] for b in st.get('blocks', [])}
                stage = st.get('stage')
                if stage is not None:
                    if st.get('kind') != 'decision': problems.append(f"{sc['id']}: stage on non-decision step {st['id']}")
                    elif stage not in STAGES: problems.append(f"{sc['id']}: decision {st['id']} has unknown stage {stage}")
                    elif stage == 'letter':
                        lb = (st.get('letter') or {}).get('blocks') or []
                        if not lb: problems.append(f"{sc['id']}: letter stage in {st['id']} names no letter blocks")
                        for bid in lb:
                            if bid not in brief_ids: problems.append(f"{sc['id']}: letter stage in {st['id']} names {bid}, not a block of an earlier brief")
                    elif stage == 'council':
                        seats = (st.get('council') or {}).get('seats') or []
                        if not 2 <= len(seats) <= 4: problems.append(f"{sc['id']}: council in {st['id']} needs 2 to 4 seats")
                        if any(not x.get('label') for x in seats): problems.append(f"{sc['id']}: council seat without label in {st['id']}")
                        if sum(1 for x in seats if x.get('you')) > 1: problems.append(f"{sc['id']}: council in {st['id']} seats the player twice")
                if st.get('kind') == 'decision' and bool(st.get('map')) != (stage == 'map'): problems.append(f"{sc['id']}: decision {st['id']}: a map needs stage 'map', and stage 'map' needs a map")
                for b in st.get('blocks', []): check(b, st['id'])
                if st.get('kind') == 'decision':
                    if st.get('outcome'): check(st['outcome'], st['id'])
                    else: problems.append(f"{sc['id']}: decision {st['id']} has no outcome (needed for the campaign record)")
                    if not any(o.get('kind') == 'historical' for o in st['options']): problems.append(f"{sc['id']}: decision {st['id']} has no historical option")
                if st.get('map'):
                    mp = idx.get('maps', {}).get(st['map']['id'])
                    if not mp: problems.append(f"{sc['id']}: step {st['id']} names missing map {st['map']['id']}")
                    pids = {p['id'] for p in st['map']['places']}
                    for p in st['map']['places']:
                        if not p.get('pleiades'): problems.append(f"{sc['id']}: map place {p['id']} without Pleiades id")
                        if mp and 'lon' in p and not (mp['bounds'][0] <= p['lon'] <= mp['bounds'][1] and mp['bounds'][2] <= p['lat'] <= mp['bounds'][3]): problems.append(f"{sc['id']}: map place {p['id']} outside the map")
                    for o in st['options']:
                        if o.get('place') and o['place'] not in pids: problems.append(f"{sc['id']}: option {o['id']} names missing place {o['place']}")
                    if st['map'].get('caption'): check(st['map']['caption'], st['id'])
                    else: problems.append(f"{sc['id']}: map in {st['id']} has no caption")
                for o in st.get('options', []):
                    for b in o['consequence']: check(b, o['id'])
                for cid in st.get('cards', []):
                    if cid not in card_ids: problems.append(f"{sc['id']}: step {st['id']} names missing card {cid}")
            for cd in sc.get('cards', []):
                for b in cd['blocks']: check(b, cd['id'])
            tr = sc.get('transition')
            if tr:
                check(tr, 'transition')
                if playable.index(sc['id']) == len(playable) - 1: problems.append(f"{sc['id']}: transition on the last scene of the campaign")
                if not c.get('map'): problems.append(f"{sc['id']}: transition in a campaign with no map")
                rt = tr.get('route')
                if rt:
                    check(rt, 'transition route')
                    if rt.get('confidence') == 'counterfactual': problems.append(f"{sc['id']}: a drawn route must be sourced, not counterfactual")
                    mp = idx.get('maps', {}).get(c.get('map'))
                    for pt in rt.get('points', []):
                        if not pt.get('pleiades') or 'lon' not in pt: problems.append(f"{sc['id']}: route point {pt.get('label')} needs lon/lat and a Pleiades id (unlocated places get no point)")
                        elif mp and not (mp['bounds'][0] <= pt['lon'] <= mp['bounds'][1] and mp['bounds'][2] <= pt['lat'] <= mp['bounds'][3]): problems.append(f"{sc['id']}: route point {pt['label']} outside the map")
            if sc['id'] in in_ledger:
                sids = {x['id'] for x in L['standings']}
                def mcheck(m, where, block=True):
                    if m.get('standing') not in sids: problems.append(f"{sc['id']}: {where} moves unknown standing {m.get('standing')}")
                    if not isinstance(m.get('by'), int) or isinstance(m.get('by'), bool) or not m['by'] or abs(m['by']) > 4: problems.append(f"{sc['id']}: {where} needs a whole-number by, -4 to 4, not 0")
                    if block:
                        if not m.get('why'): problems.append(f"{sc['id']}: {where} move has no why"); return None
                        check(m['why'], where)
                        return m['why']
                decs = {x['id']: x for x in sc['steps'] if x.get('kind') == 'decision'}
                for d_ in decs.values():
                    hist = d_.get('history') or []
                    oids = {o['id']: o for o in d_['options']}
                    if not hist: problems.append(f"{sc['id']}: decision {d_['id']} in the ledger needs a history list")
                    for h in hist:
                        if h not in oids: problems.append(f"{sc['id']}: history of {d_['id']} names missing option {h}")
                        elif oids[h].get('kind') != 'historical': problems.append(f"{sc['id']}: history of {d_['id']} names {h}, which is not historical")
                    for o in d_['options']:
                        for m in o.get('moves', []):
                            w_ = mcheck(m, f"option {d_['id']}/{o['id']}")
                            if w_:
                                cf = w_.get('confidence') == 'counterfactual'
                                if o['id'] in hist and cf: problems.append(f"{sc['id']}: {w_['id']} moves the war as it was fought, so it cannot be counterfactual")
                                if o['id'] not in hist and o.get('kind') != 'historical' and not cf: problems.append(f"{sc['id']}: {w_['id']} moves only his war, so it must be counterfactual")
                        for b in o['consequence']:
                            if 'when' in b:
                                problems.extend(check_when(c, b['when'], f"{sc['id']}:{b['id']}", sc['id']))
                                if b.get('confidence') != 'counterfactual': problems.append(f"{sc['id']}:{b['id']} a block shown only in his war must be counterfactual")
                sl = sc.get('ledger') or {}
                for ev in sl.get('events', []):
                    if not ev.get('id') or not ev.get('label') or not ev.get('moves'): problems.append(f"{sc['id']}: ledger event needs id, label and moves")
                    if ev.get('after') and ev['after'] not in decs: problems.append(f"{sc['id']}: event {ev.get('id')} comes after missing decision {ev['after']}")
                    if ev.get('when'): problems.extend(check_when(c, ev['when'], f"{sc['id']}: event {ev.get('id')}", sc['id']))
                    for m in ev.get('moves', []): mcheck(m, f"event {ev.get('id')}", block=False)
                    if not ev.get('why'): problems.append(f"{sc['id']}: event {ev.get('id')} has no why")
                    else: check(ev['why'], ev.get('id'))
                for b in sl.get('notes', []):
                    check(b, 'ledger note')
                    if b.get('when'): problems.extend(check_when(c, b['when'], f"{sc['id']}:{b['id']}", sc['id']))
                    if b.get('confidence') != 'counterfactual': problems.append(f"{sc['id']}:{b['id']} a ledger note describes his war, so it must be counterfactual")
                clash = ids & lids
                if clash: problems.append(f"{sc['id']}: block ids also used in the campaign ledger: {sorted(clash)}")
            else:
                for st in sc['steps']:
                    for o in st.get('options', []):
                        if o.get('moves') or any('when' in b for b in o['consequence']): problems.append(f"{sc['id']}: option {o['id']} has ledger moves or when-blocks, but the scene is outside the ledger")
                if sc.get('ledger'): problems.append(f"{sc['id']}: ledger block on a scene outside the ledger")
            if sc.get('status') != 'checked': problems.append(f"{sc['id']}: status is {sc.get('status')} (not shippable)")
# ---- Source Desk puzzles ----
scene_ids = {s['id'] for w in idx['wings'] for c in w['campaigns'] for s in c['scenes'] if s.get('file')}
KINDS = {'restore', 'legend', 'interpolation', 'place'}
seen = set()
for f in idx.get('desk', []):
    for pz in json.load(open(root / f))['puzzles']:
        pid = pz.get('id', '?')
        if not pid.startswith('desk-'): problems.append(f"{pid}: puzzle ids start with 'desk-' so disputes can be told apart from scene passages")
        if pid in seen: problems.append(f"{pid}: duplicate puzzle id")
        seen.add(pid)
        if pz.get('type') not in KINDS: problems.append(f"{pid}: unknown type {pz.get('type')}")
        if pz.get('scene') not in scene_ids: problems.append(f"{pid}: unlocks after unknown scene {pz.get('scene')}")
        o = pz.get('object') or {}
        if not o.get('corpus'): problems.append(f"{pid}: object has no corpus number")
        if not o.get('transcription'): problems.append(f"{pid}: object has no text transcription")
        fig = o.get('figure')
        if fig and not fig.get('src', '').startswith('http') and not (root.parent / fig['src']).exists(): problems.append(f"{pid}: missing drawing {fig['src']}")
        if fig and not fig.get('alt'): problems.append(f"{pid}: drawing without alt text")
        opts = list(dict.fromkeys([s['id'] for s in pz.get('passage', [])] + [c['id'] for c in pz.get('choices', [])]))
        if pz.get('type') == 'interpolation' and len(pz.get('passage', [])) < 2: problems.append(f"{pid}: an interpolation puzzle needs the passage, sentence by sentence")
        if not 3 <= len(opts) <= 6: problems.append(f"{pid}: needs 3-4 choices (or 3-6 sentences)")
        a = pz.get('answer') or {}
        if a.get('kind') == 'single':
            if a.get('choice') not in opts: problems.append(f"{pid}: answer names a missing choice")
        elif a.get('kind') == 'disputed':
            if a.get('printed') not in opts: problems.append(f"{pid}: disputed answer must say which choice the editors print")
            if len(a.get('positions', [])) < 2: problems.append(f"{pid}: a disputed reading needs at least two named positions")
            for p_ in a.get('positions', []):
                if p_.get('choice') not in opts or not p_.get('who'): problems.append(f"{pid}: position without a choice or a name")
        else: problems.append(f"{pid}: answer.kind must be single or disputed")
        ids = set()
        for b in pz.get('reveal', []):
            if b['id'] in ids: problems.append(f"{pid}: duplicate block id {b['id']}")
            ids.add(b['id'])
            if b.get('confidence') not in CONF: problems.append(f"{pid}:{b['id']} bad confidence")
            if b.get('confidence') != 'counterfactual' and not b.get('cites'): problems.append(f"{pid}:{b['id']} no cites")
        if not pz.get('reveal'): problems.append(f"{pid}: no evidence shown after answering")
        if pz.get('status') != 'checked': problems.append(f"{pid}: status is {pz.get('status')} (not shippable)")
print('\n'.join(problems) or 'All content passes.')
sys.exit(1 if problems else 0)
