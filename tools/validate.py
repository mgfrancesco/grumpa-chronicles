"""Check content files against the rules in CLAUDE.md. Run: python3 tools/validate.py"""
import json, re, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent / 'content'
idx = json.load(open(root / 'index.json'))
problems = []
for mid, mp in idx.get('maps', {}).items():
    if not (root.parent / mp['src']).exists(): problems.append(f"map {mid}: missing file {mp['src']}")
CONF = {'attested', 'inferred', 'reconstructed', 'counterfactual'}
STAGES = {'letter', 'council', 'map'}
for w in idx['wings']:
    for c in w['campaigns']:
        if c.get('map') and c['map'] not in idx.get('maps', {}): problems.append(f"campaign {c['id']}: missing map {c['map']}")
        playable = [s['id'] for s in c['scenes'] if s.get('file')]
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
            if sc.get('status') != 'checked': problems.append(f"{sc['id']}: status is {sc.get('status')} (not shippable)")
print('\n'.join(problems) or 'All content passes.')
sys.exit(1 if problems else 0)
