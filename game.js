'use strict';
const $ = id => document.getElementById(id);
const WORDS = ['go', 'stop', 'up', 'down', 'left', 'right'];
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const COLS = 7, ROWS = 9, MIN_MARGIN = 0.1;   // sous ce seuil, le jeu demande de répéter
let model = null, mode = 'game';

/* ---------- Labyrinthe ---------- */
const g = { level: 1, state: 'ready', time: 0, moving: null };
const ctx = $('maze').getContext('2d');
const key = (x, y) => y * COLS + x;
const open = (x, y, d) => g.links[key(x, y)].has(d);

function newLevel() {
  g.links = Array.from({ length: COLS * ROWS }, () => new Set());
  const back = { up: 'down', down: 'up', left: 'right', right: 'left' }, seen = new Set([0]), stack = [[0, 0]];
  const link = (x, y, d) => { g.links[key(x, y)].add(d); g.links[key(x + DIRS[d][0], y + DIRS[d][1])].add(back[d]); };
  const inside = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const next = Object.keys(DIRS).filter(d => inside(x + DIRS[d][0], y + DIRS[d][1]) && !seen.has(key(x + DIRS[d][0], y + DIRS[d][1])));
    if (!next.length) { stack.pop(); continue; }
    const d = next[Math.random() * next.length | 0], n = [x + DIRS[d][0], y + DIRS[d][1]];
    link(x, y, d); seen.add(key(...n)); stack.push(n);
  }
  // Des passages en plus rendent les premiers niveaux plus faciles.
  for (let i = Math.max(2, 14 - g.level * 3); i > 0; i--) {
    const x = Math.random() * COLS | 0, y = Math.random() * ROWS | 0, d = Object.keys(DIRS)[Math.random() * 4 | 0];
    if (inside(x + DIRS[d][0], y + DIRS[d][1])) link(x, y, d);
  }
  g.total = Math.min(6, 2 + g.level);
  const cells = Array.from({ length: COLS * ROWS - 2 }, (_, i) => i + 1).sort(() => Math.random() - 0.5);
  g.gems = new Set(cells.slice(0, g.total));
  g.x = g.px = 0; g.y = g.py = 0; g.moving = null;
  hud(); draw();
}

/* Le héros avance jusqu'au prochain mur ou croisement. */
function move(d) {
  if (g.moving) {
    const back = DIRS[d][0] === -DIRS[g.moving][0] && DIRS[d][1] === -DIRS[g.moving][1];
    if (back) { g.x += DIRS[d][0]; g.y += DIRS[d][1]; g.moving = d; g.queued = null; } else g.queued = d;
    return true;
  }
  if (!open(g.x, g.y, d)) return false;
  g.moving = d; step();
  return true;
}
function step() { g.x += DIRS[g.moving][0]; g.y += DIRS[g.moving][1]; }
function arrived() {
  if (g.gems.delete(key(g.x, g.y))) hud();
  if (g.x === COLS - 1 && g.y === ROWS - 1 && !g.gems.size) {
    g.moving = g.queued = null; g.state = 'won';
    return overlay('Niveau réussi !', `En ${clock(g.time)}. Dites « go » pour le niveau suivant.`);
  }
  const d = g.moving;
  g.moving = null;
  if (g.queued && open(g.x, g.y, g.queued)) { const q = g.queued; g.queued = null; move(q); return; }
  if (open(g.x, g.y, d) && g.links[key(g.x, g.y)].size === 2) { g.moving = d; step(); }
  else g.queued = null;
}

const clock = t => `${t / 60 | 0}:${String(t % 60 | 0).padStart(2, '0')}`;
function hud() {
  $('level').textContent = g.level; $('time').textContent = clock(g.time);
  $('gems').textContent = `${g.total - g.gems.size}/${g.total}`;
}
function overlay(title, text) {
  $('overlay').hidden = !title;
  if (title) { $('ovTitle').textContent = title; $('ovText').textContent = text; }
}

