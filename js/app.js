import { grumpa, laurel } from './art.js';
import { load, getState, update, pull, setRemoteListener, syncEnabled, syncKey, resetProgress } from './store.js';
import { addDispute, retryUnsent, sendMark } from './feedback.js';
import { CONFIG } from './config.js';
import { ledgerScenes, inLedger, runTrack, meets, historyOf, differences } from './ledger.js';

const app = document.getElementById('app');
let INDEX = null;
const SCENES = {};          // sceneId -> scene json
const SCENE_FILES = {};     // sceneId -> file
const SCENE_WING = {};      // sceneId -> wing
const DESK = {};            // puzzleId -> puzzle (Source Desk)

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CONF_LABEL = { attested: 'Attested', inferred: 'Scholarly inference', reconstructed: 'Reconstructed', counterfactual: 'Counterfactual' };
const TIER_LABEL = { 1: 'Canon', 2: 'Specialist', 3: 'Frontier' };

// ---------- boot ----------

async function boot() {
  load();
  applyTextSize();
  setRemoteListener(() => { applyTextSize(); route(); });
  INDEX = await getJSON('content/index.json');
  for (const w of INDEX.wings) for (const c of w.campaigns) for (const s of c.scenes) {
    if (s.file) { SCENE_FILES[s.id] = s.file; SCENE_WING[s.id] = w.id; }
  }
  for (const f of INDEX.desk || []) {
    try { for (const pz of (await getJSON(`content/${f}`)).puzzles) DESK[pz.id] = pz; } catch {}
  }
  window.addEventListener('hashchange', route);
  route();
  pull();
  retryUnsent();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

async function getJSON(path) {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

async function scene(id) {
  if (!SCENES[id]) SCENES[id] = await getJSON(`content/${SCENE_FILES[id]}`);
  return SCENES[id];
}

function applyTextSize() {
  document.documentElement.style.setProperty('--fs', `${getState().textSize}px`);
}

// ---------- routing ----------

async function route() {
  const [, view, id] = (location.hash || '#/').split('/');
  document.body.dataset.palette = 'study';
  // A sources sheet or picture viewer left open belongs to the page being left.
  document.querySelectorAll('.sheet-wrap, .viewer').forEach((el) => el.remove());
  window.scrollTo(0, 0);
  try {
    if (view === 'wing') return renderWing(id);
    if (view === 'campaign') return await renderCampaign(id);
    if (view === 'scene') return await renderScene(id);
    if (view === 'codex') return await renderCodex(id);
    if (view === 'notebook') return renderNotebook();
    if (view === 'settings') return renderSettings();
    if (view === 'help') return renderHelp();
    if (view === 'on') return await renderOn(id);
    if (view === 'desk') return id ? renderPuzzle(id) : renderDesk();
    return renderHome();
  } catch (e) {
    app.innerHTML = `<main class="page"><p>Something went wrong loading this page.</p><p class="quiet">${esc(e.message)}</p><a class="btn" href="#/">Back to the study</a></main>`;
  }
}

// Up one level, plus a direct way home from anywhere deeper than the study's own pages.
const backLink = (href = '#/', label = 'The study') => `<nav class="topnav"><a class="back" href="${href}">‹ ${esc(label)}</a>${href === '#/' ? '' : '<a class="back home-link" href="#/">The study</a>'}</nav>`;

// ---------- home: Grumpa's study ----------

// Where a volume opens: straight to its campaign when it has only one campaign with a map and scenes to play.
function volumeHref(w) {
  const live = w.campaigns.filter((c) => c.scenes.some((s) => s.file));
  return live.length === 1 && live[0].map && w.campaigns.length === 1 ? `#/campaign/${live[0].id}` : `#/wing/${w.id}`;
}

// The scene to pick up from the study: the unfinished one he touched last; failing that,
// the scene after the one he finished last, if it is ready and not yet finished.
function resumePoint(st) {
  const played = Object.entries(st.progress).filter(([id]) => SCENE_FILES[id]);
  const latest = (list) => list.reduce((a, b) => ((b[1].at || 0) > (a[1].at || 0) ? b : a), list[0]);
  const open = played.filter(([, p]) => !p.done && (p.step > 0 || Object.keys(p.choices || {}).length));
  if (open.length) return { id: latest(open)[0], label: 'Continue' };
  const done = played.filter(([, p]) => p.done);
  if (!done.length) return null;
  const sc = { id: latest(done)[0], campaign: findCampaignOf(latest(done)[0]) };
  const next = nextScene(sc);
  return next && !st.laurels.includes(next.id) ? { id: next.id, label: 'Next scene' } : null;
}

const NAV = () => `<nav class="study-nav">
      <a class="btn" href="#/codex">Codex</a>
      <a class="btn" href="#/notebook">Notebook</a>
      <a class="btn" href="#/desk">Source Desk</a>
      <a class="btn" href="#/help">How to play</a>
      <a class="btn" href="#/settings">Settings</a>
    </nav>`;

// ---------- first-time tips ----------

// Each tip shows once, the first time its part of the game appears. It closes on "Got it", when he uses the
// thing it explains, or when he reads past it (Continue). Seen tips live in the save, so they sync.
const TIPS = {
  standings: 'The filled square marks where each standing is now. They move after each decision.',
  dagger: "Tap † for the passage's source and how firm it is. You can dispute it there.",
  decision: 'Choose the counsel you would give. One choice is what was actually done.',
  fought: 'Here the standings move as they did in the war as it was fought.',
  marks: 'Filled marks your war; outlined marks the war as it was fought.',
  note: 'Notes like this say how your war now differs. The scene is still played as it was fought.',
  ending: "Your war's ending, from where your standings finished. The judgement is ours; no source tests it."
};
const TIP_MAX = 2;            // no screen shows more than two
let tipsShown = [];           // tips in the page now being drawn; reset by each page that can carry them

function tip(id) {
  const st = getState();
  if (st.tipsOff || (st.tipsSeen || {})[id] || tipsShown.includes(id) || tipsShown.length >= TIP_MAX) return '';
  tipsShown.push(id);
  return `<div class="tip" data-tip="${id}" role="note"><p><span class="tip-label">Tip ·</span> ${esc(TIPS[id])}</p>
    <button class="btn tip-ok" data-tip-ok="${id}">Got it</button></div>`;
}

function seeTips(ids) {
  const fresh = ids.filter((id) => !(getState().tipsSeen || {})[id]);
  if (fresh.length) update((s) => { s.tipsSeen = s.tipsSeen || {}; for (const id of fresh) s.tipsSeen[id] = true; });
}

function bindTips() {
  app.querySelectorAll('[data-tip-ok]').forEach((b) => b.addEventListener('click', () => {
    seeTips([b.dataset.tipOk]);
    tipsShown = tipsShown.filter((x) => x !== b.dataset.tipOk);
    b.closest('.tip').remove();
  }));
}

function renderHome() {
  const st = getState();
  const current = resumePoint(st);
  const welcome = !st.welcomeSeen && !Object.keys(st.progress).length && !st.laurels.length;
  // Volumes with playable scenes on the shelf; those in preparation in a short list under it.
  const scenesOf = (w) => w.campaigns.flatMap((c) => c.scenes);
  const ready = INDEX.wings.filter((w) => scenesOf(w).some((s) => s.file));
  const later = INDEX.wings.filter((w) => !scenesOf(w).some((s) => s.file));
  app.innerHTML = `
  <header class="study-head">
    <div class="study-id">
      <div class="portrait">${grumpa('study', { size: 132 })}</div>
      <div>
        <h1>Grumpa's Chronicle</h1>
        <p class="sub">Ancient and pre-modern history, one decision at a time.</p>
      </div>
    </div>
    ${NAV()}
  </header>
  <main class="page">
    ${welcome ? `<div class="welcome"><p><a href="#/help">New here? Start with How to play.</a></p><button class="btn quiet-btn" data-welcome-dismiss>Dismiss</button></div>` : ''}
    ${current ? `<a class="continue" href="#/scene/${current.id}"><span class="eyebrow">${current.label}</span><strong>${esc(sceneTitle(current.id))}</strong></a>` : ''}
    <h2 class="shelf-title">The shelf</h2>
    <div class="shelf">
      ${ready.map((w) => {
        const n = scenesOf(w).filter((s) => s.file).length;
        const done = scenesOf(w).filter((s) => st.laurels.includes(s.id)).length;
        return `<a class="volume" data-palette="${w.palette}" href="${volumeHref(w)}">
          <span class="spine"></span>
          <span class="vol-text"><strong>${esc(w.title)}</strong><span class="dates">${esc(w.dates)}</span>
          <span class="blurb">${esc(w.blurb)}</span>
          <span class="status">${n} scene${n > 1 ? 's' : ''} ready${done ? ` · ${done} of ${n} finished ${laurel(18)}` : ''}</span></span>
        </a>`;
      }).join('')}
    </div>
    ${later.length ? `<h2 class="shelf-title">In preparation</h2>
    <ul class="later">${later.map((w) => `<li data-palette="${w.palette}"><a href="#/wing/${w.id}"><span class="spine-dot" aria-hidden="true"></span><span><strong>${esc(w.title)}</strong> <span class="dates">${esc(w.dates)}</span></span></a></li>`).join('')}</ul>` : ''}
    <p class="lenses-line"><span class="lenses-head">Lenses to come.</span> Themes that run across every era, opening as the eras fill: ${INDEX.lenses.map((l) => esc(l.title)).join(', ')}.</p>
  </main>`;
  app.querySelector('[data-welcome-dismiss]')?.addEventListener('click', () => {
    update((s) => { s.welcomeSeen = true; });
    renderHome();
  });
}

// ---------- how to play ----------

const HELP = [
  'Each volume on the shelf is an era. Inside are campaigns, and each campaign is a run of scenes in order.',
  'A scene sets out a dated situation as the people in it saw it. At each decision you give your counsel: a choice of courses, one of them what was actually done. Then you see what follows from your choice, then what happened. If you chose differently from history, the consequence is marked Counterfactual; no source tests it.',
  'In the Samnite campaign three standings, Rome\'s anger, strength in the field and Italy, carry from scene to scene. Your counsel moves them in your war; what was done moves them in the war as it was fought. Where the two part, a note at the start of the next scene says how, and after Sentinum the campaign gives your war\'s ending. The scenes themselves are always played as they were fought.',
  'Tap the † at the end of any passage to see its sources and how firm it is: Attested, Scholarly inference, Reconstructed, or Counterfactual. From there you can mark it Knew it or New to me, or dispute it. Disputes are saved in your Notebook and sent to the server. Each one is checked against the sources, and the game is corrected where you are right.',
  'A finished scene earns a laurel, and its cards go to your Codex. Cards are graded Canon, Specialist or Frontier, from the familiar narrative sources to recent excavation and current debate.',
  'Each campaign page keeps your counsel beside what happened, decision by decision.',
  'When you finish a scene you can go on to the next by the campaign map, which shows where and when the next scene falls; the line drawn between two places is ours unless a source gives the route. After a scene the Source Desk may also hold a document from the campaign, an inscription, a coin or a passage of text, for you to read for yourself; where scholars disagree, it shows their readings and which one the editors print. After any decision you can add your reasoning; it is kept with your counsel on the campaign page.',
  'Text size is in Settings. Progress saves after every choice and follows you between your phone and computer. Settings also shows your personal link, to open the game on another device.'
];

function renderHelp() {
  if (!getState().welcomeSeen) update((s) => { s.welcomeSeen = true; });
  app.innerHTML = `<main class="page help">${backLink()}
    <h1>How to play</h1>
    ${HELP.map((p) => `<p>${esc(p)}</p>`).join('')}
  </main>`;
}

function sceneTitle(id) {
  for (const w of INDEX.wings) for (const c of w.campaigns) for (const s of c.scenes) if (s.id === id) return s.title;
  if (DESK[id]) return `Source Desk: ${DESK[id].title}`;
  return id;
}

// ---------- wing ----------

function renderWing(id) {
  const w = INDEX.wings.find((x) => x.id === id);
  if (!w) return renderHome();
  document.body.dataset.palette = w.palette;
  const st = getState();
  app.innerHTML = `
  <main class="page">
    ${backLink()}
    <h1>${esc(w.title)}</h1>
    <p class="sub">${esc(w.dates)}</p>
    ${w.campaigns.map((c) => `
      <section class="campaign">
        <h2>${esc(c.title)}</h2>
        ${c.map && c.scenes.some((s) => s.file) ? `<a class="btn primary" href="#/campaign/${c.id}">Open the campaign</a>` : `<ol class="scenes">
          ${c.scenes.map((s) => s.file
            ? `<li><a class="scene-link" href="#/scene/${s.id}"><span><strong>${esc(s.title)}</strong><span class="dates">${esc(s.date || '')}</span></span>${st.laurels.includes(s.id) ? laurel(30) : '<span class="go">Begin ›</span>'}</a></li>`
            : `<li class="planned">More scenes in preparation</li>`).join('')}
        </ol>`}
      </section>`).join('')}
  </main>`;
}

// ---------- campaign screen: map, scenes, and the record of counsel ----------

function findCampaign(id) {
  for (const w of INDEX.wings) for (const c of w.campaigns) if (c.id === id) return { w, c };
  return {};
}

// Equirectangular projection matching tools/maps/*.py: bounds = [lon0, lon1, lat0, lat1].
function project(map, p) {
  if (p.at) return p.at;
  const [lon0, lon1, lat0, lat1] = map.bounds;
  return [((p.lon - lon0) / (lon1 - lon0)) * 100, ((lat1 - p.lat) / (lat1 - lat0)) * 100];
}

function renderMap(map, pins, enlarge = false) {
  return `<div class="map-wrap">
    <img src="${esc(map.src)}" alt="${esc(map.alt)}" class="map-img">
    ${pins.join('')}
  </div>${enlarge ? tapHint() : ''}`;
}

// iPhone has no hover, so every picture that opens the viewer says so in plain sight.
const tapHint = (label = 'Tap to enlarge') => `<button class="tap-hint" data-enlarge>${esc(label)}</button>`;

async function renderCampaign(id) {
  const { w, c } = findCampaign(id);
  if (!c) return renderHome();
  document.body.dataset.palette = w.palette;
  const st = getState();
  const map = INDEX.maps[c.map];
  const playable = c.scenes.filter((s) => s.file);
  const nextUp = playable.find((s) => !st.laurels.includes(s.id));
  const pins = playable.filter((s) => s.site).map((s, i) => {
    const [x, y] = project(map, s.site);
    const done = st.laurels.includes(s.id);
    return `<a class="pin scene-pin ${done ? 'done' : ''} ${s === nextUp ? 'next' : ''}" href="#/scene/${s.id}" style="left:${x}%;top:${y}%"
      aria-label="${esc(s.title)}${done ? ', finished' : ''}"><span class="dot">${done ? laurel(18) : c.scenes.indexOf(s) + 1}</span></a>`;
  });

  // The record: Grumpa's counsel beside what happened, decision by decision.
  const record = [];
  for (const s of playable) {
    const counsel = (st.counsel || {})[s.id] || {};
    if (!Object.keys(counsel).length) continue;
    const sc = await scene(s.id);
    const rows = sc.steps.filter((x) => x.kind === 'decision' && counsel[x.id]).map((d) => {
      const o = d.options.find((x) => x.id === counsel[d.id]);
      if (!o) return '';
      const why = reasonFor(st, s.id, d.id, o.id);
      return `<div class="rec-row">
        <p class="rec-q">${esc(d.prompt)}</p>
        <div class="rec-pair">
          <div class="rec-you"><span class="eyebrow">Your counsel</span><p>${esc(o.label)}</p>
            ${why ? `<p class="reason-text"><span class="eyebrow">Your reasoning</span>${esc(why)}</p>` : ''}
            ${o.kind === 'historical' ? '<p class="rec-tag same">What was done</p>' : o.kind === 'counterfactual' ? '<p class="rec-tag"><span class="cf-tag">Counterfactual</span></p>' : '<p class="rec-tag">Advice on record, not taken</p>'}</div>
          <div class="rec-hist"><span class="eyebrow">What happened</span>${d.outcome ? renderBlock(sc, d.outcome) : ''}</div>
        </div></div>`;
    }).join('');
    record.push(`<section class="rec-scene"><h3>${esc(s.title)} <span class="dates">${esc(s.date || '')}</span></h3>${rows}</section>`);
    SCENES[s.id] = sc;
  }

  const resume = nextUp && (() => {
    const p = st.progress[nextUp.id];
    const started = p && !p.done && (p.step > 0 || Object.keys(p.choices || {}).length);
    return `<a class="btn primary begin" href="#/scene/${nextUp.id}">${started ? 'Resume' : 'Begin'} ${c.scenes.indexOf(nextUp) + 1}. ${esc(nextUp.title)}</a>`;
  })();
  const allDone = playable.length && !nextUp;
  const lg = await ledgerFor(c.id);
  tipsShown = [];
  app.innerHTML = `
  <main class="page campaign-page">
    ${volumeHref(w) === `#/campaign/${c.id}` ? backLink() : backLink(`#/wing/${w.id}`, w.title)}
    <h1>${esc(c.title)}</h1>
    <p class="sub">${esc(w.title)}</p>
    ${resume || ''}${allDone ? `<p class="all-done">${laurel(24)} All ${playable.length} scenes finished.</p>` : ''}
    ${map ? renderMap(map, pins, true) : ''}
    ${map && map.credit ? `<details class="map-credit"><summary>Where the places come from</summary><p>${esc(map.credit)}</p></details>` : ''}
    <ol class="scenes">
      ${c.scenes.map((s, i) => s.file
        ? `<li><a class="scene-link" href="#/scene/${s.id}"><span><strong>${i + 1}. ${esc(s.title)}</strong><span class="dates">${esc(s.date || '')}</span></span>${st.laurels.includes(s.id) ? laurel(30) : '<span class="go">Begin ›</span>'}</a></li>`
        : `<li class="planned">More scenes in preparation</li>`).join('')}
    </ol>
    ${lg ? ledgerCampaignPanel(lg, st) : ''}
    <h2>Your counsel and what happened</h2>
    ${record.length ? record.join('') : '<p class="quiet">Your answers will be kept here, scene by scene, beside what the sources say was done.</p>'}
  </main>`;
  bindRecord();
  bindTips();
}

function bindRecord() {
  bindQuotes();
  app.querySelectorAll('[data-about]').forEach((btn) => btn.addEventListener('click', () => {
    const sc = SCENES[btn.closest('[data-scene]')?.dataset.scene] || Object.values(SCENES).find((x) => findBlock(x, btn.dataset.about));
    openAbout(sc, findBlock(sc, btn.dataset.about));
  }));
  app.querySelectorAll('.map-img').forEach((img) => img.addEventListener('click', () => openFigure(img)));
  bindEnlarge();
  inlineSvgs();
}

// The "Tap to enlarge" line opens the picture just above it.
function bindEnlarge() {
  app.querySelectorAll('[data-enlarge]').forEach((b) => b.addEventListener('click', () => {
    const img = b.previousElementSibling?.querySelector('img') || b.closest('figure')?.querySelector('img');
    if (img) openFigure(img);
  }));
}

function reasonFor(st, sceneId, decId, optId) {
  const r = ((st.reasons || {})[sceneId] || {})[decId];
  return r && r.opt === optId ? r.text : '';
}

// ---------- the ledger: standings carried across a campaign ----------
// Worked out from the counsel already saved (js/ledger.js); nothing here is stored.

async function ledgerFor(campaignId, sceneId = null) {
  const { c } = findCampaign(campaignId);
  if (!c || !c.ledger || (sceneId && !inLedger(c, sceneId))) return null;
  const scenes = {};
  for (const id of ledgerScenes(c)) scenes[id] = await scene(id);
  return { c, scenes, counsel: getState().counsel || {} };
}
const track = (lg, mode, stop) => runTrack(lg.c, lg.scenes, lg.counsel, mode, stop);
const standing = (lg, id) => lg.c.ledger.standings.find((s) => s.id === id);

function ledgerRows(lg, his, fought, withStart = false, compact = false) {
  return lg.c.ledger.standings.map((s) => {
    const h = his.values[s.id];
    const f = fought.values[s.id];
    const cells = s.words.map((w, i) => `<span class="lg-cell ${i === h ? 'his' : ''} ${i === f ? 'fought' : ''}"></span>`).join('');
    const dagger = withStart && s.why ? `&nbsp;${srcButton(s.why)}` : '';
    if (compact) {
      const words = h === f
        ? `<strong>${esc(s.words[h])}</strong>`
        : `in your war <strong>${esc(s.words[h])}</strong>; as it was fought, ${esc(s.words[f])}`;
      return `<div class="lg-row compact">
        <p class="lg-words"><span class="lg-name">${esc(s.title)}</span>: ${words}.${dagger}</p>
        <div class="lg-mini" aria-hidden="true"><span class="lg-end">${esc(s.words[0])}</span><div class="lg-scale mini">${cells}</div><span class="lg-end">${esc(s.words[s.words.length - 1])}</span></div></div>`;
    }
    const words = h === f
      ? `<strong>${esc(s.words[h])}</strong>, in your war and as it was fought.`
      : `Your war: <strong>${esc(s.words[h])}</strong>. As it was fought: ${esc(s.words[f])}.`;
    return `<div class="lg-row">
      <p class="lg-name">${esc(s.title)}${dagger}</p>
      <div class="lg-scale" aria-hidden="true">${cells}</div>
      <div class="lg-ends" aria-hidden="true"><span>${esc(s.words[0])}</span><span>${esc(s.words[s.words.length - 1])}</span></div>
      <p class="lg-words">${words}</p></div>`;
  }).join('');
}

const LG_KEY = `<p class="lg-key" aria-hidden="true"><span class="lg-cell his"></span> your war <span class="lg-cell fought"></span> as it was fought</p>`;

// One standing that moved, in one sentence, with the passage that moves it.
// prefix is 'In your war' or 'As it was fought'; other is the same move on the other track, where its steps differ.
function moveLine(lg, e, prefix = '', other = null) {
  const s = standing(lg, e.standing);
  const name = s.inline || s.title;
  // A move that is already at the end of the scale says so, where "stays at" would read as no move at all.
  const step = (x) => (x.from !== x.to ? `moves from ${s.words[x.from]} to ${s.words[x.to]}`
    : x.by ? `can go no further than ${s.words[x.to]}` : `stays at ${s.words[x.to]}`);
  const what = other
    ? `${s.title} ${step(e)} in your war, and ${step(other)} as it was fought`
    : prefix ? `${prefix}, ${name} ${step(e)}` : `${s.title} ${step(e)}`;
  const why = e.why;
  const cf = why && why.confidence === 'counterfactual';
  return `<div class="lg-move ${cf ? 'counterfactual' : ''}">
    ${cf ? '<span class="cf-tag">Counterfactual</span>' : ''}
    <p class="lg-what">${e.label ? `${esc(e.label)}. ` : ''}${esc(what)}.</p>
    ${why ? `<p class="lg-why">${esc(why.text)}&nbsp;${srcButton(why)}</p>` : ''}</div>`;
}

// The same move in both tracks is one line, with both steps where they differ.
function pairLines(lg, mine, theirs) {
  const key = (e) => [e.kind, e.event || e.option || '', e.standing].join('|');
  const tk = new Map(theirs.map((e) => [key(e), e]));
  const mk = new Set(mine.map(key));
  return [
    ...mine.map((e) => {
      const t = tk.get(key(e));
      if (!t) return moveLine(lg, e, 'In your war');
      return t.from === e.from && t.to === e.to ? moveLine(lg, e) : moveLine(lg, e, '', t);
    }),
    ...theirs.filter((e) => !mk.has(key(e))).map((e) => moveLine(lg, e, 'As it was fought')),
  ].join('');
}

// A fold that stays open across redraws (the scene redraws after every tap).
const lgFold = (key, title, body) => `<details class="card-fold lg-fold" data-card="${key}" ${OPEN_CARDS.has(key) ? 'open' : ''}>
  <summary>${esc(title)}</summary><div class="lg-fold-body">${body}</div></details>`;

// Notes keyed on a later scene's counsel come first: the most recent way his war parted from the war as fought.
function noteOrder(lg, notes) {
  const ids = ledgerScenes(lg.c);
  const at = (n) => Math.max(-1, ...[].concat((n.when && n.when.chose) || []).map((ch) => ids.indexOf(ch.scene)));
  return notes.map((n, i) => [n, i]).sort((a, b) => at(b[0]) - at(a[0]) || a[1] - b[1]).map((x) => x[0]);
}

// After the last scene: his war's ending, from where the standings land. Shown only once that scene is done.
const inRange = (w, v) => (w.min == null || v >= w.min) && (w.max == null || v <= w.max);
function ledgerEnding(lg, sid) {
  const E = lg.c.ledger.ending;
  if (!E) return '';
  const stop = { scene: sid, at: 'end' };
  const his = track(lg, 'his', stop);
  const fought = track(lg, 'fought', stop);
  const sc = { id: sid };
  const lines = lg.c.ledger.standings.map((s) => {
    const v = his.values[s.id];
    const f = fought.values[s.id];
    const l = E.lines.find((x) => x.standing === s.id && inRange(x, v));
    const where = v === f ? `${esc(s.words[v])}, in your war and as it was fought` : `in your war ${esc(s.words[v])}; as it was fought, ${esc(s.words[f])}`;
    return l ? `<p class="lg-end-name"><span class="lg-name">${esc(s.title)}</span>: ${where}.</p>${renderBlock(sc, l.block)}` : '';
  }).join('');
  // Close to history means every standing within one step of the war as it was fought.
  const near = E.near && lg.c.ledger.standings.every((s) => Math.abs(his.values[s.id] - fought.values[s.id]) <= 1);
  const verdict = near ? { block: E.near } : E.verdicts.find((x) => x.when.every((w) => inRange(w, his.values[w.standing])));
  return `<section class="ledger ending" data-scene="${sid}" aria-label="${esc(E.title)}">
    <h3 class="speaker">${esc(E.title)}</h3>${tip('ending')}
    ${E.opening.map((b) => renderBlock(sc, b)).join('')}
    ${lines}
    ${verdict ? `<p class="eyebrow">Our judgement</p>${renderBlock(sc, verdict.block)}` : ''}</section>`;
}

// At the start of a scene: where both wars stand, kept short so the story starts on the first screen.
function ledgerStartPanel(lg, sc, tips = false) {
  const stop = { scene: sc.id, at: 'start' };
  const his = track(lg, 'his', stop);
  const fought = track(lg, 'fought', stop);
  const first = ledgerScenes(lg.c)[0] === sc.id;
  const differ = differences(lg.c, his, fought).length > 0;
  const lines = pairLines(lg, his.log.filter((e) => e.scene === sc.id), fought.log.filter((e) => e.scene === sc.id));
  const notes = noteOrder(lg, ((sc.ledger && sc.ledger.notes) || []).filter((n) => meets(n.when, his)));
  return `<section class="ledger start" data-scene="${sc.id}" aria-label="Where the war stands">
    <h3 class="speaker">Where the war stands</h3>
    ${first ? '<p class="lg-intro">Three standings carry from scene to scene. Your counsel moves them in your war; what was done moves them in the war as it was fought.</p>' : ''}
    ${differ ? LG_KEY + (tips ? tip('marks') : '') : ''}${ledgerRows(lg, his, fought, first, true)}${tips ? tip('standings') : ''}
    ${notes.length && tips ? tip('note') : ''}
    ${notes.length > 1 ? `<div class="lg-notes-wide">${notes.slice(0, 2).map((b) => renderBlock(sc, b)).join('')}</div>
      <div class="lg-notes-narrow">${lgFold(`lg-notes-phone-${sc.id}`, `How your war differs: ${notes.length} notes`, notes.map((b) => renderBlock(sc, b)).join(''))}</div>`
      : notes.map((b) => renderBlock(sc, b)).join('')}
    ${notes.length > 2 ? `<div class="lg-notes-wide">${lgFold(`lg-notes-${sc.id}`, 'How your war differs', notes.slice(2).map((b) => renderBlock(sc, b)).join(''))}</div>` : ''}
    ${lines ? lgFold(`lg-since-${sc.id}`, 'What moved since the last scene', lines) : ''}
    ${first ? lgFold('lg-how', 'How the standings work', '<p>Each standing has five steps. Your counsel moves it in your war, and what was done moves it in the war as it was fought. The scenes themselves are always played as they were fought; only the standings follow your counsel. Every move has its passage behind the †; a move that follows counsel not taken is marked Counterfactual.</p>') : ''}
  </section>`;
}

// Before a decision: the standings in his war, in words.
function ledgerNow(lg, sc, d) {
  const his = track(lg, 'his', { scene: sc.id, before: d.id });
  return `<p class="lg-now"><span class="eyebrow">Where your war stands</span>${lg.c.ledger.standings.map((s) => `${esc(s.title)}: ${esc(s.words[his.values[s.id]])}`).join('. ')}.</p>`;
}

const movesOf = (t, sc, d) => t.log.filter((e) => e.scene === sc.id && (e.decision === d.id || e.after === d.id));

// After a choice: only what his own counsel moved. What was done waits for the reveal.
function ledgerAfter(lg, sc, d, optId) {
  const mine = movesOf(track(lg, 'his', { scene: sc.id, at: 'end' }), sc, d).filter((e) => e.kind === 'move' && e.option === optId);
  return `<div class="lg-after"><p class="eyebrow">The standings</p>${mine.length
    ? mine.map((e) => moveLine(lg, e)).join('')
    : '<p class="lg-what">Your counsel does not move the standings.</p>'}</div>`;
}

// After "What happened": what was done moves, and anything that followed it.
function ledgerFought(lg, sc, d, optId) {
  const stop = { scene: sc.id, at: 'end' };
  const mine = movesOf(track(lg, 'his', stop), sc, d);
  const theirs = movesOf(track(lg, 'fought', stop), sc, d);
  const hist = historyOf(d);
  const parts = [];
  if (hist.includes(optId)) {
    const others = mine.filter((e) => e.kind === 'move' && e.option !== optId);
    if (others.length) parts.push(`<p>Your counsel was one of the things done, so all of them count in your war.</p>${others.map((e) => moveLine(lg, e)).join('')}`);
  } else {
    const f = theirs.filter((e) => e.kind === 'move');
    parts.push(f.length ? f.map((e) => moveLine(lg, e, 'As it was fought')).join('') : '<p class="lg-what">As it was fought, the standings do not move.</p>');
  }
  const ev = pairLines(lg, mine.filter((e) => e.kind === 'event'), theirs.filter((e) => e.kind === 'event'));
  if (ev) parts.push(`<p class="eyebrow">Then</p>${ev}`);
  return parts.length ? `<div class="lg-after"><p class="eyebrow">The standings, as it was fought</p>${parts.join('')}</div>` : '';
}

function ledgerEndPanel(lg, sc) {
  const stop = { scene: sc.id, at: 'end' };
  const his = track(lg, 'his', stop);
  const fought = track(lg, 'fought', stop);
  const last = ledgerScenes(lg.c).slice(-1)[0] === sc.id;
  let reckoning = '';
  if (last) {
    const diffs = differences(lg.c, his, fought);
    reckoning = (diffs.length
      ? `<p>Where your war and the war as it was fought part:</p>${diffs.map((s) => `<p class="lg-what">${esc(s.title)}: in your war ${esc(s.words[his.values[s.id]])}; as it was fought, ${esc(s.words[fought.values[s.id]])}.</p>`).join('')}`
      : '<p>Your war ends where the war as it was fought ends.</p>')
      + (lg.c.ledger.ending ? '' : '<p class="quiet">The standings stop here for now. The later scenes do not carry them yet.</p>');
  }
  return `<section class="ledger end" data-scene="${sc.id}" aria-label="Where the war stands now">
    <h3 class="speaker">${last ? 'Your war and the war as it was fought' : 'Where the war stands now'}</h3>
    ${LG_KEY}${ledgerRows(lg, his, fought)}${reckoning}</section>${last ? ledgerEnding(lg, sc.id) : ''}`;
}

function ledgerCampaignPanel(lg, st) {
  const ids = ledgerScenes(lg.c);
  const done = ids.filter((id) => st.laurels.includes(id));
  // Nothing to show until a scene has moved the standings: before that the panel only repeats the start.
  if (!done.length) return '';
  const at = { scene: done[done.length - 1], at: 'end' };
  const title = `after ${lg.scenes[at.scene].title}`;
  return `<section class="ledger" data-scene="${ids[0]}" aria-label="Where the war stands">
    <h2>Where the war stands ${esc(title)}</h2>
    ${LG_KEY}${ledgerRows(lg, track(lg, 'his', at), track(lg, 'fought', at))}
    <p class="quiet">Worked out from your counsel below. A decision you have not answered counts as what was done.</p></section>
    ${done.includes(ids[ids.length - 1]) ? ledgerEnding(lg, ids[ids.length - 1]) : ''}`;
}

// ---------- scene player ----------

async function renderScene(id) {
  const sc = await scene(id);
  const w = INDEX.wings.find((x) => x.id === sc.wing);
  document.body.dataset.palette = w ? w.palette : 'study';
  const st = getState();
  const prog = st.progress[id] || (st.progress[id] = { step: 0, choices: {}, done: false });
  const shown = sc.steps.slice(0, prog.step + 1);
  const lg = await ledgerFor(sc.campaign, id);
  if (lg && showIntro(lg, sc, prog)) return renderIntro(sc, w);
  tipsShown = [];

  app.innerHTML = `
  <main class="page scene">
    ${campaignBack(sc, w)}
    <header class="scene-head">
      <div class="portrait small">${grumpa(sc.outfit || 'study', { size: 84 })}</div>
      <div>
        <h1>${esc(sc.title)}</h1>
        <p class="sub">${esc(sc.place)} · ${esc(sc.date)} · You are ${esc(sc.role)}</p>
      </div>
    </header>
    ${sc.status !== 'checked' ? '<p class="draft-banner">Draft: not yet through the fact-check.</p>' : ''}
    ${lg ? ledgerStartPanel(lg, sc, prog.step === 0) : ''}
    <div class="steps">${shown.map((s) => renderStep(sc, s, prog, lg)).join('')}</div>
    <div class="scene-foot">${sceneFooter(sc, prog, lg && prog.done ? ledgerEndPanel(lg, sc) : '')}</div>
  </main>`;

  bindBlocks(sc);
  bindTips();
  app.querySelectorAll('[data-choose]').forEach((b) => b.addEventListener('click', () => {
    const [dec, opt] = b.dataset.choose.split(':');
    update((s) => {
      (s.tipsSeen = s.tipsSeen || {}).decision = true;
      s.progress[id].choices[dec] = opt;
      s.progress[id].at = Date.now();
      s.counsel = s.counsel || {};
      (s.counsel[id] = s.counsel[id] || {})[dec] = opt;
    });
    renderScene(id).then(() => document.getElementById(`step-${dec}`)?.scrollIntoView({ block: 'start' }));
  }));
  app.querySelectorAll('[data-reconsider]').forEach((b) => b.addEventListener('click', () => {
    const dec = b.dataset.reconsider;
    const idx = sc.steps.findIndex((s) => s.id === dec);
    update((s) => { delete s.progress[id].choices[dec]; s.progress[id].step = idx; s.progress[id].at = Date.now(); });
    renderScene(id).then(() => document.getElementById(`step-${dec}`)?.scrollIntoView({ block: 'start' }));
  }));
  app.querySelectorAll('[data-place]').forEach((pin) => pin.addEventListener('click', () => {
    const sec = pin.closest('.decision');
    const on = !pin.classList.contains('on');
    sec.querySelectorAll('[data-place]').forEach((p) => p.classList.remove('on'));
    pin.classList.toggle('on', on);
    sec.querySelectorAll('.option').forEach((o) => { o.hidden = on && o.dataset.at !== pin.dataset.place; });
    const all = sec.querySelector('[data-allopts]');
    all.hidden = !on;
    if (on) sec.querySelector('.option:not([hidden])')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }));
  app.querySelectorAll('[data-reason-open]').forEach((b) => b.addEventListener('click', () => {
    const box = b.closest('.decision').querySelector('.reason-form');
    box.hidden = false; b.hidden = true;
    box.querySelector('textarea').focus();
  }));
  app.querySelectorAll('[data-reason-cancel]').forEach((b) => b.addEventListener('click', () => {
    const sec = b.closest('.decision');
    sec.querySelector('.reason-form').hidden = true;
    sec.querySelector('[data-reason-open]').hidden = false;
  }));
  app.querySelectorAll('[data-reason-save]').forEach((b) => b.addEventListener('click', () => {
    const [dec, opt] = b.dataset.reasonSave.split(':');
    const text = b.closest('.reason-form').querySelector('textarea').value.trim();
    update((s) => {
      s.reasons = s.reasons || {};
      const r = (s.reasons[id] = s.reasons[id] || {});
      // Scene title, question and counsel go with the text so the sheet's Notes tab can show them plainly.
      const d = sc.steps.find((x) => x.id === dec);
      const o = d && d.options.find((x) => x.id === opt);
      if (text) r[dec] = { opt, text, at: new Date().toISOString(), scene: sc.title, q: d ? d.prompt : '', a: o ? o.label : '' };
      else delete r[dec];
    });
    renderScene(id).then(() => document.getElementById(`step-${dec}`)?.scrollIntoView({ block: 'start' }));
  }));
  app.querySelectorAll('[data-allopts]').forEach((b) => b.addEventListener('click', () => {
    const sec = b.closest('.decision');
    sec.querySelectorAll('[data-place]').forEach((p) => p.classList.remove('on'));
    sec.querySelectorAll('.option').forEach((o) => { o.hidden = false; });
    b.hidden = true;
  }));
  const next = app.querySelector('[data-next]');
  if (next) next.addEventListener('click', () => {
    const newStep = prog.step + 1;
    seeTips(tipsShown);   // read past: the tips above stay closed
    update((s) => {
      s.progress[id].step = newStep;
      s.progress[id].at = Date.now();
      const step = sc.steps[newStep];
      if (step && step.kind === 'cards') for (const c of step.cards) s.cards[c] = s.cards[c] || { at: new Date().toISOString(), scene: id };
      // Reaching the last step finishes the scene: the laurel and the way on come straight after it.
      if (newStep === sc.steps.length - 1 && step && step.kind !== 'decision') {
        s.progress[id].done = true;
        if (!s.laurels.includes(id)) s.laurels.push(id);
      }
    });
    renderScene(id).then(() => document.getElementById(`step-${sc.steps[newStep].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  });
  const fin = app.querySelector('[data-finish]');
  if (fin) fin.addEventListener('click', () => {
    seeTips(tipsShown);
    update((s) => { s.progress[id].done = true; s.progress[id].at = Date.now(); if (!s.laurels.includes(id)) s.laurels.push(id); });
    renderScene(id);
  });
  const rs = app.querySelector('[data-restart]');
  if (rs) {
    const box = app.querySelector('.restart .confirm');
    rs.addEventListener('click', () => { box.hidden = false; rs.hidden = true; box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
    app.querySelector('[data-restart-no]').addEventListener('click', () => { box.hidden = true; rs.hidden = false; });
    app.querySelector('[data-restart-yes]').addEventListener('click', () => {
      update((s) => { s.progress[id] = { step: 0, choices: {}, done: false, at: Date.now() }; });
      renderScene(id);
    });
  }
  const again = app.querySelector('[data-replay]');
  if (again) {
    const box = app.querySelector('.replay .confirm');
    again.addEventListener('click', () => { box.hidden = false; again.hidden = true; box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
    app.querySelector('[data-replay-no]').addEventListener('click', () => { box.hidden = true; again.hidden = false; });
    app.querySelector('[data-replay-yes]').addEventListener('click', () => {
      update((s) => { s.progress[id] = { step: 0, choices: {}, done: false, at: Date.now() }; });
      renderScene(id).then(() => window.scrollTo(0, 0));
    });
  }
  app.querySelectorAll('details.card-fold').forEach((d) => d.addEventListener('toggle', () => {
    if (d.open) OPEN_CARDS.add(d.dataset.card); else OPEN_CARDS.delete(d.dataset.card);
  }));
}

// Before the first scene that carries the standings: one short page on how the game works, shown once in all.
// Someone already partway through that scene is not stopped by it, unless Settings asked for it again.
function showIntro(lg, sc, prog) {
  const st = getState();
  if (st.tipsOff || st.introSeen || ledgerScenes(lg.c)[0] !== sc.id) return false;
  const started = prog.done || prog.step > 0 || Object.keys(prog.choices).length > 0;
  return !started || st.introAgain;
}

const INTRO = [
  'Each scene puts you in a dated moment of the war, as one of the people who gave counsel. At each decision you choose what to advise.',
  'One choice is always what was actually done. Whatever you choose, the scene goes on as it was fought.',
  'Three standings, Rome\'s anger, strength in the field and Italy, follow two wars: yours, moved by your counsel, and the war as it was fought. After Sentinum you see where yours would have ended.',
  'Tap † after any passage for its source and how firm it is. You can dispute anything there.'
];

function renderIntro(sc, w) {
  app.innerHTML = `<main class="page intro">
    ${campaignBack(sc, w)}
    <p class="eyebrow">${esc(sc.title)} · before you begin</p>
    <h1>How this game works</h1>
    ${INTRO.map((p) => `<p>${esc(p)}</p>`).join('')}
    <button class="btn primary" data-intro-begin>Begin the scene</button>
    <p><a class="help-link" href="#/help">Read How to play in full</a></p>
  </main>`;
  app.querySelector('[data-intro-begin]').addEventListener('click', () => {
    update((s) => { s.introSeen = true; s.introAgain = false; });
    renderScene(sc.id).then(() => window.scrollTo(0, 0));
  });
}

function campaignBack(sc, w) {
  const { c } = findCampaign(sc.campaign);
  return c && c.map ? backLink(`#/campaign/${c.id}`, 'The campaign map') : backLink(`#/wing/${sc.wing}`, w ? w.title : 'Back');
}

function sceneFooter(sc, prog, ledgerEnd = '') {
  const step = sc.steps[prog.step];
  const started = prog.step > 0 || Object.keys(prog.choices).length > 0;
  const restart = started && !prog.done ? `<div class="restart">
      <button class="link-btn" data-restart>Start this scene again</button>
      <div class="confirm" hidden><p>Start this scene again from the beginning? Your answers so far stay in the campaign record.</p>
        <button class="btn primary" data-restart-yes>Yes, start again</button> <button class="btn" data-restart-no>Keep my place</button></div>
    </div>` : '';
  if (step.kind === 'decision' && !prog.choices[step.id]) return restart;
  if (prog.step < sc.steps.length - 1) return `<button class="btn primary" data-next>Continue</button>${restart}`;
  if (!prog.done) return `<button class="btn primary" data-finish>Close the scene</button>${restart}`;
  const next = nextScene(sc);
  const onward = next ? `<a class="btn primary" href="${onwardHref(sc)}">On to ${esc(next.title)}</a>` : '';
  // A document from this campaign, offered as an optional break before the next scene.
  const docs = puzzlesFor(sc.id).filter((pz) => !(getState().desk || {})[pz.id]);
  return `${ledgerEnd}<div class="done">${laurel(40)}<p>Scene complete. Its cards are in your Codex.</p>
    ${docs.map((pz) => `<a class="btn doc-offer" href="#/desk/${pz.id}"><span class="eyebrow">A document from this campaign</span>${esc(pz.title)}</a>`).join('')}
    ${onward}
    <a class="btn" href="${findCampaign(sc.campaign).c?.map ? `#/campaign/${sc.campaign}` : `#/wing/${sc.wing}`}">${findCampaign(sc.campaign).c?.map ? 'Back to the campaign' : 'Back to the era'}</a>
    <div class="replay"><button class="btn quiet-btn" data-replay>Play again</button>
      <div class="confirm" hidden><p>Play this scene again from the beginning? Your laurel, your cards and your answers in the campaign record are kept.</p>
        <button class="btn primary" data-replay-yes>Yes, play it again</button> <button class="btn" data-replay-no>Keep it as it is</button></div></div></div>`;
}

function onwardHref(sc) {
  const next = nextScene(sc);
  return sc.transition && findCampaign(sc.campaign).c?.map ? `#/on/${sc.id}` : `#/scene/${next.id}`;
}

// The next playable scene in the same campaign, if any.
function nextScene(sc) {
  const { c } = findCampaign(sc.campaign);
  if (!c) return null;
  const list = c.scenes.filter((s) => s.file);
  const i = list.findIndex((s) => s.id === sc.id);
  return i >= 0 ? list[i + 1] || null : null;
}

// ---------- intermission: the campaign map between two scenes ----------
// Started by his tap on "On to …"; Skip always shows the end at once; reduced motion shows only the end.

// The box (in % of the map) around the points of a move, padded, at least a third of the map wide,
// and no wider than the map. Needs the map's own proportions, read from its viewBox.
async function cropFor(map, pts) {
  let aspect;
  try {
    const vb = (await svgText(map.src)).match(/viewBox="([\d.\s-]+)"/)[1].trim().split(/\s+/).map(Number);
    aspect = vb[2] / vb[3];
  } catch { return null; }
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  // Labels sit to the right of their pins, so leave more room on that side.
  const padL = 8, padR = 16, padY = 10;
  let x = Math.min(...xs) - padL, w = Math.max(...xs) - Math.min(...xs) + padL + padR;
  let y = Math.min(...ys) - padY, h = Math.max(...ys) - Math.min(...ys) + 2 * padY;
  // On screen the box is h/(w*aspect) times as tall as it is wide. Keep it between 3:4 and 1:1,
  // so it fits on a phone screen, and at least half the map wide, so labels stay at about
  // twice their drawn size and no more.
  const grow = (lo, size, min) => (size >= min ? [lo, size] : [lo - (min - size) / 2, min]);
  [x, w] = grow(x, w, 50);
  [y, h] = grow(y, h, w * aspect * 0.75);
  [x, w] = grow(x, w, Math.min(100, h / aspect));
  w = Math.min(w, 100); h = Math.min(h, 100);
  x = Math.max(0, Math.min(x, 100 - w)); y = Math.max(0, Math.min(y, 100 - h));
  if (w > 92 && h > 92) return null;
  return { x, y, w, h, ratio: `${(w * aspect).toFixed(3)} / ${h.toFixed(3)}` };
}

async function renderOn(id) {
  const sc = await scene(id);
  const { w, c } = findCampaign(sc.campaign);
  const next = nextScene(sc);
  const map = c && INDEX.maps[c.map];
  if (!next || !map || !sc.transition) { location.hash = next ? `#/scene/${next.id}` : `#/campaign/${sc.campaign}`; return; }
  document.body.dataset.palette = w.palette;
  const from = c.scenes.find((s) => s.id === id);
  const t = sc.transition;
  const located = (p) => p && !p.unlocated && 'lon' in p;
  const moving = located(from.site) && located(next.site);
  const pts = moving ? (t.route ? [from.site, ...t.route.points, next.site] : [from.site, next.site]).map((p) => project(map, p)) : [];
  const [x0, y0] = pts[0] || [];
  const [x1, y1] = pts[pts.length - 1] || [];
  const dot = (s, cls) => s.site && located(s.site)
    ? (() => { const [x, y] = project(map, s.site); return `<span class="pin scene-pin ${cls}" style="left:${x}%;top:${y}%" aria-hidden="true"><span class="dot">${c.scenes.indexOf(s) + 1}</span></span>`; })()
    : '';

  // Show only the part of the map the move crosses, so its labels stay legible on a phone.
  const crop = moving ? await cropFor(map, pts) : null;
  const wrapStyle = crop ? `style="position:absolute;width:${100 / crop.w * 100}%;left:${-crop.x / crop.w * 100}%;top:${-crop.y / crop.h * 100}%"` : '';

  app.innerHTML = `
  <main class="page intermission">
    ${backLink(`#/campaign/${c.id}`, 'The campaign map')}
    <p class="eyebrow">On to the next scene</p>
    <h1>${esc(next.title)}</h1>
    <p class="inter-date"><span data-date>${esc(from.date || '')}</span></p>
    <div class="inter-caption" hidden>
      ${renderBlock(sc, t)}
      ${t.route ? renderBlock(sc, t.route) : ''}
    </div>
    <div class="inter-actions">
      <button class="btn" data-skip>Skip</button>
      <a class="btn primary" href="#/scene/${next.id}" data-begin hidden>Begin ${esc(next.title)}</a>
    </div>
    ${crop ? `<div class="inter-crop" style="aspect-ratio:${crop.ratio}">` : ''}
    <div class="map-wrap inter-map" ${wrapStyle}>
      <img src="${esc(map.src)}" alt="${esc(map.alt)}" class="map-img">
      ${moving ? `<svg class="inter-route" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polyline points="${pts.map(([x, y]) => `${x},${y}`).join(' ')}" class="${t.route ? 'sourced' : 'ours'}"/></svg>` : ''}
      ${dot(from, 'done')}${dot(next, 'next')}
      ${moving ? `<span class="inter-marker" style="left:${x0}%;top:${y0}%" aria-hidden="true"></span>` : ''}
    </div>
    ${crop ? '</div>' : ''}
    ${moving && !t.route ? '<p class="line-key"><span class="swatch" aria-hidden="true"></span>the line is ours</p>' : ''}
    <button class="tap-hint" data-whole-map>See the whole map</button>
    <a class="btn quiet-btn" href="#/campaign/${c.id}">Back to the campaign</a>
  </main>`;
  app.querySelector('[data-whole-map]').addEventListener('click', () => openFigure(app.querySelector('.inter-map .map-img')));
  bindBlocks(sc);

  const marker = app.querySelector('.inter-marker');
  const anims = [];
  const end = () => {
    anims.forEach((a) => { try { a.finish(); } catch {} });
    if (marker) { marker.style.left = `${x1}%`; marker.style.top = `${y1}%`; }
    app.querySelector('[data-date]').textContent = next.date || '';
    app.querySelector('.inter-caption').hidden = false;
    app.querySelector('[data-skip]').hidden = true;
    app.querySelector('[data-begin]').hidden = false;
  };
  app.querySelector('[data-skip]').addEventListener('click', end);
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!moving || still || !marker.animate) return end();
  const dur = 2600;
  anims.push(marker.animate(pts.map(([x, y]) => ({ left: `${x}%`, top: `${y}%` })), { duration: dur, easing: 'ease-in-out', fill: 'forwards' }));
  anims[0].onfinish = end;
}

// Staged decisions are presentation only: they rearrange blocks the scene already has.
const letterBlocks = (sc) => new Set(sc.steps.filter((x) => x.stage === 'letter').flatMap((x) => x.letter.blocks));

const SEAL = `<svg class="seal" viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="26" fill="#8e2a1c"/><circle cx="30" cy="30" r="19" fill="none" stroke="#5e1a11" stroke-width="2"/><path d="M8 22 Q2 30 8 38 M52 22 Q58 30 52 38" stroke="#8e2a1c" stroke-width="5" fill="none"/></svg>`;

function renderCouncil(sc, s, chosen) {
  const seats = s.council.seats;
  const pos = ['top', 'left', 'right', 'bottom'];
  // The player's seat goes nearest the reader, at the bottom.
  const ordered = [...seats.filter((x) => !x.you), ...seats.filter((x) => x.you)];
  return `<figure class="council" aria-label="The council: ${esc(seats.map((x) => x.label).join(', '))}">
      ${ordered.map((x, i) => `<div class="seat seat-${x.you ? 'bottom' : pos[i]} ${x.you ? 'you' : ''}">
        ${x.you ? `<span class="seat-portrait">${grumpa(sc.outfit || 'study', { size: 56 })}</span>` : ''}
        <span><strong>${esc(x.label)}</strong>${x.note ? `<span class="seat-note">${esc(x.note)}</span>` : ''}</span></div>`).join('')}
      <div class="table">${chosen ? 'Your counsel is on the table' : 'The counsel on the table is below'}</div>
      <figcaption>${esc(s.council.caption || 'Who sat where is ours.')}</figcaption>
    </figure>`;
}

function renderStep(sc, s, prog, lg = null) {
  if (s.kind === 'brief') {
    const letters = letterBlocks(sc);
    // Only while the scene is at its start; someone resuming further down is not sent back up to it.
    const opening = sc.steps[0] === s && prog.step === 0;
    return `<section class="step brief" id="step-${s.id}">
      <h3 class="speaker">${esc(s.speaker)}</h3>${s.blocks.map((b, i) => (letters.has(b.id) ? `<div class="letter-sheet">${renderBlock(sc, b)}</div>` : renderBlock(sc, b)) + (opening && i === 0 ? tip('dagger') : '')).join('')}</section>`;
  }
  if (s.kind === 'reveal') {
    // The standings as it was fought come after what happened, so they give nothing away early.
    const i = sc.steps.indexOf(s);
    const d = sc.steps.slice(0, i).reverse().find((x) => x.kind === 'decision');
    // Only the first reveal after a decision carries them; a second reveal (Sentinum's) would repeat them.
    const first = d && !sc.steps.slice(sc.steps.indexOf(d) + 1, i).some((x) => x.kind === 'reveal');
    const fought = lg && first && prog.choices[d.id] ? ledgerFought(lg, sc, d, prog.choices[d.id]) : '';
    return `<section class="step reveal" id="step-${s.id}">
      <h3 class="speaker">${esc(s.title)}</h3>${s.blocks.map((b) => renderBlock(sc, b)).join('')}${fought ? tip('fought') + fought : ''}</section>`;
  }
  if (s.kind === 'cards') return `<section class="step cards" id="step-${s.id}">
      <h3 class="speaker">${esc(s.title)}</h3>
      <p class="quiet">${s.cards.length} cards, now in your Codex. Tap a title to read it here.</p>
      ${s.cards.map((cid) => renderCardFold(sc, sc.cards.find((c) => c.id === cid))).join('')}</section>`;
  if (s.kind === 'decision') {
    const chosen = prog.choices[s.id];
    const decisions = sc.steps.filter((x) => x.kind === 'decision');
    const count = `<p class="eyebrow step-count">Decision ${decisions.indexOf(s) + 1} of ${decisions.length}</p>`;
    const map = s.map && INDEX.maps[s.map.id];
    const o = chosen && s.options.find((x) => x.id === chosen);
    const pins = map ? s.map.places.map((p) => {
      const [x, y] = project(map, p);
      const box = p.box ? `width:${p.box[0]}%;height:${p.box[1]}%;` : '';
      const sel = o && o.place === p.id ? 'on' : '';
      return chosen
        ? `<span class="pin place-pin ${p.box ? 'box' : ''} ${sel}" style="left:${x}%;top:${y}%;${box}" aria-hidden="true"></span>`
        : `<button class="pin place-pin ${p.box ? 'box' : ''}" data-place="${p.id}" style="left:${x}%;top:${y}%;${box}" aria-label="${esc(p.label)}"></button>`;
    }) : [];
    const mapHtml = map ? `<div class="decision-map">${renderMap(map, pins)}${tapHint('See the map at full size')}
        <p class="map-hint">${chosen ? 'The place of your counsel is marked.' : 'Tap a place on the map to see the counsel that concerns it, or choose below.'}${s.map.caption ? `&nbsp;${srcButton(s.map.caption)}` : ''}</p></div>` : '';
    const stage = s.stage || 'default';
    const council = stage === 'council' ? renderCouncil(sc, s, chosen) : '';
    if (!chosen) return `<section class="step decision stage-${stage}" id="step-${s.id}">
        ${count}${lg ? ledgerNow(lg, sc, s) : ''}<h3 class="prompt">${esc(s.prompt)}</h3>${tip('decision')}
        ${mapHtml}${council}
        ${stage === 'letter' ? '<p class="eyebrow options-head">Your reply</p>' : ''}
        ${s.options.map((op) => `<button class="option" data-choose="${s.id}:${op.id}" ${op.place ? `data-at="${op.place}"` : ''}>${esc(op.label)}</button>`).join('')}
        <button class="link-btn" data-allopts hidden>Show all the counsel</button></section>`;
    const why = reasonFor(getState(), sc.id, s.id, o.id);
    const sealed = stage === 'letter';
    return `<section class="step decision chosen stage-${stage}" id="step-${s.id}">
        ${count}<h3 class="prompt">${esc(s.prompt)}</h3>
        ${mapHtml}${council}
        <div class="your-choice ${sealed ? 'sealed' : ''}">${sealed ? SEAL : ''}<span class="eyebrow">${sealed ? `Your reply${s.letter.to ? ` to ${esc(s.letter.to)}` : ''}, sealed` : 'Your counsel'}</span><p>${esc(o.label)}</p>
        <p class="kind kind-${o.kind}">${o.kind === 'counterfactual' ? '<span class="cf-tag">Counterfactual</span> ' : ''}${esc(o.kind_note || '')}</p>
        ${why ? `<p class="reason-text"><span class="eyebrow">Your reasoning</span>${esc(why)}</p>` : ''}
        <button class="link-btn" data-reason-open>${why ? 'Edit your reasoning' : 'Add your reasoning'}</button>
        <div class="reason-form" hidden>
          <label for="why-${s.id}">Why this counsel? Optional. Type, or tap the microphone on the keyboard to dictate.</label>
          <textarea id="why-${s.id}" rows="4">${esc(why)}</textarea>
          <button class="btn primary" data-reason-save="${s.id}:${o.id}">Save my reasoning</button> <button class="btn" data-reason-cancel>Cancel</button>
        </div></div>
        ${consequenceFor(sc, s, o, lg).map((b) => renderBlock(sc, b)).join('')}
        ${lg ? ledgerAfter(lg, sc, s, o.id) : ''}
        <button class="link-btn" data-reconsider="${s.id}">Reconsider this choice</button></section>`;
  }
  return '';
}

// A consequence block with a `when` shows only where his war meets it, as it stood before this decision.
function consequenceFor(sc, d, o, lg) {
  const his = lg && track(lg, 'his', { scene: sc.id, before: d.id });
  return o.consequence.filter((b) => !b.when || (his && meets(b.when, his)));
}

// Each passage ends in a small dagger: tap it for the sources and Grumpa's verdict.
function srcButton(b) {
  const st = getState();
  const disputed = st.disputes.some((d) => d.ref === b.id);
  const mark = disputed ? 'dispute' : st.marks[b.id];
  const label = `Sources${(b.cites || []).length ? `: ${b.cites.join('; ')}` : ''}`;
  return `<button class="src ${mark ? `mark-${mark}` : ''}" data-about="${b.id}" aria-label="${esc(label)}" title="${esc(label)}">†</button>`;
}

function renderBlock(sc, b) {
  const cf = b.confidence === 'counterfactual';
  return `<div class="block ${cf ? 'counterfactual' : ''}" data-block="${b.id}" data-scene="${sc.id}">
    ${cf ? '<span class="cf-tag">Counterfactual</span>' : ''}
    ${b.figure ? renderFigure(b.figure, sc, b) : ''}
    <p class="${b.figure ? 'caption' : ''}">${esc(b.text)}&nbsp;${srcButton(b)}</p>
    ${b.quote ? renderQuote(b.quote) : ''}
  </div>`;
}

function renderFigure(f, sc, b) {
  const credit = f.credit ? `<span class="credit">${f.credit_url ? `<a href="${esc(f.credit_url)}" target="_blank" rel="noopener">${esc(f.credit)}</a>` : esc(f.credit)}</span>` : '';
  const stepped = f.steps && f.steps.length && sc;
  return `<figure class="art ${f.kind === 'photo' ? 'photo' : ''} ${stepped ? 'stepped' : ''}" ${stepped ? `data-stepped="${esc(b.id)}" data-nsteps="${f.steps.length}"` : ''}>
    ${stepped ? '<div class="svg-host" role="img" aria-label="' + esc(f.alt) + '"></div>' : ''}
    <img src="${esc(f.src)}" alt="${esc(f.alt)}" loading="lazy" onerror="this.closest('figure').hidden=true">
    ${credit}
    ${stepped ? `<div class="step-ctl">
      <p class="eyebrow step-of" aria-live="polite"></p>
      ${f.steps.map((s, i) => `<div class="step-cap" data-cap="${i + 1}" hidden>${renderBlock(sc, s)}</div>`).join('')}
      <div class="step-btns">
        <button class="btn diagram-btn" data-step-next>Next step of the diagram</button>
        <button class="btn diagram-btn quiet-btn" data-step-all>Show it all</button>
        <button class="btn diagram-btn quiet-btn" data-step-again hidden>Step through it again</button>
      </div></div>` : ''}
    ${tapHint()}
  </figure>`;
}

// ---------- diagrams built in steps ----------
// Groups marked data-step="n" appear at step n (and stay, unless data-step-end says when they go).
// He adds each step with Next; Show all jumps to the end; nothing advances on its own.
// The viewer, and reduced-motion mode at the start, show the full diagram.

const STEP_AT = {};   // block id -> current step, kept across re-renders of the scene
const SVG_TEXT = {};  // src -> svg markup
let SVG_SEQ = 0;

// Drawings and maps are put into the page itself rather than shown as <img>: a browser paints an
// SVG image once, and Safari often does so before the SVG's embedded font has loaded, leaving the
// labels blank until the picture is enlarged. Inline text is repainted when the font arrives.
// Each copy gets its own ids and its own font-family name, so two drawings on one page cannot
// clash (each SVG embeds only the letters it uses).
async function svgText(src) {
  if (!SVG_TEXT[src]) {
    const r = await fetch(src);
    if (!r.ok) throw new Error(src);
    SVG_TEXT[src] = await r.text();
  }
  return SVG_TEXT[src];
}
function scopeSvg(text) {
  const n = ++SVG_SEQ;
  return text
    .replace(/\bid="([^"]+)"/g, `id="s${n}-$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#s${n}-$1)`)
    .replace(/href="#([^"]+)"/g, `href="#s${n}-$1"`)
    .replace(/Chronicle Serif/g, `Chronicle Serif s${n}`);
}
async function inlineSvgs(root = app) {
  const imgs = [...root.querySelectorAll('img[src$=".svg"]:not([data-inlined])')].filter((img) => !img.closest('figure.stepped'));
  await Promise.all(imgs.map(async (img) => {
    img.dataset.inlined = '1';
    try {
      const host = document.createElement('div');
      host.className = `svg-inline ${img.classList.contains('map-img') ? 'map-svg' : ''}`;
      host.innerHTML = scopeSvg(await svgText(img.getAttribute('src')));
      host.querySelector('svg').setAttribute('aria-label', img.alt);
      img.before(host);
      img.hidden = true;
      if (!img.closest('.viewer')) host.addEventListener('click', () => openFigure(img));
    } catch { delete img.dataset.inlined; }
  }));
}

async function bindStepped(fig) {
  const id = fig.dataset.stepped;
  const n = Number(fig.dataset.nsteps);
  const img = fig.querySelector('img');
  const host = fig.querySelector('.svg-host');
  try {
    const src = img.getAttribute('src');
    host.innerHTML = scopeSvg(await svgText(src));
  } catch { fig.querySelector('.step-ctl').hidden = true; return; }
  const svg = host.querySelector('svg');
  svg.removeAttribute('role');
  svg.setAttribute('aria-hidden', 'true');
  img.hidden = true;
  host.addEventListener('click', () => openFigure(img));
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!(id in STEP_AT)) STEP_AT[id] = still ? n : 0;
  const show = (k, fresh) => {
    STEP_AT[id] = k;
    svg.querySelectorAll('[data-step]').forEach((g) => {
      const from = Number(g.dataset.step);
      const to = g.dataset.stepEnd ? Number(g.dataset.stepEnd) : Infinity;
      const on = from <= k && k <= to;
      g.style.display = on ? 'inline' : 'none';
      g.classList.toggle('step-in', Boolean(fresh) && on && from === k && !still);
    });
    fig.querySelectorAll('[data-cap]').forEach((c) => { c.hidden = Number(c.dataset.cap) !== k; });
    fig.querySelector('.step-of').textContent = k === 0 ? `The ground · ${n} steps to add` : `Step ${k} of ${n}`;
    fig.querySelector('[data-step-next]').hidden = k >= n;
    fig.querySelector('[data-step-all]').hidden = k >= n;
    fig.querySelector('[data-step-again]').hidden = k < n;
  };
  fig.querySelector('[data-step-next]').addEventListener('click', () => show(Math.min(n, STEP_AT[id] + 1), true));
  fig.querySelector('[data-step-all]').addEventListener('click', () => show(n, false));
  fig.querySelector('[data-step-again]').addEventListener('click', () => show(0, false));
  show(STEP_AT[id], false);
}

function openFigure(img) {
  const wrap = document.createElement('div');
  wrap.className = 'viewer';
  const drawn = /\.svg$/.test(img.getAttribute('src'));
  wrap.innerHTML = `<button class="btn primary" data-close>Close</button>
    <div class="viewer-body ${drawn ? 'full-size' : ''}"><img src="${img.getAttribute('src')}" alt="${esc(img.alt)}"></div>
    <p class="quiet">${drawn ? 'Shown at full size. Scroll to see the rest; tap anywhere to close.' : 'Turn the phone sideways for a larger view.'}</p>`;
  document.body.appendChild(wrap);
  wrap.addEventListener('click', () => wrap.remove());
  inlineSvgs(wrap);
}

// The English under a quotation opens in place, in a scene or on the campaign page.
function bindQuotes() {
  app.querySelectorAll('.q-btn').forEach((btn) => btn.addEventListener('click', () => {
    const fig = btn.closest('figure');
    const target = fig.querySelector(`[data-lang="${btn.dataset.q}"]`);
    target.hidden = !target.hidden;
    btn.classList.toggle('on', !target.hidden);
    btn.setAttribute('aria-expanded', String(!target.hidden));
  }));
}

function renderQuote(q) {
  return `<figure class="quote">
    <blockquote lang="${q.lang === 'grc' ? 'grc' : 'la'}">${esc(q.la)}</blockquote>
    <figcaption>${esc(q.cite)}</figcaption>
    <div class="q-tabs"><button class="q-btn" data-q="en" aria-expanded="false">English</button></div>
    <p class="q-trans" data-lang="en" hidden>${esc(q.en)} <span class="quiet">(${q.en_src === 'ours' ? 'our translation' : esc(q.en_src)})</span></p>
  </figure>`;
}

// In a scene the deeper cut is a list of titles; each card opens in place. Open cards stay open
// when the scene redraws (after the sources sheet closes, for instance).
const OPEN_CARDS = new Set();
function renderCardFold(sc, c) {
  if (!c) return '';
  return `<details class="card-fold" data-card="${esc(c.id)}" ${OPEN_CARDS.has(c.id) ? 'open' : ''}>
    <summary><span class="tier tier-${c.tier}">${TIER_LABEL[c.tier] || ''}</span><span class="fold-title">${esc(c.title)}</span></summary>
    ${renderCard(sc, c, true)}
  </details>`;
}

function renderCard(sc, c, folded = false) {
  if (!c) return '';
  return `<article class="card" id="card-${c.id}">
    ${folded ? '' : `<header><span class="tier tier-${c.tier}">${TIER_LABEL[c.tier] || ''}</span><h4>${esc(c.title)}</h4></header>`}
    ${c.ruling ? `<p class="ruling">Grumpa's ruling (${esc(c.ruling.date)}): ${esc(c.ruling.note)}</p>` : ''}
    ${c.blocks.map((b) => renderBlock(sc, b)).join('')}
  </article>`;
}

function findBlock(sc, id) {
  const walk = (blocks) => {
    for (const b of blocks) {
      if (b.id === id) return b;
      const s = b.figure && b.figure.steps && b.figure.steps.find((x) => x.id === id);
      if (s) return s;
    }
    return undefined;
  };
  if (sc.reveal) { const b = walk(sc.reveal); if (b) return b; }
  for (const s of sc.steps || []) {
    if (s.blocks) { const b = walk(s.blocks); if (b) return b; }
    if (s.outcome && s.outcome.id === id) return s.outcome;
    if (s.map && s.map.caption && s.map.caption.id === id) return s.map.caption;
    if (s.options) for (const o of s.options) {
      const b = walk(o.consequence); if (b) return b;
      const m = (o.moves || []).find((x) => x.why && x.why.id === id); if (m) return m.why;
    }
  }
  if (sc.ledger) {
    const ev = (sc.ledger.events || []).find((x) => x.why && x.why.id === id); if (ev) return ev.why;
    const b = walk(sc.ledger.notes || []); if (b) return b;
  }
  const L = INDEX && sc.campaign && findCampaign(sc.campaign).c?.ledger;
  if (L) {
    const s = L.standings.find((x) => x.why && x.why.id === id); if (s) return s.why;
    if (L.drift && L.drift.why && L.drift.why.id === id) return L.drift.why;
    if (L.ending) {
      const E = L.ending;
      const b = walk([...E.opening, ...E.lines.map((x) => x.block), ...E.verdicts.map((x) => x.block), ...(E.near ? [E.near] : [])]); if (b) return b;
    }
  }
  for (const c of sc.cards || []) { const b = walk(c.blocks); if (b) return b; }
  if (sc.transition) { const b = walk([sc.transition, sc.transition.route].filter(Boolean)); if (b) return b; }
  return null;
}

function bindBlocks(sc) {
  bindQuotes();
  app.querySelectorAll('[data-about]').forEach((btn) => btn.addEventListener('click', () => openAbout(sc, findBlock(sc, btn.dataset.about))));
  app.querySelectorAll('.art img').forEach((img) => img.addEventListener('click', () => openFigure(img)));
  app.querySelectorAll('[data-stepped]').forEach((fig) => bindStepped(fig));
  bindEnlarge();
  inlineSvgs();
}

// ---------- the "about this" sheet: sources and Grumpa's verdict ----------

function openAbout(sc, b) {
  if (!b) return;
  seeTips(['dagger']);
  const st = getState();
  const sources = { ...((findCampaign(sc.campaign).c || {}).ledger?.sources || {}), ...(sc.sources || {}) };
  const srcLinks = (b.cites || []).map((c) => {
    const key = Object.keys(sources).find((k) => c.startsWith(k));
    const s = key && sources[key];
    return `<li>${esc(c)}${s ? ` — <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>` : ''}</li>`;
  }).join('');
  const sheet = document.createElement('div');
  sheet.className = 'sheet-wrap';
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="About this passage">
    <p class="eyebrow">${esc(CONF_LABEL[b.confidence] || '')}</p>
    <p class="excerpt">${esc(b.text)}</p>
    ${srcLinks ? `<h4>Sources</h4><ul class="sources">${srcLinks}</ul>` : '<p class="quiet">No source: this line is the game\'s own.</p>'}
    ${b.note ? `<p class="note">${esc(b.note)}</p>` : ''}
    ${st.disputes.some((d) => d.ref === b.id) ? '<p class="quiet">You have disputed this passage; it is in your Notebook.</p>' : ''}
    <div class="verdicts">
      <button class="btn ${st.marks[b.id] === 'knew' ? 'on' : ''}" data-mark="knew">Knew it</button>
      <button class="btn ${st.marks[b.id] === 'new' ? 'on' : ''}" data-mark="new">New to me</button>
      <button class="btn dispute" data-dispute>I dispute this</button>
    </div>
    <div class="dispute-form" hidden>
      <label for="dnote">What's wrong? Type, or tap the microphone on the keyboard to dictate.</label>
      <textarea id="dnote" rows="5"></textarea>
      <button class="btn primary" data-send>Save my dispute</button>
    </div>
    <button class="btn quiet-btn close" data-close>Close</button>
  </div>`;
  document.body.appendChild(sheet);
  const close = () => { sheet.remove(); renderSceneOrStay(sc); };
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
  sheet.querySelector('[data-close]').addEventListener('click', close);
  sheet.querySelectorAll('[data-mark]').forEach((btn) => btn.addEventListener('click', () => {
    const m = btn.dataset.mark;
    update((s) => { if (s.marks[b.id] === m) delete s.marks[b.id]; else s.marks[b.id] = m; });
    sendMark(b.id, sc.id, getState().marks[b.id] || 'cleared');
    close();
  }));
  sheet.querySelector('[data-dispute]').addEventListener('click', () => {
    sheet.querySelector('.dispute-form').hidden = false;
    sheet.querySelector('textarea').focus();
  });
  sheet.querySelector('[data-send]').addEventListener('click', () => {
    const note = sheet.querySelector('textarea').value.trim();
    if (!note) { sheet.querySelector('textarea').focus(); return; }
    addDispute({ sceneId: sc.id, ref: b.id, excerpt: b.text, note });
    sheet.querySelector('.sheet').innerHTML = `<p class="excerpt">Saved to your Notebook${CONFIG.endpoint ? ' and sent to the server' : ''}. Thank you.</p><button class="btn primary" data-close>Close</button>`;
    sheet.querySelector('[data-close]').addEventListener('click', close);
  });
}

function renderSceneOrStay(sc) {
  const y = window.scrollY;
  const [, view] = (location.hash || '#/').split('/');
  const arg = location.hash.split('/')[2];
  const p = view === 'scene' ? renderScene(sc.id) : view === 'codex' ? renderCodex(arg) : view === 'campaign' ? renderCampaign(arg) : view === 'desk' && arg ? renderPuzzle(arg) : null;
  Promise.resolve(p).then(() => window.scrollTo(0, y));
}

// ---------- codex ----------

async function renderCodex(cardId) {
  const st = getState();
  const unlocked = Object.entries(st.cards);
  const groups = {};
  for (const [cid, meta] of unlocked) {
    if (!SCENE_FILES[meta.scene]) continue;
    const sc = await scene(meta.scene);
    const c = sc.cards.find((x) => x.id === cid);
    if (c) (groups[sc.wing] = groups[sc.wing] || []).push({ sc, c });
  }
  if (cardId) {
    for (const list of Object.values(groups)) {
      const hit = list.find((x) => x.c.id === cardId);
      if (hit) {
        app.innerHTML = `<main class="page">${backLink('#/codex', 'Codex')}${renderCard(hit.sc, hit.c)}</main>`;
        bindBlocks(hit.sc);
        return;
      }
    }
  }
  app.innerHTML = `<main class="page">${backLink()}
    <h1>Codex</h1>
    ${unlocked.length ? '' : '<p class="quiet">Cards unlock as you finish scenes.</p>'}
    ${Object.entries(groups).map(([wid, list]) => `<h2>${esc(INDEX.wings.find((w) => w.id === wid)?.title || wid)}</h2>
      <ul class="codex-list">${list.map(({ c }) => `<li><a href="#/codex/${c.id}"><span class="tier tier-${c.tier}">${TIER_LABEL[c.tier]}</span> ${esc(c.title)}</a></li>`).join('')}</ul>`).join('')}
  </main>`;
}

// ---------- notebook ----------

function renderNotebook() {
  const st = getState();
  const newOnes = Object.entries(st.marks).filter(([, m]) => m === 'new').map(([ref]) => ref);
  app.innerHTML = `<main class="page notebook">${backLink()}
    <h1>Notebook</h1>
    <h2>Disputes</h2>
    ${st.disputes.length ? `<ul class="nb-list">${st.disputes.slice().reverse().map((d) => `<li>
      <p class="excerpt">“${esc(d.excerpt)}”</p><p>${esc(d.note)}</p>
      <p class="quiet">${new Date(d.at).toLocaleDateString()} · ${esc(sceneTitle(d.sceneId))} · ${d.sent ? 'sent to the server' : 'saved on this device'}</p></li>`).join('')}</ul>` : '<p class="quiet">None yet. Tap the † at the end of any passage to see its sources or dispute it.</p>'}
    <h2>New to me</h2>
    ${newOnes.length ? `<p>${newOnes.length} passage${newOnes.length > 1 ? 's' : ''} marked.</p>` : '<p class="quiet">Passages you mark “New to me” are counted here.</p>'}
    <h2>Notes</h2>
    <textarea id="note" rows="4" placeholder="A note for yourself"></textarea>
    <button class="btn" data-addnote>Add note</button>
    <ul class="nb-list">${st.notes.slice().reverse().map((n) => `<li><p>${esc(n.text)}</p><p class="quiet">${new Date(n.at).toLocaleDateString()}</p></li>`).join('')}</ul>
    <button class="btn quiet-btn" data-print>Print or save as PDF</button>
  </main>`;
  app.querySelector('[data-addnote]').addEventListener('click', () => {
    const t = app.querySelector('#note').value.trim();
    if (!t) return;
    update((s) => s.notes.push({ id: `n${Date.now().toString(36)}`, text: t, at: new Date().toISOString() }));
    renderNotebook();
  });
  app.querySelector('[data-print]').addEventListener('click', () => window.print());
}

// ---------- the Source Desk: puzzles on primary evidence ----------
// A puzzle unlocks when its scene earns a laurel. Tap-only: choose one reading, then see the evidence.
// Where the reading is disputed, no answer is marked simply right: the named positions are shown,
// with the one the editors print.

const DESK_KIND = {
  restore: 'Restore the inscription',
  legend: 'Read the coin legend',
  interpolation: 'Find the later addition',
  place: 'Place the fragment'
};

const puzzlesFor = (sceneId) => Object.values(DESK).filter((pz) => pz.scene === sceneId && pz.status === 'checked');

function renderDesk() {
  const st = getState();
  const all = Object.values(DESK).filter((pz) => pz.status === 'checked');
  const open = all.filter((pz) => st.laurels.includes(pz.scene));
  const locked = all.filter((pz) => !st.laurels.includes(pz.scene));
  app.innerHTML = `<main class="page desk-page">${backLink()}
    <h1>Source Desk</h1>
    <p class="sub">Inscriptions, coins and texts from the campaigns, to read for yourself.</p>
    ${open.length ? `<ul class="desk-list">${open.map((pz) => {
      const done = (st.desk || {})[pz.id];
      return `<li><a href="#/desk/${pz.id}"><span><span class="eyebrow">${esc(DESK_KIND[pz.type] || '')}</span><strong>${esc(pz.title)}</strong>
        <span class="dates">From ${esc(sceneTitle(pz.scene))}</span></span>${done ? '<span class="solved">Read ✓</span>' : '<span class="go">Open ›</span>'}</a></li>`;
    }).join('')}</ul>` : '<p class="quiet">Documents appear here as you finish scenes.</p>'}
    ${locked.length ? `<h2>Still to come</h2><ul class="desk-list locked">${locked.map((pz) => `<li><span>${esc(DESK_KIND[pz.type] || '')}: opens after ${esc(sceneTitle(pz.scene))}</span></li>`).join('')}</ul>` : ''}
  </main>`;
}

function renderPuzzle(id) {
  const pz = DESK[id];
  const st = getState();
  if (!pz || !st.laurels.includes(pz.scene)) return renderDesk();
  const w = INDEX.wings.find((x) => x.id === SCENE_WING[pz.scene]);
  document.body.dataset.palette = w ? w.palette : 'study';
  const mine = (st.desk || {})[pz.id];
  const o = pz.object;
  const isPassage = pz.type === 'interpolation';
  const sentIds = new Set((pz.passage || []).map((s) => s.id));
  const extras = (pz.choices || []).filter((c) => !sentIds.has(c.id));
  const choice = (cid) => (pz.passage || []).find((s) => s.id === cid) || (pz.choices || []).find((c) => c.id === cid);
  const meta = [o.name, (o.corpus || []).join('; '), o.date, o.findspot, o.now].filter(Boolean).map(esc).join(' · ');
  const drawing = o.figure ? renderFigure(o.figure) : '';
  const shownText = mine ? o.transcription : (o.shown || '');
  const transcription = shownText ? `<div class="transcription"><span class="eyebrow">${mine ? 'The text as printed' : 'The text as it stands'}</span>
      <p lang="${o.lang === 'osc' ? 'osc' : o.lang === 'grc' ? 'grc' : 'la'}">${esc(shownText).replace(/\n/g, '<br>')}</p>
      ${mine && o.translation ? `<p class="quiet">${esc(o.translation)} <span>(our translation)</span></p>` : ''}
      ${mine && o.transcription_note ? `<p class="quiet">${esc(o.transcription_note)}</p>` : ''}</div>` : '';

  let body;
  if (!mine) {
    body = isPassage
      ? `<div class="passage">${pz.passage.map((s) => `<button class="sentence" data-pick="${s.id}">${esc(s.text)}</button>`).join(' ')}</div>
        ${extras.map((c) => `<button class="option" data-pick="${c.id}">${esc(c.text)}</button>`).join('')}`
      : pz.choices.map((c) => `<button class="option" data-pick="${c.id}">${esc(c.text)}</button>`).join('');
  } else {
    const a = pz.answer;
    const picked = choice(mine.choice);
    let verdict;
    if (a.kind === 'disputed') {
      verdict = `<div class="verdict disputed"><p><span class="eyebrow">Your reading</span>${esc(picked?.text)}</p>
        ${isPassage
          ? `<p><span class="eyebrow">A disputed passage</span>Left out as a later addition: <strong>${esc(choice(a.printed)?.text)}</strong>${a.printed_by ? ` (${esc(a.printed_by)})` : ''}.</p>`
          : `<p><span class="eyebrow">A disputed reading</span>The editors print: <strong>${esc(choice(a.printed)?.text)}</strong>${a.printed_by ? ` (${esc(a.printed_by)})` : ''}.</p>`}
        <ul class="positions">${a.positions.map((p) => `<li><strong>${esc(choice(p.choice)?.text)}</strong>: ${esc(p.who)}${(p.cites || []).length ? ` <span class="quiet">(${esc(p.cites.join('; '))})</span>` : ''}</li>`).join('')}</ul></div>`;
    } else {
      const right = mine.choice === a.choice;
      const target = choice(a.choice);
      const yours = isPassage ? 'Your choice' : 'Your reading';
      const theirs = isPassage ? (right ? 'The later addition, as the editors mark it' : 'The editors mark this as the later addition') : (right ? 'The same as the editors' : 'The editors read');
      verdict = `<div class="verdict ${right ? 'right' : ''}"><p><span class="eyebrow">${yours}</span>${esc(picked?.text)}</p>
        <p><span class="eyebrow">${theirs}</span>${right && !isPassage ? '' : esc(target?.text)}</p></div>`;
    }
    body = `${isPassage ? `<div class="passage read">${pz.passage.map((s) => `<span class="sentence ${s.id === pz.answer.choice || s.id === pz.answer.printed ? 'added' : ''} ${s.id === mine.choice ? 'mine' : ''}">${esc(s.text)}</span>`).join(' ')}</div>` : ''}
      ${verdict}
      <section class="step reveal"><h3 class="speaker">The evidence</h3>${pz.reveal.map((b) => renderBlock(pz, b)).join('')}</section>
      <button class="link-btn" data-repick>Answer again</button>`;
  }
  const next = nextScene({ id: pz.scene, campaign: findCampaignOf(pz.scene) });
  app.innerHTML = `<main class="page puzzle">${backLink('#/desk', 'Source Desk')}
    <p class="eyebrow">${esc(DESK_KIND[pz.type] || '')}</p>
    <h1>${esc(pz.title)}</h1>
    <p class="sub">${meta}</p>
    ${drawing}${transcription}
    <h3 class="prompt">${esc(pz.prompt)}</h3>
    ${body}
    ${mine && next ? `<div class="scene-foot"><a class="btn primary" href="${onwardHref({ id: pz.scene, campaign: findCampaignOf(pz.scene), transition: true })}">On to ${esc(next.title)}</a></div>` : ''}
  </main>`;
  bindBlocks(pz);
  app.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
    update((s) => { s.desk = s.desk || {}; s.desk[pz.id] = { choice: b.dataset.pick, at: new Date().toISOString() }; });
    renderPuzzle(id);
    app.querySelector('.verdict')?.scrollIntoView({ block: 'start' });
  }));
  app.querySelector('[data-repick]')?.addEventListener('click', () => {
    update((s) => { delete s.desk[pz.id]; });
    renderPuzzle(id);
  });
}

