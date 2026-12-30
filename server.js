import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { SECTIONS, FIELDS } from './fields.js';
import { createAgent } from './agent.js';

const ROOT = import.meta.dirname;
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const PORT = Number(process.env.PORT || 4050);
const HOST = process.env.HOST || '127.0.0.1';
fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });

const PW_FILE = path.join(DATA, 'password.txt');
if (!process.env.ADMIN_PASSWORD && !fs.existsSync(PW_FILE)) fs.writeFileSync(PW_FILE, crypto.randomBytes(9).toString('base64url') + '\n', { mode: 0o600 });
const PASSWORD = process.env.ADMIN_PASSWORD || fs.readFileSync(PW_FILE, 'utf8').trim();
if (!PASSWORD) throw new Error(`${PW_FILE} is empty. Put a password in it, or delete it to get a new one.`);

const db = new DatabaseSync(path.join(DATA, 'game.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS teams (id INTEGER PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS players (id INTEGER PRIMARY KEY, name TEXT NOT NULL, household TEXT NOT NULL, age TEXT NOT NULL,
  answers TEXT NOT NULL DEFAULT '{}', off_limits TEXT NOT NULL DEFAULT '',
  team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS scores (id INTEGER PRIMARY KEY, team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  points INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS questions (id INTEGER PRIMARY KEY, category TEXT NOT NULL, prompt TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '', points INTEGER NOT NULL DEFAULT 10, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS live (id INTEGER PRIMARY KEY CHECK (id = 1), question_id INTEGER REFERENCES questions(id) ON DELETE SET NULL,
  revealed INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO live (id) VALUES (1);
CREATE TABLE IF NOT EXISTS guests (id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, name TEXT NOT NULL, joined INTEGER NOT NULL);
`);
// speed: the question on now is a speed question. round: goes up each time the buttons open. first_guest: who clicked first.
for (const [name, type] of [['game', 'TEXT'], ['speed', 'INTEGER NOT NULL DEFAULT 0'], ['round', 'INTEGER NOT NULL DEFAULT 0'], ['first_guest', 'INTEGER'], ['leverage', "TEXT NOT NULL DEFAULT '{}'"], ['times', 'INTEGER NOT NULL DEFAULT 5']])
  if (!db.prepare('PRAGMA table_info(live)').all().some(c => c.name === name)) db.exec(`ALTER TABLE live ADD COLUMN ${name} ${type}`);
if (!db.prepare('PRAGMA table_info(questions)').all().some(c => c.name === 'survey_field')) db.exec('ALTER TABLE questions ADD COLUMN survey_field TEXT');
const all = (q, ...a) => db.prepare(q).all(...a);
const get = (q, ...a) => db.prepare(q).get(...a);
const run = (q, ...a) => db.prepare(q).run(...a);

// ---------- html ----------
class Safe { constructor(s) { this.s = s; } }
const esc = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(esc).join('')
  : v == null || v === false ? '' : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const h = (s, ...v) => new Safe(s.reduce((o, x, i) => o + x + (i < v.length ? esc(v[i]) : ''), ''));

const page = (title, body, tab) => h`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<link rel="stylesheet" href="/style.css"></head><body>
${tab && h`<nav><b>Game Night</b>${[['game', '/admin', 'Game'], ['players', '/admin/players', 'Players'], ['survey', '/admin/survey', 'Survey'], ['questions', '/admin/questions', 'Edit questions'], ['agent', '/admin/agent', 'Agent']]
  .map(([k, u, l]) => h`<a href="${u}" class="${k === tab ? 'on' : ''}">${l}</a>`)}
<a href="/tv" target="_blank">TV screen ↗</a><form method="post" action="/logout"><button class="link">Sign out</button></form></nav>`}
<main>${body}</main></body></html>`;
const post = (action, inner, cls = 'inline') => h`<form method="post" action="${action}" class="${cls}">${inner}</form>`;
const options = (list, sel) => list.map(([v, l]) => h`<option value="${v}" ${String(v) === String(sel ?? '') && new Safe('selected')}>${l}</option>`);
const confirmBtn = (label, msg) => h`<button class="danger" data-confirm="${msg}" onclick="return confirm(this.dataset.confirm)">${label}</button>`;

// ---------- data ----------
const teams = () => all(`SELECT t.*, COALESCE((SELECT SUM(points) FROM scores WHERE team_id=t.id),0) score,
  (SELECT COUNT(*) FROM players WHERE team_id=t.id) players FROM teams t ORDER BY t.id`);
const live = () => get(`SELECT q.*, l.revealed, l.speed FROM live l JOIN questions q ON q.id=l.question_id`);

// A question's category decides its game. Any category not listed here is Trivia.
const GAMES = ['Trivia', 'Who is it?', 'Family Feud', 'Challenge', 'Final question'];
const FEUD = 'Family Feud';
const gameOf = category => GAMES.find(g => g.toLowerCase() === category.trim().toLowerCase()) || 'Trivia';
const currentGame = () => { const q = live(); return q ? gameOf(q.category) : get('SELECT game FROM live').game; };
// Trivia goes from easy to hard with the topics mixed. Other games keep the order they were written in.
const questionsIn = game => all('SELECT * FROM questions ORDER BY id').filter(q => gameOf(q.category) === game)
  .sort((a, b) => game === 'Trivia' ? a.points - b.points || a.id * 37 % 101 - b.id * 37 % 101 || a.id - b.id : 0);
// Every change of question goes through here, so the next one never starts with the last one's speed setting or winner.
const setLive = (game, id = null) => run('UPDATE live SET game=?, question_id=?, revealed=0, speed=0, first_guest=NULL, leverage=?', game, id, '{}');
// leverage is { teamId: times }. Older games stored a list of team ids, which all meant 5x.
const levered = () => {
  try {
    const raw = JSON.parse(get('SELECT leverage FROM live').leverage || '{}');
    if (Array.isArray(raw)) return Object.fromEntries(raw.map(id => [String(id), 5]));
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(Object.entries(raw).filter(([, n]) => Number.isInteger(n) && n >= 1).map(([id, n]) => [String(id), n]));
  } catch { return {}; }
};
const leverOf = id => levered()[String(id)] || 0;
const leverLabel = () => teams().filter(t => leverOf(t.id)).map(t => `${t.name} on ${leverOf(t.id)}x`).join(', ');
const lastTimes = () => get('SELECT times FROM live').times || 5;
const ask = q => { run('UPDATE questions SET used=1 WHERE id=?', q.id); setLive(gameOf(q.category), q.id); };
function nextQuestion(game, current) {
  const list = questionsIn(game), at = list.findIndex(q => q.id === current) + 1;
  return [...list.slice(at), ...list.slice(0, at)].find(q => !q.used && q.id !== current);
}
// Family Feud answers are shown one by one: "Omar (9)" is an answer and how many people gave it.
const feudAnswers = q => gameOf(q.category) !== FEUD ? null : q.answer.split(/\n|(?<=\(\d+\)), /).map(x => x.trim()).filter(Boolean).slice(0, 10)
  .map((x, i) => { const m = /^(.*?)\s*\((\d+)\)$/.exec(x); return { text: m ? m[1] : x, count: m ? Number(m[2]) : null, shown: !!(q.revealed & (1 << i)) }; });
// Speed questions: null when the buttons are not in play, otherwise the round and who was first, if anyone.
// Once the answer is on the TV nobody new can click. Family Feud shows answers during play, so it stays open.
function speedRound() {
  const q = live();
  if (!q?.speed) return null;
  const { round, id, name } = get('SELECT l.round, g.id, g.name FROM live l LEFT JOIN guests g ON g.id=l.first_guest');
  return id || !q.revealed || gameOf(q.category) === FEUD ? { round, id, name } : null;
}
// Trivia always shows "I want to answer" on the TV. A click counts only after the host opens the button.
function buzzState() {
  const q = live();
  if (!q) return null;
  const trivia = gameOf(q.category) === 'Trivia', s = speedRound();
  if (s) return { ...s, open: true };
  if (!trivia || q.revealed) return null;
  return { round: get('SELECT round FROM live').round, id: null, name: null, open: false };
}
// The server handles one click at a time and only the first finds first_guest empty, so there is always exactly one winner.
// The round stops a late click from an earlier round from counting in this one.
const claim = (guest, round) => speedRound()?.round === round
  && run('UPDATE live SET first_guest=? WHERE speed=1 AND round=? AND first_guest IS NULL', guest.id, round).changes === 1;
const speedText = () => { const s = speedRound(); return !s ? 'The buttons are closed.' : s.id ? `${s.name} was first` : 'Waiting for the first click…'; };
const SOUNDS = [['correct', 'Correct'], ['wrong', 'Wrong'], ['drum', 'Drum roll'], ['applause', 'Applause'], ['horn', 'Air horn'], ['sad', 'Sad trombone'], ['boing', 'Boing'], ['fanfare', 'Fanfare']];
let soundCue = 0, soundName = '', musicOn = false;
// Short sounds made in the browser, so the host can hit them with no audio files.
const SOUND_JS = `let audioCtx,musicTimer=0,musicOn=false,heardSound=0,soundReady=false;
function audio(){if(!audioCtx)audioCtx=new AudioContext();if(audioCtx.state==='suspended')audioCtx.resume();return audioCtx}
function beep(freq,start,dur,type,vol){const c=audio(),o=c.createOscillator(),g=c.createGain();o.type=type||'square';o.frequency.value=freq;g.gain.setValueAtTime(vol||0.07,start);g.gain.exponentialRampToValueAtTime(0.001,start+dur);o.connect(g);g.connect(c.destination);o.start(start);o.stop(start+dur+0.02)}
function noise(start,dur,vol){const c=audio(),n=c.createBuffer(1,Math.floor(c.sampleRate*dur),c.sampleRate),d=n.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/d.length,1.4);const s=c.createBufferSource(),g=c.createGain();s.buffer=n;g.gain.value=vol||0.12;s.connect(g);g.connect(c.destination);s.start(start)}
function playSound(name){const c=audio(),t=c.currentTime;if(name==='correct'){beep(660,t,0.12,'sine',0.09);beep(880,t+0.12,0.2,'sine',0.09)}else if(name==='wrong'){beep(180,t,0.28,'sawtooth',0.08);beep(130,t+0.22,0.4,'sawtooth',0.08)}else if(name==='drum'){for(let i=0;i<14;i++)beep(80+i*3,t+i*0.065,0.05,'triangle',0.11)}else if(name==='applause'){for(let i=0;i<8;i++)noise(t+i*0.08,0.18,0.08)}else if(name==='horn'){beep(392,t,0.5,'sawtooth',0.09);beep(494,t+0.02,0.48,'square',0.04)}else if(name==='sad'){beep(392,t,0.22,'sawtooth',0.07);beep(370,t+0.24,0.22,'sawtooth',0.07);beep(349,t+0.48,0.22,'sawtooth',0.07);beep(311,t+0.72,0.6,'sawtooth',0.07)}else if(name==='boing'){const o=c.createOscillator(),g=c.createGain();o.type='sine';o.frequency.setValueAtTime(160,t);o.frequency.exponentialRampToValueAtTime(620,t+0.16);o.frequency.exponentialRampToValueAtTime(120,t+0.42);g.gain.setValueAtTime(0.1,t);g.gain.exponentialRampToValueAtTime(0.001,t+0.45);o.connect(g);g.connect(c.destination);o.start(t);o.stop(t+0.46)}else if(name==='fanfare'){[523,659,784,1046].forEach((f,i)=>beep(f,t+i*0.13,0.18,'square',0.07))}}
function setMusic(on){if(on===musicOn&&(!on||musicTimer))return;musicOn=on;clearInterval(musicTimer);musicTimer=0;if(!on)return;const notes=[392,494,587,494,440,523,659,523];let i=0;const step=()=>{const c=audio();beep(notes[i%notes.length],c.currentTime,0.15,'triangle',0.05);if(i%2===0)beep(notes[i%notes.length]/2,c.currentTime,0.15,'sine',0.035);i++};step();musicTimer=setInterval(step,180)}
function hearSound(s,music){if(!soundReady){heardSound=s&&s.n||0;soundReady=true}else if(s&&s.n!==heardSound){heardSound=s.n;playSound(s.name)}setMusic(!!music)}
document.addEventListener('pointerdown',()=>{audio();if(musicOn&&!musicTimer){musicOn=false;setMusic(true)}},{passive:true});`;
const COLORS = ['#d9402b', '#1f6fd1', '#1c8a55', '#8a4fc7', '#c77700', '#0f8b94'];

const freeColor = () => COLORS.find(c => !teams().some(t => t.color === c)) || COLORS[0];

function assign(everyone) {
  const ts = teams();
  if (!ts.length) return;
  if (everyone) run('UPDATE players SET team_id=NULL');
  const ps = all('SELECT id, household, age, team_id FROM players');
  const house = p => p.household.trim().toLowerCase();
  const size = {};
  for (const p of ps) size[house(p)] = (size[house(p)] || 0) + 1;
  const todo = ps.filter(p => !p.team_id).map(p => ({ p, r: Math.random() }))
    .sort((a, b) => size[house(b.p)] - size[house(a.p)] || house(a.p).localeCompare(house(b.p)) || a.r - b.r).map(x => x.p);
  for (const p of todo) {
    const rate = t => {
      const m = ps.filter(x => x.team_id === t.id);
      return [m.length, (house(p) ? m.filter(x => house(x) === house(p)).length : 0) * 2 + (p.age ? m.filter(x => x.age === p.age).length : 0), Math.random()];
    };
    const best = ts.map(t => ({ t, k: rate(t) })).sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2])[0].t;
    p.team_id = best.id;
    run('UPDATE players SET team_id=? WHERE id=?', best.id, p.id);
  }
}

const agent = createAgent({ db, all, get, run, assign, colors: freeColor });

// ---------- pages ----------
const formPage = (err, form) => {
  const val = k => form ? String(form.get(k) || '') : '';
  return page('Family Game Night', h`<div class="hero"><h1>Family Game Night</h1>
<p>Tell us a little about yourself. Your answers become questions in the game, so keep them secret until then.</p></div>
<form method="post" action="/submit" class="card stack">
${err && h`<p class="err">${err}</p>`}
<label>Your name<input name="name" required maxlength="80" autocomplete="name" value="${val('name')}"></label>
<label>Your household<small>So we can split homes across teams. For example: "Sam and Rita's house".</small><input name="household" required maxlength="80" value="${val('household')}"></label>
${SECTIONS.map(s => h`<fieldset><legend>${s.title}</legend><p class="muted">${s.hint}</p>${s.fields.map(f => h`<label>${f.label}
${f.long ? h`<textarea name="${f.key}" rows="3" maxlength="600">${val(f.key)}</textarea>` : h`<input name="${f.key}" maxlength="${f.tally ? 60 : 200}" value="${val(f.key)}">`}</label>`)}</fieldset>`)}
<fieldset><legend>Before you send</legend>
<label>Is anything off limits?<small>Only the host sees this.</small><textarea name="off_limits" rows="2" maxlength="600">${val('off_limits')}</textarea></label>
<label class="check"><input type="checkbox" name="ok" value="1" required ${val('ok') && new Safe('checked')}> I'm happy for my other answers to be read out at the game.</label>
<label class="hp" aria-hidden="true">Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></fieldset>
<button class="big">Send my answers</button></form>`);
};

const notice = (title, text) => page(title, h`<div class="hero"><h1>${title}</h1><p>${text}</p><p><a href="/">Fill it in for someone else</a></p></div>`);

const loginPage = err => page('Host sign in', h`<div class="hero"><h1>Host sign in</h1></div><form method="post" action="/login" class="card stack narrow">
${err && h`<p class="err">${err}</p>`}<label>Password<input type="password" name="password" required autofocus autocomplete="current-password"></label><button class="big">Sign in</button></form>`);

// Shows the winner without reloading, so points the host is typing are not lost.
const FIRST_JS = `(async()=>{const p=document.getElementById('first');let v='';for(;;){try{const r=await fetch('/admin/first.json?since='+v);if(r.redirected){location.href='/login';return}if(!r.ok)throw 0;
v=r.headers.get('x-version');const d=await r.json();if(p.textContent!==d.text)p.textContent=d.text;p.className=d.won?'won':''}catch{await new Promise(r=>setTimeout(r,1000))}}})()`;

function gamePage() {
  const ts = teams(), q = live(), game = currentGame(), feud = q && feudAnswers(q), list = game ? questionsIn(game) : [];
  const log = all('SELECT s.*, t.name, t.color FROM scores s JOIN teams t ON t.id=s.team_id ORDER BY s.id DESC LIMIT 30');
  const left = g => questionsIn(g).filter(x => !x.used).length, remaining = list.filter(x => !x.used).length;
  const cur = q && h`<input type="hidden" name="question" value="${q.id}">`;
  const undo = s => post(`/admin/scores/${s.id}/delete`, h`<button class="link">Undo</button>`);
  const teamTools = h`<div class="teams">${ts.map(t => h`<section class="team" style="--c:${t.color}"><h2>${t.name} <small class="muted">${t.players} players</small></h2>
${post(`/admin/teams/${t.id}/points`, h`<input type="number" name="points" required step="1" min="-10000" max="10000" placeholder="Points, or -5" aria-label="Points for ${t.name}"><input name="note" placeholder="Reason (optional)" maxlength="120" aria-label="Reason"><button>Add</button>`, 'row')}
${post(`/admin/teams/${t.id}/edit`, h`<input name="name" value="${t.name}" required maxlength="40" aria-label="Team name"><input type="color" name="color" value="${t.color}" aria-label="Color"><button>Save</button>`, 'row')}
${post(`/admin/teams/${t.id}/delete`, confirmBtn('Delete team', `Delete ${t.name} and all its points?`))}</section>`)}</div>
${post('/admin/teams', h`<input name="name" placeholder="New team name" required maxlength="40" aria-label="New team name"><button>Add team</button>`, 'row')}`;
  return page('Game', h`<div class="strip">${ts.map(t => h`<div style="background:${t.color}"><span>${t.name}</span><b>${t.score}</b></div>`)}</div>
${ts.length > 0 && h`<div class="row scoreset">${ts.map(t => post(`/admin/teams/${t.id}/score`, h`<label class="pts">${t.name}<input type="number" name="score" value="${t.score}" required step="1" min="-100000" max="100000" aria-label="Score for ${t.name}"></label><button>Set score</button>`, 'row'))}</div>`}
<div class="card sounds"><p class="muted">Sounds play on this page and on the TV. Tap the TV once if it stays silent.</p><div class="row">${SOUNDS.map(([id, label]) => h`<button type="button" data-sound="${id}">${label}</button>`)}<button type="button" data-sound="music">Party music</button><button type="button" data-sound="stop">Stop music</button></div></div>
${!ts.length && h`<section class="card"><h2>Add your teams to start</h2>${teamTools}</section>`}
${post('/admin/live/game', GAMES.map(g => h`<button name="game" value="${g}" class="${g === game ? 'primary' : ''}" ${g === game && new Safe('aria-current="true"')}>${g} <small>${left(g)}</small></button>`), 'row games')}
<div class="row resetgames"><span class="muted">Reset a game</span>${GAMES.filter(g => questionsIn(g).length).map(g => post('/admin/live/restart', h`<input type="hidden" name="game" value="${g}">${confirmBtn(`Reset ${g}`, `Mark every ${g} question as not asked? Points stay as they are.`)}`))}</div>
<section class="card stage">${!game ? h`<h1>Pick a game to start</h1><p class="muted">The number is how many questions are left in it.</p>`
  : q ? h`<p class="muted">${game}${q.category !== game && ` · ${q.category}`} · ${remaining} left after this</p><p class="ask">${q.prompt}</p>
${feud ? h`<p class="muted">Tap an answer to show it on the TV.</p>${post('/admin/live/reveal', h`${cur}${feud.map((a, i) => h`<button name="index" value="${i}" class="${a.shown ? 'shown' : ''}" aria-pressed="${a.shown ? 'true' : 'false'}"><span>${i + 1}. ${a.text}</span><b>${a.count}</b></button>`)}`, 'feud')}`
  : h`<p class="ans">${game === 'Challenge' ? 'How to win' : 'Answer'}: <b class="pre">${q.answer || 'none written'}</b></p>`}
${ts.length > 0 && h`<div class="speed"><p class="muted">Leverage: a correct answer wins that many times the points. A miss loses that many times the points.</p>
${post('/admin/live/leverage', h`${cur}<label class="pts">Times<input type="number" name="times" value="${lastTimes()}" required step="1" min="1" max="100"></label>${ts.map(t => h`<button name="team" value="${t.id}" class="${leverOf(t.id) ? 'primary' : ''}">${leverOf(t.id) ? `${t.name} is on ${leverOf(t.id)}x` : `${t.name} leverage`}</button>`)}`, 'row')}
${teams().some(t => leverOf(t.id)) ? h`<div class="row">${ts.filter(t => leverOf(t.id)).map(t => post('/admin/live/miss', h`${cur}<button name="team" value="${t.id}" class="danger">${t.name} missed ${leverOf(t.id)}x, lose ${q.points * leverOf(t.id)}</button>`))}</div>` : ''}</div>`}
${ts.length > 0 && post('/admin/live/award', h`${cur}<label class="pts">Points<input type="number" name="points" value="${q.points}" required step="1" min="-10000" max="10000"></label>${ts.map(t => h`<button name="team" value="${t.id}" style="background:${t.color}">${leverOf(t.id) ? `${t.name} ${leverOf(t.id)}x` : t.name}</button>`)}`, 'award')}
${log[0] && h`<div class="row last"><span>Last: <b>${log[0].points > 0 ? '+' : ''}${log[0].points} ${log[0].name}</b></span> ${undo(log[0])}</div>`}
${game === 'Trivia' ? (!q.revealed || q.speed) ? h`<div class="speed"><p class="muted">Trivia answer button</p><p id="first" class="${speedRound()?.id ? 'won' : ''}" aria-live="assertive">${q.speed ? speedText() : 'The answer button is on the TV, but closed.'}</p>
${!q.revealed ? h`<div class="row">${q.speed ? h`${post('/admin/live/speed', h`${cur}<button name="on" value="1">Clear and let everyone click again</button>`)}${post('/admin/live/speed', h`${cur}<button>Close the answer button</button>`)}` : post('/admin/live/speed', h`${cur}<button class="primary" name="on" value="1">Open the answer button</button>`)}</div>` : ''}
${q.speed && !q.revealed ? h`<script>${new Safe(FIRST_JS)}</script>` : ''}</div>` : ''
  : (q.speed || feud || !q.revealed) && h`<div class="speed">${q.speed ? h`<p class="muted">Speed question</p><p id="first" class="${speedRound()?.id ? 'won' : ''}" aria-live="assertive">${speedText()}</p>
<div class="row">${post('/admin/live/speed', h`${cur}<button name="on" value="1">Clear and let everyone click again</button>`)}${post('/admin/live/speed', h`${cur}<button>Turn off speed</button>`)}</div>
<script>${new Safe(FIRST_JS)}</script>` : post('/admin/live/speed', h`${cur}<button name="on" value="1">Make this a speed question</button> <span class="muted">Players get a button. The first to click answers.</span>`)}</div>`}
<div class="row">${!feud && post('/admin/live/reveal', h`${cur}<button>${q.revealed ? 'Hide on TV' : game === 'Challenge' ? 'Show how to win on TV' : 'Show answer on TV'}</button>`)}
${remaining > 0 && post('/admin/live/skip', h`${cur}<button>Skip, ask later</button>`)}
${post('/admin/live/next', h`${cur}<button class="primary">${remaining ? 'Next question' : 'Finish this game'}</button>`)}</div>`
  : h`<h1>${game}</h1>${remaining ? h`<p class="muted">The TV is showing the name of the game. ${remaining} question${remaining === 1 ? '' : 's'} ready.</p>${post('/admin/live/next', h`<button class="big">${remaining === list.length ? 'Ask the first question' : 'Ask the next question'}</button>`)}`
    : list.length ? h`<p>That was the last question. Pick another game above.</p>` : h`<p>No questions here yet. Make some from <a href="/admin/players">Players</a> or <a href="/admin/survey">Survey</a>, or <a href="/admin/questions">write one</a>.</p>`}`}</section>
${list.length > 0 && h`<details class="card"><summary>All questions in ${game}</summary><table>${list.map(x => h`<tr class="${x.used ? 'used' : ''}"><td>${x.prompt}</td><td class="num">${x.points}</td><td class="end">${x.id === q?.id ? 'Now' : post(`/admin/questions/${x.id}/show`, h`<button class="link">${x.used ? 'Ask again' : 'Ask now'}</button>`)}</td></tr>`)}</table></details>`}
${ts.length > 0 && h`<details class="card"><summary>Teams and extra points</summary>${teamTools}</details>`}
${log.length > 0 && h`<details class="card"><summary>Points history</summary><table>${log.map(s => h`<tr><td><i class="dot" style="background:${s.color}"></i>${s.name}</td><td class="num">${s.points > 0 ? '+' : ''}${s.points}</td><td>${s.note}</td><td class="end">${undo(s)}</td></tr>`)}</table>
${post('/admin/scores/reset', confirmBtn('Reset all points', 'Set every team back to zero? This clears the points history.'))}</details>`}
<script>${new Safe(SOUND_JS + `document.querySelectorAll('[data-sound]').forEach(b=>b.onclick=async()=>{const name=b.dataset.sound;if(name==='music')setMusic(true);else if(name==='stop')setMusic(false);else playSound(name);await fetch('/admin/sound',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({name})})})`)}</script>`, 'game');
}

function playersPage() {
  const ps = all('SELECT * FROM players ORDER BY name COLLATE NOCASE'), ts = teams();
  return page('Players', h`<h1>Players <small>${ps.length}</small></h1>
<div class="row">${post('/admin/assign', h`<button>Assign players without a team</button>`)}
${post('/admin/assign', h`<input type="hidden" name="everyone" value="1">${confirmBtn('Reshuffle everyone', 'Put every player on a new random team?')}`)}
${post('/admin/players/questions', h`<button>Make Who is it questions from every answer</button>`)}</div>
<p class="muted">Who is it questions are made from the About you answers. Survey answers stay on the Survey page so you can edit them first.</p>
<p class="muted">Assigning keeps team sizes even, then splits households and mixes ages.</p>
${post('/admin/players', h`<input name="name" placeholder="Add someone by name" required maxlength="80" aria-label="Name"><button>Add player</button>`, 'card row')}
${ps.map(p => { const a = JSON.parse(p.answers), given = FIELDS.filter(f => a[f.key]);
  return h`<section class="card" id="p${p.id}"><div class="row spread"><div><h2>${p.name}</h2>${(p.household || p.age) && h`<span class="muted">${p.household}${p.household && p.age && ' · '}${p.age}</span>`}</div>
${post(`/admin/players/${p.id}/team`, h`<select name="team" aria-label="Team for ${p.name}" onchange="this.form.submit()">${options([['', 'No team'], ...ts.map(t => [t.id, t.name])], p.team_id)}</select><noscript><button>Save</button></noscript>`)}</div>
${p.off_limits && h`<p class="err"><b>Off limits:</b> ${p.off_limits}</p>`}
<details><summary>${given.length ? `${given.length} answers` : 'No answers'}</summary><dl>${given.map(f => h`<dt>${f.label}</dt><dd>${a[f.key]} ${f.quiz && post(`/admin/players/${p.id}/question`, h`<button name="field" value="${f.key}" class="link">Make a question</button>`)}</dd>`)}</dl>
${post(`/admin/players/${p.id}/delete`, confirmBtn('Delete player', `Delete ${p.name} and their answers?`))}</details></section>`; })}`, 'players');
}

const qForm = (action, q, label) => post(action, h`<label>Category<input name="category" required maxlength="60" value="${q.category}" list="cats"></label>
<label>Question<textarea name="prompt" required rows="3" maxlength="1500">${q.prompt}</textarea></label>
<label>Answer<small>For Family Feud, put each answer on its own line, like: Omar (9)</small><textarea name="answer" rows="2" maxlength="600">${q.answer}</textarea></label>
<label>Points<input type="number" name="points" required step="1" min="0" max="10000" value="${q.points ?? 10}"></label><button>${label}</button>`, 'stack');

function questionsPage() {
  const qs = all('SELECT * FROM questions ORDER BY used, category COLLATE NOCASE, id'), on = live();
  return page('Questions', h`<h1>Edit questions <small>${qs.filter(q => !q.used).length} left</small></h1>
<datalist id="cats">${[...new Set([...GAMES.slice(1), ...qs.map(q => q.category)])].map(c => h`<option value="${c}"></option>`)}</datalist>
<details class="card" ${!qs.length && new Safe('open')}><summary>Write a question</summary>${qForm('/admin/questions', {}, 'Add question')}</details>
<p class="muted">Prepare here, then run everything from <a href="/admin">Game</a>. The category decides the game: ${GAMES.slice(1).join(", ")}. Anything else goes in Trivia.</p>
${qs.map(q => h`<section class="card ${q.used ? 'used' : ''}" id="q${q.id}"><p class="muted">${q.category} · ${q.points} points${q.used ? ' · asked' : ''}${on?.id === q.id ? ' · on the TV now' : ''}</p><p class="prompt">${q.prompt}</p><p>Answer: <b class="pre">${q.answer || 'none written'}</b></p>
<div class="row">${post(`/admin/questions/${q.id}/used`, h`<button>${q.used ? 'Mark as not asked' : 'Mark as asked'}</button>`)}</div>
<details><summary>Edit</summary>${qForm(`/admin/questions/${q.id}/edit`, q, 'Save')}${post(`/admin/questions/${q.id}/delete`, confirmBtn('Delete question', 'Delete this question?'))}</details></section>`)}`, 'questions');
}

const surveyKey = v => v.toLowerCase().replace(/[.,!?"']/g, '').replace(/\s+/g, ' ').trim() || v;
const selfAnswer = v => /^(me|myself|i|moi|أنا|انا)$/i.test(v.trim());
const surveyText = (player, raw) => selfAnswer(raw) ? player.name : raw.trim();
function tally(key) {
  const m = new Map();
  for (const p of all('SELECT id, name, answers FROM players')) {
    const raw = (JSON.parse(p.answers)[key] || '').trim();
    if (!raw) continue;
    const text = surveyText(p, raw), k = surveyKey(text);
    const e = m.get(k) || { key: k, text, n: 0, who: [] };
    e.n++; e.who.push(selfAnswer(raw) ? `${p.name} (wrote ${raw})` : p.name); m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.n - a.n);
}
function rewriteSurvey(field, key, next) {
  if (!FIELDS.find(f => f.tally && f.key === field)) throw new Bad('That survey question is not on the form.');
  next = next.trim();
  if (!next) throw new Bad('Please write the answer to keep.');
  let n = 0;
  for (const p of all('SELECT id, name, answers FROM players')) {
    const a = JSON.parse(p.answers), raw = (a[field] || '').trim();
    if (!raw || surveyKey(surveyText(p, raw)) !== key) continue;
    a[field] = next; run('UPDATE players SET answers=? WHERE id=?', JSON.stringify(a), p.id); n++;
  }
  if (!n) throw new Bad('That answer is no longer on the survey.');
}
// A survey entry stays hidden while a Family Feud question made from it still exists. Older questions are matched by the survey label.
const surveyUsed = f => get(`SELECT id FROM questions WHERE survey_field=? OR (IFNULL(survey_field,'')='' AND category='Family Feud' AND prompt=?)`, f.key, f.label);
const surveyPage = () => {
  const open = FIELDS.filter(f => f.tally && !surveyUsed(f));
  return page('Survey', h`<h1>Survey</h1><p class="muted">Counted answers for Family Feud. Each row shows who said it. If someone wrote "me", it is counted as their own name. Edit a spelling, or merge two rows that are the same person. After you make a question, that survey entry stays hidden until the question is deleted.</p>
${!open.length && h`<p class="muted">Every survey entry is already a question. Delete the question to see the entry again.</p>`}
${open.map(f => { const r = tally(f.key); return h`<section class="card"><h2>${f.label}</h2>${r.length ? h`<table>${r.map(x => h`<tr><td>${x.text}<div class="muted">${x.who.join(', ')}</div>
${post('/admin/survey/edit', h`<input type="hidden" name="field" value="${f.key}"><input type="hidden" name="key" value="${x.key}"><input name="text" value="${x.text}" required maxlength="60" aria-label="Edit ${x.text}"><button>Save</button>`, 'row')}
${r.length > 1 && post('/admin/survey/merge', h`<input type="hidden" name="field" value="${f.key}"><input type="hidden" name="key" value="${x.key}"><select name="into" aria-label="Merge ${x.text} into">${r.filter(y => y.key !== x.key).map(y => h`<option value="${y.key}">${y.text}</option>`)}</select><button>Merge into</button>`, 'row')}</td><td class="num">${x.n}</td></tr>`)}</table>
${post('/admin/survey/question', h`<input type="hidden" name="field" value="${f.key}"><label class="pts">How many answers<input type="number" name="count" value="${Math.min(6, r.length)}" required min="1" max="${Math.min(10, r.length)}"></label><button>Make a question</button>`, 'row')}` : h`<p class="muted">No answers yet.</p>`}</section>`; })}`, 'survey');
};

const joinPage = (guest, err, name = guest?.name) => page('Join the game', h`<div class="hero"><h1>Join the game</h1><p>Enter your name to see the game. The host sees it when you are first to answer.</p></div>
<form method="post" action="/tv/name" class="card stack narrow">${err && h`<p class="err">${err}</p>`}<label>Your name<input name="name" value="${name}" required maxlength="30" autofocus autocomplete="name"></label><button class="big">${guest ? 'Save' : 'Join'}</button></form>`);

const boardPage = guest => new Safe(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Family Game Night</title><link rel="stylesheet" href="/style.css"></head>
<body class="board"><div id="scores"></div><div id="q"></div><div id="buzz" hidden><button id="btn" aria-live="assertive"></button></div><p id="me">You are ${esc(guest.name)} · <a href="/tv/name">Change name</a></p><script>
${SOUND_JS}
const el=(t,c,x)=>{const e=document.createElement(t);e.className=c;e.textContent=x??'';return e};let last='',version='',round=0,sent=0,qid=0;
const btn=document.getElementById('btn'),buzz=document.getElementById('buzz'),wait=()=>new Promise(r=>setTimeout(r,1000));
const feud=l=>{const b=el('div','bfeud');b.append(...l.map((a,i)=>{const r=el('div',a?'on':'');r.append(el('span','',(i+1)+'. '+(a?a.text:'')),el('b','',a&&a.count));return r}));return b};
const speed=s=>{buzz.hidden=!s;if(!s)return;round=s.round;btn.disabled=!!s.name||sent===round;btn.className=s.you?'you':'';btn.textContent=s.you?'You were first! Go ahead':s.name?s.name+' was first':'I want to answer'};
btn.onclick=async()=>{const mine=sent=round;btn.disabled=true;try{const r=await fetch('/tv/buzz',{method:'POST',body:new URLSearchParams({round:mine})});if(!r.ok)throw 0;const d=await r.json();if(!d.first)throw 0}catch{if(sent===mine)sent=0;last=''}};
async function tick(){for(;;){try{const r=await fetch('/tv.json?since='+version);if(r.status===401){location.reload();return}if(!r.ok)throw 0;const s=await r.text();version=r.headers.get('x-version');if(s!==last){const d=JSON.parse(s);last=s;if((d.q?.id||0)!==qid){sent=0;qid=d.q?.id||0}
scores.replaceChildren(...d.teams.map(t=>{const b=el('div','bteam');b.style.background=t.color;b.append(el('div','bname',t.name),el('div','bscore',t.score));return b}));
q.replaceChildren(...(d.q?[el('div','bcat',d.game+' · '+d.q.points+' points'+(d.leverage?' · '+d.leverage:'')),el('div','bprompt'+(d.q.prompt.length>160?' longq':''),d.q.prompt),...(d.q.feud?[feud(d.q.feud)]:[]),...(d.q.answer?[el('div','banswer',d.q.answer)]:[])]:[el('div','bprompt title',d.game||'Family Game Night')]));speed(d.speed);hearSound(d.sound,d.music)}}catch{await wait()}}}tick()</script></body></html>`);

const agentPage = () => page('Agent', h`<div class="row spread"><h1>Agent</h1>${post('/admin/agent/clear', confirmBtn('Clear chat', 'Clear this chat? The game data stays.'))}</div>
<p class="muted">Say what to add, change or delete. Try "Add Hadi, 18 to 35, from Omar's place, to Blue Team" or "Give Red Team 20 points".</p>
<div id="chat" aria-live="polite"></div>
<form id="ask" class="card row"><textarea id="text" rows="2" maxlength="4000" required placeholder="Type, or use the microphone on your keyboard" aria-label="Message"></textarea><button class="big" id="sendbtn">Send</button></form>
<script>${new Safe(AGENT_JS)}</script>`, 'agent');
const AGENT_JS = `
const $=id=>document.getElementById(id),el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const send=(u,o)=>fetch(u,{method:'POST',body:new URLSearchParams(o)});let last='',timer;
const LABEL={applied:'Done',waiting:'Waiting for your OK. Nothing has changed yet.',cancelled:'Cancelled. Nothing was changed.'};
async function load(){clearTimeout(timer);let wait=4000;try{const r=await fetch('/admin/agent.json');if(r.redirected){location.href='/login';return}const s=await r.text(),list=JSON.parse(s);
const working=list.some(m=>m.state==='working');$('sendbtn').disabled=working;if(working)wait=1000;
if(s!==last){last=s;$('chat').replaceChildren(...list.map(m=>{const b=el('div','msg '+m.role+' '+m.state);b.append(el('div','',m.state==='working'?'Grok is thinking…':m.text));
if(m.summary.length){const u=el('ul');u.append(...m.summary.map(x=>el('li','',x)));b.append(u)}if(LABEL[m.state])b.append(el('p','muted',LABEL[m.state]));
if(m.state==='waiting'){const d=el('div','row');for(const [t,v,c] of [['Yes, do it','1','primary'],['No, cancel','','']]){const k=el('button',c,t);k.onclick=async()=>{for(const x of d.children)x.disabled=true;await send('/admin/agent/decide',{id:m.id,yes:v});load()};d.append(k)}b.append(d)}return b}));
$('ask').scrollIntoView({block:'end'})}}catch{}timer=setTimeout(load,wait)}
$('ask').onsubmit=async e=>{e.preventDefault();const t=$('text').value.trim();if(!t||$('sendbtn').disabled)return;$('sendbtn').disabled=true;
try{const r=await send('/admin/agent',{text:t});if(r.ok)$('text').value='';else alert('That did not send. Please try again.')}catch{alert('No connection. Please try again.')}load()};
$('text').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('ask').requestSubmit()}};
load()`;

// ---------- http ----------
const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const send = (res, body, status = 200, type = 'text/html; charset=utf-8', extra = {}) => { res.writeHead(status, { ...HEADERS, 'Content-Type': type, ...extra }); res.end(body instanceof Safe ? body.s : body); };
const go = (res, to, extra = {}) => { res.writeHead(303, { ...HEADERS, Location: to, ...extra }); res.end(); };
class Bad extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

async function body(req) {
  const chunks = []; let n = 0;
  for await (const c of req) if ((n += c.length) <= 100_000) chunks.push(c);
  if (n > 100_000) throw new Bad('That was too long to send.', 413);
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}
const text = (f, k, max, need) => {
  const v = (f.get(k) || '').replace(/\r\n/g, '\n').trim().slice(0, max);
  if (need && !v) throw new Bad(`Please fill in: ${k}.`);
  return v;
};
const int = (f, k, min, max) => { const n = Number(f.get(k) || NaN); if (!Number.isInteger(n) || n < min || n > max) throw new Bad(`${k} must be a whole number from ${min} to ${max}.`); return n; };
const cleanName = (f, max = 80) => text(f, 'name', max, true).replace(/\s+/g, ' ');
const takenName = (name, exceptId = 0) => !!get('SELECT 1 FROM players WHERE name=? COLLATE NOCASE AND id<>?', name, exceptId);
const hash = s => crypto.createHash('sha256').update(s).digest();
const cookie = (req, name = 'sid') => new RegExp(`(?:^|;\\s*)${name}=([\\w-]+)`).exec(req.headers.cookie || '')?.[1];
const guestOf = req => { const c = cookie(req, 'guest'); return c && get('SELECT * FROM guests WHERE token=?', hash(c).toString('hex')); };
const signedIn = req => { const c = cookie(req); return !!c && !!get('SELECT 1 FROM sessions WHERE token=? AND expires>?', hash(c).toString('hex'), Date.now()); };
let fails = [];
const secure = req => req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';

// Screens ask for news and get an answer the moment something changes, or after a second. That way every phone shows
// the button at nearly the same time. (Plain requests, because quick cloudflared tunnels do not pass event streams.)
let version = Date.now();
const waiting = new Set();
const changed = () => { version++; for (const done of [...waiting]) done(); };
const news = since => since === String(version) && new Promise(resolve => {
  const done = () => { clearTimeout(timer); waiting.delete(done); resolve(); };
  const timer = setTimeout(done, 1000);
  waiting.add(done);
});
const sendNews = (res, data) => send(res, JSON.stringify(data), 200, 'application/json', { 'X-Version': String(version) });

const addQuestion = (c, p, a, pts = 10) => Number(run('INSERT INTO questions (category,prompt,answer,points) VALUES (?,?,?,?)', c, p, a, pts).lastInsertRowid);
const qFields = f => [text(f, 'category', 60, true), text(f, 'prompt', 1500, true), text(f, 'answer', 600), int(f, 'points', 0, 10000)];

// each returns the page to go back to
const ACTIONS = [
  ['agent', f => { if (!agent.send(text(f, 'text', 4000, true))) throw new Bad('The agent is still working on your last message.', 409); return '/admin/agent'; }],
  ['agent/decide', f => { agent.decide(int(f, 'id', 1, 1e9), !!f.get('yes')); return '/admin/agent'; }],
  ['agent/clear', () => { agent.clear(); return '/admin/agent'; }],
  ['teams', f => { run('INSERT INTO teams (name,color) VALUES (?,?)', text(f, 'name', 40, true), freeColor()); return '/admin'; }],
  ['teams/:id/points', (f, id) => { if (!get('SELECT 1 FROM teams WHERE id=?', id)) throw new Bad('That team no longer exists.', 404); run('INSERT INTO scores (team_id,points,note) VALUES (?,?,?)', id, int(f, 'points', -10000, 10000), text(f, 'note', 120)); return '/admin'; }],
  ['teams/:id/score', (f, id) => { if (!get('SELECT 1 FROM teams WHERE id=?', id)) throw new Bad('That team no longer exists.', 404);
    const next = int(f, 'score', -100000, 100000), now = get('SELECT COALESCE(SUM(points),0) s FROM scores WHERE team_id=?', id).s;
    if (next !== now) run('INSERT INTO scores (team_id,points,note) VALUES (?,?,?)', id, next - now, `Score set to ${next}`);
    return '/admin'; }],
  ['teams/:id/edit', (f, id) => { const c = f.get('color') || ''; if (!/^#[0-9a-f]{6}$/i.test(c)) throw new Bad('Please pick a color.'); run('UPDATE teams SET name=?, color=? WHERE id=?', text(f, 'name', 40, true), c, id); return '/admin'; }],
  ['teams/:id/delete', (f, id) => { run('DELETE FROM teams WHERE id=?', id); return '/admin'; }],
  ['scores/:id/delete', (f, id) => { run('DELETE FROM scores WHERE id=?', id); return '/admin'; }],
  ['scores/reset', () => { run('DELETE FROM scores'); return '/admin'; }],
  ['live/game', f => { const g = f.get('game'); if (!GAMES.includes(g)) throw new Bad('Please pick a game.'); setLive(g); return '/admin'; }],
  ['live/next', f => { const q = live(), game = currentGame(); if (!game || (q?.id ?? 0) !== Number(f.get('question') || 0)) return '/admin';
    const n = nextQuestion(game, q?.id); if (n) ask(n); else setLive(game); return '/admin'; }],
  ['live/skip', f => { const q = live(); if (!q || q.id !== Number(f.get('question'))) return '/admin';
    const n = nextQuestion(gameOf(q.category), q.id); if (n) { run('UPDATE questions SET used=0 WHERE id=?', q.id); ask(n); } return '/admin'; }],
  ['live/restart', f => { const g = f.get('game'); if (!GAMES.includes(g)) throw new Bad('Please pick a game.');
    for (const q of questionsIn(g)) run('UPDATE questions SET used=0 WHERE id=?', q.id);
    if (currentGame() === g) setLive(g); return '/admin'; }],
  ['live/reveal', f => { const q = live(); if (!q || q.id !== Number(f.get('question'))) return '/admin';
    const bit = feudAnswers(q) ? 1 << int(f, 'index', 0, 9) : 1; run('UPDATE live SET revealed=?', q.revealed ^ bit); return '/admin'; }],
  // Turning it on again while it is on starts a new round: the winner is cleared and the buttons work again.
  ['live/speed', f => { const q = live(); if (q && q.id === Number(f.get('question')))
    f.get('on') ? run('UPDATE live SET speed=1, first_guest=NULL, round=round+1') : run('UPDATE live SET speed=0, first_guest=NULL'); return '/admin'; }],
  ['live/leverage', f => { const q = live(), t = int(f, 'team', 1, 1e9);
    if (!q || q.id !== Number(f.get('question'))) throw new Bad('The question on the TV has changed. Go back and reload.', 409);
    if (!get('SELECT 1 FROM teams WHERE id=?', t)) throw new Bad('That team no longer exists.', 404);
    const map = levered();
    if (leverOf(t)) delete map[String(t)];
    else { const times = int(f, 'times', 1, 100); map[String(t)] = times; run('UPDATE live SET times=?', times); }
    run('UPDATE live SET leverage=?', JSON.stringify(map)); return '/admin'; }],
  ['live/award', f => { const q = live(), t = int(f, 'team', 1, 1e9); let pts = int(f, 'points', -10000, 10000);
    if (!q || q.id !== Number(f.get('question'))) throw new Bad('The question on the TV has changed. Go back and reload.', 409);
    if (!get('SELECT 1 FROM teams WHERE id=?', t)) throw new Bad('That team no longer exists.', 404);
    const times = leverOf(t); if (times) pts *= times;
    run('INSERT INTO scores (team_id,points,note) VALUES (?,?,?)', t, pts, `${times ? `${times}x · ` : ''}${q.category}: ${q.prompt.replace(/\s+/g, ' ').slice(0, 80)}`);
    if (!feudAnswers(q)) run('UPDATE live SET revealed=1'); return '/admin'; }],
  ['live/miss', f => { const q = live(), t = int(f, 'team', 1, 1e9);
    if (!q || q.id !== Number(f.get('question'))) throw new Bad('The question on the TV has changed. Go back and reload.', 409);
    if (!get('SELECT 1 FROM teams WHERE id=?', t)) throw new Bad('That team no longer exists.', 404);
    const times = leverOf(t); if (!times) throw new Bad('That team is not on leverage for this question.');
    run('INSERT INTO scores (team_id,points,note) VALUES (?,?,?)', t, -q.points * times, `Missed ${times}x · ${q.category}: ${q.prompt.replace(/\s+/g, ' ').slice(0, 80)}`);
    const map = levered(); delete map[String(t)];
    run('UPDATE live SET leverage=?', JSON.stringify(map)); return '/admin'; }],
  ['assign', f => { db.exec('BEGIN'); try { assign(!!f.get('everyone')); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } return '/admin/players'; }],
  ['players', f => { const name = cleanName(f); if (takenName(name)) throw new Bad('That name is already taken. Please change it.'); run('INSERT INTO players (name,household,age) VALUES (?,?,?)', name, '', ''); return '/admin/players'; }],
  ['players/:id/team', (f, id) => { const t = f.get('team') ? int(f, 'team', 1, 1e9) : null; if (t && !get('SELECT 1 FROM teams WHERE id=?', t)) throw new Bad('That team no longer exists.', 404); run('UPDATE players SET team_id=? WHERE id=?', t, id); return `/admin/players#p${id}`; }],
  ['players/:id/delete', (f, id) => { run('DELETE FROM players WHERE id=?', id); return '/admin/players'; }],
  ['players/questions', () => { let n = 0;
    for (const p of all('SELECT * FROM players ORDER BY id')) { const a = JSON.parse(p.answers);
      for (const d of FIELDS) { if (!d.quiz || !a[d.key]) continue;
        const prompt = `${d.quiz}\n“${a[d.key]}”`;
        if (get('SELECT 1 FROM questions WHERE prompt=? AND answer=?', prompt, p.name)) continue;
        addQuestion('Who is it?', prompt, p.name); n++; } }
    return '/admin/questions'; }],
  ['players/:id/question', (f, id) => { const p = get('SELECT * FROM players WHERE id=?', id), d = FIELDS.find(x => x.key === f.get('field')); if (!p || !d) throw new Bad('Not found.', 404);
    const a = JSON.parse(p.answers);
    if (!d.quiz || !a[d.key]) throw new Bad('There is no answer to use.');
    return `/admin/questions#q${addQuestion('Who is it?', `${d.quiz}\n“${a[d.key]}”`, p.name)}`; }],
  ['questions', f => `/admin/questions#q${addQuestion(...qFields(f))}`],
  ['questions/:id/edit', (f, id) => { run('UPDATE questions SET category=?,prompt=?,answer=?,points=? WHERE id=?', ...qFields(f), id); return `/admin/questions#q${id}`; }],
  ['questions/:id/used', (f, id) => { run('UPDATE questions SET used=1-used WHERE id=?', id); return '/admin/questions'; }],
  ['questions/:id/delete', (f, id) => { run('DELETE FROM questions WHERE id=?', id); return '/admin/questions'; }],
  ['questions/:id/show', (f, id) => { const q = get('SELECT * FROM questions WHERE id=?', id); if (!q) throw new Bad('Not found.', 404); ask(q); return '/admin'; }],
  ['survey/question', f => { const d = FIELDS.find(x => x.tally && x.key === f.get('field')), allAnswers = d && tally(d.key); if (!allAnswers?.length) throw new Bad('No answers yet.');
    if (surveyUsed(d)) throw new Bad('That survey entry is already a question. Delete the question to make it again.');
    const n = int(f, 'count', 1, Math.min(10, allAnswers.length)), r = allAnswers.slice(0, n);
    const id = addQuestion('Family Feud', d.label, r.map(x => `${x.text} (${x.n})`).join('\n'));
    run('UPDATE questions SET survey_field=? WHERE id=?', d.key, id);
    return `/admin/questions#q${id}`; }],
  ['survey/edit', f => { rewriteSurvey(text(f, 'field', 40, true), text(f, 'key', 80, true), text(f, 'text', 60, true)); return '/admin/survey'; }],
  ['survey/merge', f => { const field = text(f, 'field', 40, true), into = text(f, 'into', 80, true), target = tally(field).find(x => x.key === into);
    if (!target) throw new Bad('Pick the answer to merge into.');
    rewriteSurvey(field, text(f, 'key', 80, true), target.text); return '/admin/survey'; }],
].map(([p, fn]) => [new RegExp(`^/admin/${p.replace(':id', '(\\d{1,9})')}$`), fn]);
const PAGES = { '/admin': gamePage, '/admin/players': playersPage, '/admin/questions': questionsPage, '/admin/survey': surveyPage, '/admin/agent': agentPage };

async function handle(req, res) {
  const { pathname: url, searchParams } = new URL(req.url, 'http://x'), isPost = req.method === 'POST';
  if (!isPost && req.method !== 'GET' && req.method !== 'HEAD') throw new Bad('Not allowed.', 405);
  if (!isPost) {
    if (url === '/') return send(res, formPage());
    if (url === '/thanks') return send(res, notice('Thank you!', 'Your answers are in. See you at game night.'));
    // Anyone who gives a name can follow along: scores and what is on now. Hidden answers are never included.
    if (url === '/tv') { const guest = guestOf(req); return send(res, guest ? boardPage(guest) : joinPage()); }
    if (url === '/tv/name') return send(res, joinPage(guestOf(req)));
    if (url === '/admin/board') return go(res, '/tv');
    if (url === '/tv.json') { if (!guestOf(req)) throw new Bad('Please enter your name first.', 401);
      await news(searchParams.get('since'));
      const guest = guestOf(req), q = live(), feud = q && feudAnswers(q), s = buzzState();
      return sendNews(res, { speed: s && { round: s.round, name: s.name, you: !!s.id && s.id === guest?.id, open: s.open }, sound: { n: soundCue, name: soundName }, music: musicOn, leverage: leverLabel(), game: currentGame(), teams: teams().map(({ name, color, score }) => ({ name, color, score })), q: q && { id: q.id, points: q.points, prompt: q.prompt,
        answer: q.revealed && !feud ? q.answer : null, feud: feud && feud.map(a => a.shown ? { text: a.text, count: a.count } : null) } }); }
    if (url === '/style.css') return send(res, fs.readFileSync(path.join(ROOT, 'style.css')), 200, 'text/css; charset=utf-8');
    if (url === '/login') return signedIn(req) ? go(res, '/admin') : send(res, loginPage());
  }
  if (isPost && url === '/submit') {
    const f = await body(req);
    if (f.get('website')) return go(res, '/thanks');
    if (!f.get('ok')) return send(res, formPage('Please tick the box saying your answers can be read out.', f), 400);
    if (get('SELECT COUNT(*) n FROM players').n >= 500) throw new Bad('The form is full. Please tell the host.', 429);
    const name = cleanName(f);
    if (takenName(name)) return send(res, formPage('That name is already taken. Please change it and send your answers again.', f), 409);
    const a = {};
    for (const d of FIELDS) { const v = text(f, d.key, d.long ? 600 : d.tally ? 60 : 200); if (v) a[d.key] = v; }
    run('INSERT INTO players (name,household,age,answers,off_limits) VALUES (?,?,?,?,?)', name, text(f, 'household', 80, true), '', JSON.stringify(a), text(f, 'off_limits', 600));
    return go(res, '/thanks');
  }
  if (isPost && url === '/tv/name') {
    const f = await body(req), name = text(f, 'name', 30).replace(/\s+/g, ' '), guest = guestOf(req);
    if (!name) return send(res, joinPage(guest, 'Please enter your name.'), 400);
    run('DELETE FROM guests WHERE joined<?', Date.now() - 864e5);
    if (get('SELECT 1 FROM guests WHERE name=? COLLATE NOCASE AND id<>?', name, guest?.id ?? 0)) return send(res, joinPage(guest, `Someone already joined as ${name}. Add a last name or initial so the host can tell you apart.`, name), 409);
    if (guest && run('UPDATE guests SET name=? WHERE id=?', name, guest.id).changes) return go(res, '/tv');
    if (get('SELECT COUNT(*) n FROM guests').n >= 500) throw new Bad('The game is full. Please tell the host.', 429);
    const token = crypto.randomBytes(32).toString('base64url');
    run('INSERT INTO guests (token,name,joined) VALUES (?,?,?)', hash(token).toString('hex'), name, Date.now());
    // Lax, not Strict: people come back through a link in a chat and should still be known.
    return go(res, '/tv', { 'Set-Cookie': `guest=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secure(req)}` });
  }
  if (isPost && url === '/tv/buzz') {
    const f = await body(req), guest = guestOf(req);
    if (!guest) throw new Bad('Please enter your name first.', 401);
    if (!speedRound()) throw new Bad('The answer button is not open yet.', 409);
    return send(res, JSON.stringify({ first: claim(guest, Number(f.get('round'))) }), 200, 'application/json');
  }
  if (isPost && url === '/login') {
    const f = await body(req);
    fails = fails.filter(t => t > Date.now() - 60_000);
    if (fails.length >= 20) return send(res, loginPage('Too many tries. Wait a minute.'), 429);
    if (!crypto.timingSafeEqual(hash(f.get('password') || ''), hash(PASSWORD))) { fails.push(Date.now()); return send(res, loginPage('Wrong password.'), 401); }
    const token = crypto.randomBytes(32).toString('base64url');
    run('DELETE FROM sessions WHERE expires<?', Date.now());
    run('INSERT INTO sessions VALUES (?,?)', hash(token).toString('hex'), Date.now() + 30 * 864e5);
    return go(res, '/admin', { 'Set-Cookie': `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure(req)}` });
  }
  if (url.startsWith('/admin') || url === '/logout') {
    if (!signedIn(req)) return go(res, '/login');
    if (isPost && url === '/logout') { run('DELETE FROM sessions WHERE token=?', hash(cookie(req)).toString('hex')); return go(res, '/login', { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' }); }
    if (!isPost && url === '/admin/agent.json') return send(res, JSON.stringify(agent.messages()), 200, 'application/json');
    if (!isPost && url === '/admin/first.json') { await news(searchParams.get('since')); return sendNews(res, { text: speedText(), won: !!speedRound()?.id }); }
    if (isPost && url === '/admin/sound') { const name = (await body(req)).get('name');
      if (name === 'music') musicOn = true; else if (name === 'stop') musicOn = false;
      else if (SOUNDS.some(([id]) => id === name)) { soundCue++; soundName = name; }
      else throw new Bad('Unknown sound.');
      return send(res, JSON.stringify({ ok: true }), 200, 'application/json'); }
    if (!isPost && Object.hasOwn(PAGES, url)) return send(res, PAGES[url]());
    if (isPost) for (const [re, fn] of ACTIONS) { const m = re.exec(url); if (m) return go(res, fn(await body(req), m[1] && Number(m[1]))); }
  }
  throw new Bad('Page not found.', 404);
}

http.createServer((req, res) => handle(req, res).then(() => { if (req.method === 'POST') changed(); }).catch(e => {
  if (!e.status) console.error(e);
  if (!res.headersSent) send(res, page('Sorry', h`<div class="hero"><h1>Sorry</h1><p>${e.status ? e.message : 'Something went wrong.'}</p><p>Use your browser's back button to try again.</p></div>`), e.status || 500);
})).listen(PORT, HOST, () => console.log(`Form:  http://localhost:${PORT}/\nHost:  http://localhost:${PORT}/admin\nPassword is in ${process.env.ADMIN_PASSWORD ? 'ADMIN_PASSWORD' : PW_FILE}`));