function draw() {
  const box = $('maze').getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (!box.width) return;
  const W = Math.round(box.width * dpr), H = Math.round(box.height * dpr);
  if ($('maze').width !== W || $('maze').height !== H) { $('maze').width = W; $('maze').height = H; }
  const c = Math.min(W / (COLS + 0.3), H / (ROWS + 0.3)), ox = (W - c * COLS) / 2, oy = (H - c * ROWS) / 2;
  const at = (x, y) => [ox + (x + 0.5) * c, oy + (y + 0.5) * c];
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = '#fff8e1'; ctx.lineWidth = c * 0.72; ctx.lineCap = 'round';
  ctx.beginPath();
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) for (const d of ['right', 'down'])
    if (open(x, y, d)) { ctx.moveTo(...at(x, y)); ctx.lineTo(...at(x + DIRS[d][0], y + DIRS[d][1])); }
  ctx.stroke();
  // Sortie : fermée (contour) tant qu'il reste des gemmes.
  const [ex, ey] = at(COLS - 1, ROWS - 1), r = c * 0.24;
  ctx.lineWidth = c * 0.07; ctx.strokeStyle = ctx.fillStyle = '#1b1f3b';
  ctx.beginPath(); ctx.rect(ex - r, ey - r, 2 * r, 2 * r); ctx.stroke();
  if (!g.gems.size) { ctx.fillStyle = '#ffd23f'; ctx.fill(); ctx.stroke(); }
  ctx.fillStyle = '#12a594';
  for (const k of g.gems) {
    const [x, y] = at(k % COLS, k / COLS | 0), s = c * 0.2;
    ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y); ctx.fill();
  }
  const [hx, hy] = at(g.px, g.py);
  ctx.fillStyle = '#ff5a4e'; ctx.beginPath(); ctx.arc(hx, hy, c * 0.27, 0, 7); ctx.fill();
  ctx.fillStyle = '#1b1f3b';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(hx + s * c * 0.09, hy - c * 0.04, c * 0.04, 0, 7); ctx.fill(); }
}

let last = 0;
function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (mode === 'game' && g.state === 'play') {
    g.time += dt; $('time').textContent = clock(g.time);
    if (g.moving) {
      const gap = Math.abs(g.x - g.px) + Math.abs(g.y - g.py), s = dt * 16;
      if (s >= gap) { g.px = g.x; g.py = g.y; arrived(); }
      else { g.px += Math.sign(g.x - g.px) * s; g.py += Math.sign(g.y - g.py) * s; }
    }
    draw();
  }
  requestAnimationFrame(loop);
}

/* La prédiction vient du modèle ; l'action associée est de la programmation classique. */
function command(w) {
  if (w === 'go') {
    if (g.state === 'won') { g.level++; g.time = 0; newLevel(); }
    if (g.state !== 'play') { g.state = 'play'; overlay(); }
  } else if (w === 'stop') {
    if (g.state === 'play') { g.state = 'paused'; overlay('Pause', 'Dites « go » pour reprendre.'); }
  } else if (g.state !== 'play') {
    say(`« ${w} » compris. Dites d'abord « go ».`);
  } else if (!move(w)) say(`« ${w} » : il y a un mur.`);
}

/* ---------- Test du modèle ---------- */
const t = { list: [], i: 0, hits: [] };
function newTest() {
  t.list = [...WORDS, ...WORDS, ...WORDS].sort(() => Math.random() - 0.5); t.i = 0; t.hits = [];
  showTest();
}
function showTest() {
  const done = t.i === t.list.length, ok = t.hits.filter(h => h[0] === h[1]).length;
  $('promptLabel').textContent = done ? 'Accuracy avec votre voix' : 'Dites';
  $('prompt').textContent = done ? `${Math.round(100 * ok / t.i)} %` : t.list[t.i];
  $('prompt').className = done ? 'prompt done' : 'prompt';
  $('progress').textContent = done ? `${ok} mots reconnus sur ${t.i}` : `Mot ${t.i + 1} sur ${t.list.length}${t.i ? `, ${ok} reconnus` : ''}`;
  if (!done) { $('results').replaceChildren(); return; }
  const n = (a, b) => t.hits.filter(h => h[0] === a && h[1] === b).length;
  $('results').innerHTML = `<table><caption>Lignes : mot demandé. Colonnes : mot prédit.</caption><tr><td style="background:none"></td>${WORDS.map(w => `<th>${w}</th>`).join('')}</tr>${
    WORDS.map(a => `<tr><th>${a}</th>${WORDS.map(b => `<td class="${n(a, b) ? (a === b ? 'ok' : 'bad') : ''}">${n(a, b) || ''}</td>`).join('')}</tr>`).join('')}</table>`;
}