function findCampaignOf(sceneId) {
  for (const w of INDEX.wings) for (const c of w.campaigns) if (c.scenes.some((s) => s.id === sceneId)) return c.id;
  return null;
}

// ---------- settings ----------

// His personal link, so he can open the game on another device, or again after losing the icon.
const personalLink = () => `${location.origin}${location.pathname}?key=${encodeURIComponent(syncKey())}`;

function syncSection() {
  if (!syncEnabled()) return '<p>Your progress is saved on this device only. To keep it in step with another device, open the game from your personal link.</p>';
  const link = personalLink();
  const mail = `mailto:?subject=${encodeURIComponent("Grumpa's Chronicle: my personal link")}&body=${encodeURIComponent(`Open this link to play with my progress:\n\n${link}`)}`;
  return `<p>Your progress is kept in step between your phone and computer.</p>
    <h3 class="sub-head">Your personal link</h3>
    <p>Open this link on any phone or computer to play with the same progress. Keep it to yourself: anyone with it can see and change your progress.</p>
    <input class="link-box" type="text" readonly value="${esc(link)}" aria-label="Your personal link">
    <div class="row wrap"><button class="btn primary" data-copy-link>Copy the link</button>
      <a class="btn" href="${esc(mail)}">Email it to myself</a></div>
    <p class="copied quiet" aria-live="polite"></p>
    <p>On an iPhone: open the link in Safari, tap the Share button, then Add to Home Screen.</p>
    <p>On a computer: open the link and bookmark it.</p>`;
}

