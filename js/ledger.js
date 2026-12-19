// The campaign ledger: standings carried from scene to scene.
// Nothing new is saved. Both tracks are worked out on the fly from the counsel already
// kept in the save (state.counsel), in campaign order. "Your war" follows Grumpa's counsel;
// any decision he has not answered counts as what was done. "As it was fought" follows the
// decision's history list. Scenes, reveals and the record never change; only the standings do.

const clamp = (v) => Math.max(0, Math.min(4, v));

// Playable scenes the ledger covers, in campaign order (up to ledger.through).
export function ledgerScenes(c) {
  if (!c || !c.ledger) return [];
  const list = c.scenes.filter((s) => s.file).map((s) => s.id);
  const end = list.indexOf(c.ledger.through);
  return end >= 0 ? list.slice(0, end + 1) : list;
}

export const inLedger = (c, sceneId) => ledgerScenes(c).includes(sceneId);

const decisionsOf = (sc) => sc.steps.filter((s) => s.kind === 'decision');

// The options that count for "as it was fought": the decision's history list, else every historical option.
export function historyOf(d) {
  return d.history && d.history.length ? d.history : d.options.filter((o) => o.kind === 'historical').map((o) => o.id);
}

// Does a `when` condition hold for a track's state? All parts given must hold.
//   {"chose": {"scene", "decision", "options": [...]}}  that decision went one of these ways on this track
//   (or a list of such conditions, all of which must hold)
//   {"standing": "strength", "min": 3, "max": 4}        the standing is within the range (0 to 4)
export function meets(when, state) {
  if (!when) return true;
  // chose may be one condition or a list of them, all of which must hold.
  for (const ch of [].concat(when.chose || [])) {
    const got = ((state.chosen[ch.scene] || {})[ch.decision]) || [];
    if (!ch.options.some((o) => got.includes(o))) return false;
  }
  if (when.standing) {
    const v = state.values[when.standing];
    if (when.min != null && v < when.min) return false;
    if (when.max != null && v > when.max) return false;
  }
  return true;
}

// Run one track. mode is 'his' (Grumpa's counsel; unanswered, or one of the things done, = history) or 'fought'.
// stop: null for the whole ledger, or {scene, at: 'start' | 'end'}, or {scene, before: decisionId}.
// Returns {values, chosen, log}; each log entry has kind ('drift' | 'move' | 'event'), scene,
// standing, by, from, to, why (a block) and, for moves, decision and option.
export function runTrack(c, scenes, counsel, mode, stop = null) {
  const L = c.ledger;
  const values = {};
  for (const s of L.standings) values[s.id] = s.start;
  const chosen = {};
  const log = [];
  const state = { values, chosen, log };
  const move = (standing, by, entry) => {
    if (!(standing in values)) return;
    const from = values[standing];
    const to = clamp(from + by);
    values[standing] = to;
    log.push({ ...entry, standing, by, from, to });
  };
  const events = (sc, at) => {
    for (const ev of (sc.ledger && sc.ledger.events) || []) {
      if ((ev.after || 'start') !== at || !meets(ev.when, state)) continue;
      for (const m of ev.moves) move(m.standing, m.by, { kind: 'event', scene: sc.id, event: ev.id, label: ev.label, after: ev.after || null, why: ev.why });
    }
  };
  const ids = ledgerScenes(c);
  for (let i = 0; i < ids.length; i++) {
    const sc = scenes[ids[i]];
    if (!sc) break;
    chosen[sc.id] = {};
    const here = stop && stop.scene === sc.id;
    if (i > 0 && L.drift) {
      const d = L.drift;
      const by = Math.sign(d.toward - values[d.standing]);
      if (by) move(d.standing, by, { kind: 'drift', scene: sc.id, why: d.why });
    }
    events(sc, 'start');
    if (here && stop.at === 'start') return state;
    for (const d of decisionsOf(sc)) {
      if (here && stop.before === d.id) return state;
      // His counsel counts alone only where it departs from what was done. A pick that is one of
      // the things done counts everything done, so following history lands where history went.
      const his = mode === 'his' && ((counsel || {})[sc.id] || {})[d.id];
      const hist = historyOf(d);
      const pick = his && d.options.some((o) => o.id === his) && !hist.includes(his) ? [his] : hist;
      chosen[sc.id][d.id] = pick;
      for (const oid of pick) {
        const o = d.options.find((x) => x.id === oid);
        for (const m of (o && o.moves) || []) move(m.standing, m.by, { kind: 'move', scene: sc.id, decision: d.id, option: oid, why: m.why });
      }
      events(sc, d.id);
    }
    if (here) return state;
  }
  return state;
}

// The few lines at the end of the ledger: one for each standing where the two wars differ.
export function differences(c, his, fought) {
  return c.ledger.standings.filter((s) => his.values[s.id] !== fought.values[s.id]);
}