/* ---------- Voix ---------- */
const say = s => { $('heard').textContent = s; };
function show(word, weak) {
  for (const li of $('words').children) li.className = li.textContent === word ? (weak ? 'weak' : 'hit') : '';
}
function onWord(r, ms) {
  if (mode === 'test') {
    if (t.i >= t.list.length) return;
    const want = t.list[t.i++];
    t.hits.push([want, r.label]);
    show(r.label, want !== r.label);
    say(want === r.label ? `« ${r.label} » : correct` : `« ${want} » demandé, « ${r.label} » prédit`);
    return showTest();
  }
  const weak = r.margin < MIN_MARGIN;
  show(r.label, weak);
  if (weak) return say(`Pas sûr (« ${r.label} » ?). Répétez.`);
  say(`Compris : « ${r.label} » en ${(ms / 1000).toFixed(2).replace('.', ',')} s`);
  command(r.label);
}

const mic = new Mic(a => VQ.predict(model, a), onWord, v => { $('meter').style.transform = `scaleX(${v})`; });
function micOff(msg) {
  mic.stop(); $('meter').style.transform = 'scaleX(0)'; $('micLabel').textContent = 'Activer le micro'; if (msg) say(msg);
}
$('mic').onclick = async () => {
  if (mic.on) return micOff('Micro coupé.');
  $('mic').disabled = true;
  try {
    await mic.start();
    $('micLabel').textContent = 'Micro actif. Toucher pour couper';
    say('Dites un seul mot, puis une courte pause.');
  } catch (e) {
    micOff(e.name === 'NotAllowedError' ? 'Micro refusé. Autorisez-le dans les réglages du navigateur.'
      : e.name === 'NotFoundError' ? 'Aucun micro trouvé.'
      : !window.isSecureContext ? 'Le micro exige une adresse https.' : 'Impossible d\'ouvrir le micro sur ce navigateur.');
  }
  $('mic').disabled = false;
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mic.on) { micOff('Micro coupé.'); if (mode === 'game') command('stop'); }
});

function setMode(m) {
  if (m === mode) return;
  if (g.state === 'play') command('stop');
  mode = m; $('game').hidden = m !== 'game'; $('test').hidden = m !== 'test';
  $('tabGame').setAttribute('aria-pressed', m === 'game'); $('tabTest').setAttribute('aria-pressed', m === 'test');
  show(null);
  if (m === 'test') newTest(); else draw();
}
$('tabGame').onclick = () => setMode('game');
$('tabTest').onclick = () => setMode('test');
$('restart').onclick = newTest;
// Clavier : secours sur ordinateur (flèches, Entrée = go, Échap = stop).
addEventListener('keydown', e => {
  const w = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'go', Escape: 'stop' }[e.key];
  if (!w || mode !== 'game' || (e.key === 'Enter' && e.target.tagName === 'BUTTON')) return;
  e.preventDefault(); command(w);
});
addEventListener('resize', draw);

$('words').innerHTML = WORDS.map(w => `<li>${w}</li>`).join('');
newLevel();
overlay('Prêt ?', 'Ramassez les gemmes, puis rejoignez la sortie en bas à droite. Dites « go » pour commencer.');
requestAnimationFrame(loop);
fetch('model.bin').then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(b => {
  model = VQ.parse(b); VQ.classify(model, new Float32Array(981));   // premier calcul lent fait avant de jouer
  $('mic').disabled = false; say('Modèle prêt. Activez le micro.');
}).catch(() => say('Le modèle n\'a pas pu être chargé. Rechargez la page.'));