function bindSyncSection() {
  const btn = app.querySelector('[data-copy-link]');
  if (!btn) return;
  const box = app.querySelector('.link-box');
  const said = app.querySelector('.copied');
  box.addEventListener('focus', () => box.select());
  btn.addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(box.value); ok = true; } catch {}
    if (!ok) { box.focus(); box.select(); try { ok = document.execCommand('copy'); } catch {} }
    said.textContent = ok ? 'Copied. You can paste it into a message or an email.' : 'The link is selected above. Copy it from there.';
  });
}

function renderSettings() {
  const st = getState();
  app.innerHTML = `<main class="page">${backLink()}
    <h1>Settings</h1>
    <h2>Text size</h2>
    <div class="row"><button class="btn" data-fs="-1" aria-label="Smaller text">A−</button>
      <span class="fs-val">${st.textSize}</span>
      <button class="btn" data-fs="1" aria-label="Larger text">A+</button></div>
    <p>The quick brown fox: <span lang="la">arma virumque cano</span>.</p>
    <h2>Saving</h2>
    ${syncSection()}
    <h2>Tips</h2>
    <label class="check"><input type="checkbox" data-tips ${st.tipsOff ? '' : 'checked'}> Show first-time tips</label>
    <p class="quiet">Each tip shows once, the first time its part of the game appears. Tips you close are kept with your progress, on your phone and computer alike.</p>
    <button class="btn primary" data-tips-again>Show the intro and tips again</button>
    <p class="tips-said quiet" aria-live="polite"></p>
    <h2>Start over</h2>
    <p class="quiet">Clears scenes and laurels. Your disputes and notes are kept.</p>
    <button class="btn quiet-btn" data-reset>Clear my progress</button>
    <div class="confirm" hidden><p>Clear all progress?</p><button class="btn primary" data-reset-yes>Yes, clear it</button> <button class="btn" data-reset-no>Keep it</button></div>
  </main>`;
  app.querySelectorAll('[data-fs]').forEach((b) => b.addEventListener('click', () => {
    update((s) => { s.textSize = Math.max(20, Math.min(28, s.textSize + Number(b.dataset.fs))); });
    applyTextSize(); renderSettings();
  }));
  bindSyncSection();
  app.querySelector('[data-tips]').addEventListener('change', (e) => {
    update((s) => { s.tipsOff = !e.target.checked; });
  });
  app.querySelector('[data-tips-again]').addEventListener('click', () => {
    update((s) => { s.tipsSeen = {}; s.tipsOff = false; s.introSeen = false; s.introAgain = true; });
    app.querySelector('[data-tips]').checked = true;
    app.querySelector('.tips-said').textContent = 'The intro shows the next time you open the Caudine Forks, and each tip the next time its part of the game appears.';
  });
  app.querySelector('[data-reset]').addEventListener('click', () => { app.querySelector('.confirm').hidden = false; });
  app.querySelector('[data-reset-no]').addEventListener('click', () => { app.querySelector('.confirm').hidden = true; });
  app.querySelector('[data-reset-yes]').addEventListener('click', () => { resetProgress(); renderSettings(); });
}

boot();
