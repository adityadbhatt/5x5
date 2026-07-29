// app.js — UI logic, references logic.js globals

/* global EXERCISES, WORKOUT_A, WORKOUT_B, BAR_KG, plateCalc, warmupSets,
          getNextWorkoutType, getOpenSession, createSession, applyProgression,
          initLiftState, createInitialState, generateToken */

const STORAGE_KEY = 'fivex5.state';
const SYNC_INTERVAL_MS = 5 * 60 * 1000;
const APP_VERSION = '1.2.0';

// ── State ─────────────────────────────────────────────────────────────────────

let state = null;
let timerInterval = null;
let timerStart = null;
let syncStatus = { lastAt: null, error: null };

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      state = JSON.parse(raw);
      if (!state.settings.syncToken) state.settings.syncToken = generateToken();
    } else {
      state = createInitialState();
    }
  } catch {
    state = createInitialState();
  }
  saveState();
}

function saveState() {
  state.updatedAt = new Date().toISOString();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// ── Navigation ────────────────────────────────────────────────────────────────

let currentTab = 'today';

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.getElementById(`${tab}-screen`).classList.add('active');
  document.querySelector(`[data-tab="${tab}"]`).classList.add('active');
  renderTab(tab);
}

function renderTab(tab) {
  if (tab === 'today') renderToday();
  else if (tab === 'history') renderHistory();
  else if (tab === 'progress') renderProgress();
  else if (tab === 'settings') renderSettings();
}

// ── Today ─────────────────────────────────────────────────────────────────────

function renderToday() {
  const screen = document.getElementById('today-screen');
  const open = getOpenSession(state.sessions);
  const session = open || null;

  // Sleep header
  const sleepHeader = document.getElementById('sleep-header');
  const recentSleep = getRecentSleep();
  if (recentSleep) {
    sleepHeader.style.display = 'block';
    sleepHeader.innerHTML =
      `<span class="t-sm">Sleep ${recentSleep.score} · Deep ${recentSleep.deepSleepMin} min</span>`;
  } else {
    sleepHeader.style.display = 'none';
  }

  // Discard bar (only if open session with zero sets)
  const discardBar = document.getElementById('discard-bar');
  if (session && session.sets.length === 0) {
    discardBar.classList.add('visible');
  } else {
    discardBar.classList.remove('visible');
  }

  if (!session) {
    renderNoSession();
    return;
  }

  renderSessionUI(session);
}

function getRecentSleep() {
  const closed = state.sessions.filter(s => s.closedAt && s.sleep);
  if (!closed.length) return null;
  return closed[closed.length - 1].sleep;
}

function renderNoSession() {
  const workoutType = getNextWorkoutType(state.sessions);
  const exercises = workoutType === 'A' ? WORKOUT_A : WORKOUT_B;

  document.getElementById('workout-type-label').textContent = 'Next workout';
  document.getElementById('workout-type-value').textContent = `Workout ${workoutType}`;

  const container = document.getElementById('exercises-container');
  container.innerHTML = exercises.map(ex => renderExercisePreview(ex)).join('');

  document.getElementById('finish-btn').style.display = 'none';
  document.getElementById('start-btn').style.display = 'block';
}

function renderExercisePreview(ex) {
  const meta = EXERCISES[ex];
  const ls = state.liftState[ex];
  const plates = plateCalc(ls.weightKg);
  const plateStr = plates.length ? plates.join(' + ') + ' /side' : 'empty bar';
  return `
    <div class="exercise-card">
      <div class="exercise-header">
        <span class="exercise-name">${meta.name}</span>
        <span class="exercise-weight">${ls.weightKg} kg</span>
      </div>
      <div class="plate-info">${plateStr}</div>
      ${renderWarmupToggle(ex, ls.weightKg)}
    </div>`;
}

function renderSessionUI(session) {
  const exercises = session.type === 'A' ? WORKOUT_A : WORKOUT_B;

  document.getElementById('workout-type-label').textContent = 'Workout';
  document.getElementById('workout-type-value').textContent = `Workout ${session.type}`;

  const container = document.getElementById('exercises-container');
  container.innerHTML = exercises.map(ex => renderExerciseCard(ex, session)).join('');

  // Attach set button listeners
  container.querySelectorAll('.set-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const ex = btn.dataset.exercise;
      const setNo = parseInt(btn.dataset.setno, 10);
      handleSetTap(ex, setNo, session);
    });
  });

  // Warmup toggles
  container.querySelectorAll('.warmup-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      btn.classList.toggle('open');
      const table = btn.nextElementSibling;
      table.classList.toggle('open');
    });
  });

  document.getElementById('finish-btn').style.display = 'block';
  document.getElementById('start-btn').style.display = 'none';
}

function renderExerciseCard(ex, session) {
  const meta = EXERCISES[ex];
  const ls = state.liftState[ex];
  const plates = plateCalc(ls.weightKg);
  const plateStr = plates.length ? plates.join(' + ') + ' /side' : 'empty bar';

  const setsHtml = Array.from({ length: meta.sets }, (_, i) => {
    const setNo = i + 1;
    const logged = session.sets.find(s => s.exercise === ex && s.setNo === setNo);
    const repsVal = logged ? logged.actualReps : null;
    const isFailed = repsVal !== null && repsVal < meta.reps;
    const btnClass = ['set-btn',
      repsVal !== null ? 'logged' : '',
      isFailed ? 'failed' : '',
    ].filter(Boolean).join(' ');

    const repsDisplay = repsVal === null
      ? `<span class="set-reps dim">—</span>`
      : `<span class="set-reps">${repsVal}</span>`;

    return `<button class="${btnClass}" data-exercise="${ex}" data-setno="${setNo}">
      <span class="set-no">S${setNo}</span>
      ${repsDisplay}
    </button>`;
  }).join('');

  return `
    <div class="exercise-card">
      <div class="exercise-header">
        <span class="exercise-name">${meta.name}</span>
        <span class="exercise-weight">${ls.weightKg} kg</span>
      </div>
      <div class="plate-info">${plateStr}</div>
      ${renderWarmupToggle(ex, ls.weightKg)}
      <div class="sets-row">${setsHtml}</div>
    </div>`;
}

function renderWarmupToggle(ex, weightKg) {
  const sets = warmupSets(ex, weightKg);
  if (!sets.length) return '';
  const rows = sets.map(s => {
    const pStr = plateCalc(s.weightKg).join('+') || '—';
    return `<tr><td>${s.weightKg} kg × ${s.reps}</td><td>${pStr}</td></tr>`;
  }).join('');
  return `
    <button class="warmup-toggle">
      <span class="arrow">▶</span> Warmup
    </button>
    <table class="warmup-table"><tbody>${rows}</tbody></table>`;
}

function handleSetTap(ex, setNo, session) {
  const meta = EXERCISES[ex];
  const target = meta.reps;
  const idx = session.sets.findIndex(s => s.exercise === ex && s.setNo === setNo);

  if (idx === -1) {
    // First tap → log target reps
    session.sets.push({
      exercise: ex,
      setNo,
      targetReps: target,
      actualReps: target,
      weightKg: state.liftState[ex].weightKg,
    });
  } else {
    const current = session.sets[idx].actualReps;
    if (current === 0) {
      // Clear
      session.sets.splice(idx, 1);
    } else {
      session.sets[idx].actualReps = current - 1;
    }
  }

  saveState();
  startRestTimer();
  renderExerciseSets(ex, session);
}

function renderExerciseSets(ex, session) {
  // Re-render only the sets row for this exercise to avoid losing warmup state
  const meta = EXERCISES[ex];
  document.querySelectorAll(`.set-btn[data-exercise="${ex}"]`).forEach(btn => {
    const setNo = parseInt(btn.dataset.setno, 10);
    const logged = session.sets.find(s => s.exercise === ex && s.setNo === setNo);
    const repsVal = logged ? logged.actualReps : null;
    const isFailed = repsVal !== null && repsVal < meta.reps;

    btn.className = ['set-btn',
      repsVal !== null ? 'logged' : '',
      isFailed ? 'failed' : '',
    ].filter(Boolean).join(' ');

    const repsSpan = btn.querySelector('.set-reps') || (() => {
      const el = document.createElement('span');
      el.className = 'set-reps';
      btn.appendChild(el);
      return el;
    })();

    if (repsVal === null) {
      repsSpan.className = 'set-reps dim';
      repsSpan.textContent = '—';
    } else {
      repsSpan.className = 'set-reps';
      repsSpan.textContent = repsVal;
    }
  });
}

function startSession() {
  const type = getNextWorkoutType(state.sessions);
  const id = Date.now().toString(36);
  const session = createSession(id, type, new Date().toISOString());
  state.sessions.push(session);
  saveState();
  renderToday();
}

function discardOpenSession() {
  const idx = state.sessions.findIndex(s => !s.closedAt);
  if (idx !== -1) state.sessions.splice(idx, 1);
  saveState();
  renderToday();
}

function finishSession() {
  const session = getOpenSession(state.sessions);
  if (!session) return;

  // Close
  session.closedAt = new Date().toISOString();
  state.liftState = applyProgression(state.liftState, session);
  saveState();

  // Fire-and-forget Withings sleep fetch
  fetchSleepForSession(session).catch(() => {});

  // Sync
  attemptSync();

  stopTimer();
  renderToday();
  renderTab('today');
}

// ── Rest Timer ────────────────────────────────────────────────────────────────

function startRestTimer() {
  timerStart = Date.now();
  const el = document.getElementById('rest-timer');
  el.classList.add('visible');
  clearInterval(timerInterval);
  timerInterval = setInterval(tickTimer, 500);
  tickTimer();
}

function tickTimer() {
  const elapsed = Math.floor((Date.now() - timerStart) / 1000);
  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  document.getElementById('timer-display').textContent =
    `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const markers = [90, 180, 300];
  document.querySelectorAll('.timer-marker').forEach((m, i) => {
    m.classList.toggle('passed', elapsed >= markers[i]);
  });
}

function stopTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
  document.getElementById('rest-timer').classList.remove('visible');
}

// ── History ───────────────────────────────────────────────────────────────────

function renderHistory() {
  const screen = document.getElementById('history-screen');
  const closed = state.sessions.filter(s => s.closedAt).slice().reverse();

  if (!closed.length) {
    screen.innerHTML = `<h1 class="screen-title">History</h1>
      <p class="t-sm">No completed workouts yet.</p>`;
    return;
  }

  const html = closed.map(session => {
    const date = new Date(session.closedAt);
    const dateStr = date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    const exercises = session.type === 'A' ? WORKOUT_A : WORKOUT_B;
    const totalSets = session.sets.length;
    const hitSets = session.sets.filter(s => s.actualReps >= s.targetReps).length;

    const sleepLine = session.sleep
      ? `<div class="history-session-sleep">Sleep ${session.sleep.score} · Deep ${session.sleep.deepSleepMin}m</div>`
      : '';

    const exGroups = exercises.map(ex => {
      const sets = session.sets.filter(s => s.exercise === ex);
      if (!sets.length) return '';
      const rows = sets.map(s => {
        const failed = s.actualReps < s.targetReps;
        return `<div class="history-set-row ${failed ? 'failed' : ''}">
          <span>Set ${s.setNo} — ${s.weightKg} kg</span>
          <span>${s.actualReps}/${s.targetReps} ${failed ? '<span class="history-set-fail-mark">✗</span>' : ''}</span>
        </div>`;
      }).join('');
      return `<div class="history-ex-group">
        <div class="history-ex-name">${EXERCISES[ex].name}</div>
        ${rows}
      </div>`;
    }).join('');

    return `<div class="history-session">
      <div class="history-session-header" onclick="toggleHistory(this)">
        <div class="history-session-meta">
          <span class="history-session-type">Workout ${session.type}</span>
          <span class="history-session-date">${dateStr}</span>
        </div>
        <div>
          <div class="history-session-summary">${hitSets}/${totalSets} sets</div>
          ${sleepLine}
        </div>
      </div>
      <div class="history-body">${exGroups}</div>
    </div>`;
  }).join('');

  screen.innerHTML = `<h1 class="screen-title">History</h1>${html}`;
}

function toggleHistory(header) {
  const body = header.nextElementSibling;
  body.classList.toggle('open');
}

// ── Progress charts ───────────────────────────────────────────────────────────

function renderProgress() {
  const screen = document.getElementById('progress-screen');
  const closed = state.sessions.filter(s => s.closedAt);

  if (closed.length < 2) {
    screen.innerHTML = `<h1 class="screen-title">Progress</h1>
      <p class="t-sm">Complete at least 2 workouts to see progress charts.</p>`;
    return;
  }

  const charts = Object.keys(EXERCISES).map(ex => {
    const points = closed
      .filter(s => s.sets.some(set => set.exercise === ex))
      .map(s => {
        const sets = s.sets.filter(set => set.exercise === ex);
        const hit = sets.every(set => set.actualReps >= set.targetReps);
        const w = sets[0]?.weightKg ?? 0;
        const deloaded = !hit && s.sets.filter(set => set.exercise === ex).length > 0;
        return { date: s.closedAt, weightKg: w, success: hit, deloaded };
      });

    if (!points.length) return '';
    return `<div class="chart-container">
      <div class="chart-title">${EXERCISES[ex].name}</div>
      ${renderLineSVG(points)}
    </div>`;
  }).join('');

  // Sleep vs performance chart
  const sleepData = closed.filter(s => s.sleep && s.sets.length).map(s => {
    const squatSets = s.sets.filter(set => set.exercise === 'squat');
    const hit = squatSets.every(set => set.actualReps >= set.targetReps);
    return { date: s.closedAt, score: s.sleep.score, success: hit };
  });

  const sleepChart = sleepData.length >= 2
    ? `<div class="chart-container">
        <div class="chart-title">Squat success vs sleep score</div>
        ${renderSleepSVG(sleepData)}
      </div>`
    : '';

  screen.innerHTML = `<h1 class="screen-title">Progress</h1>${charts}${sleepChart}`;
}

function renderLineSVG(points) {
  const W = 340, H = 120, PL = 4, PR = 4, PT = 8, PB = 20;
  const n = points.length;
  if (n < 2) {
    const p = points[0];
    return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}">
      <circle cx="${W/2}" cy="${H/2}" r="3" fill="rgba(255,255,255,0.6)"/>
    </svg>`;
  }

  const weights = points.map(p => p.weightKg);
  const minW = Math.min(...weights);
  const maxW = Math.max(...weights);
  const range = maxW - minW || 10;

  const xOf = i => PL + (i / (n - 1)) * (W - PL - PR);
  const yOf = w => PT + (1 - (w - minW) / range) * (H - PT - PB);

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.weightKg).toFixed(1)}`).join(' ');

  const dots = points.map((p, i) => {
    const cx = xOf(i).toFixed(1);
    const cy = yOf(p.weightKg).toFixed(1);
    const color = p.success ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.35)';
    const r = p.deloaded ? 4 : 3;
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`;
  }).join('');

  // Y-axis labels
  const yLabels = [minW, maxW].map(w =>
    `<text x="0" y="${yOf(w).toFixed(1)}" font-size="9" fill="rgba(255,255,255,0.25)" dominant-baseline="middle">${w}</text>`
  ).join('');

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    <path d="${line}" stroke="rgba(255,255,255,0.25)" stroke-width="1.5" fill="none"/>
    ${dots}
    ${yLabels}
  </svg>`;
}

function renderSleepSVG(data) {
  const W = 340, H = 100, PL = 4, PR = 4, PT = 8, PB = 20;
  const n = data.length;
  if (n < 2) return '';

  const scores = data.map(d => d.score);
  const minS = Math.min(...scores);
  const maxS = Math.max(...scores);
  const range = maxS - minS || 10;

  const xOf = i => PL + (i / (n - 1)) * (W - PL - PR);
  const yOf = s => PT + (1 - (s - minS) / range) * (H - PT - PB);

  const dots = data.map((d, i) => {
    const cx = xOf(i).toFixed(1);
    const cy = yOf(d.score).toFixed(1);
    const fill = d.success ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.25)';
    return `<circle cx="${cx}" cy="${cy}" r="4" fill="${fill}"/>`;
  }).join('');

  const line = data.map((d, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(d.score).toFixed(1)}`).join(' ');

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    <path d="${line}" stroke="rgba(255,255,255,0.15)" stroke-width="1" fill="none"/>
    ${dots}
    <text x="0" y="12" font-size="9" fill="rgba(255,255,255,0.3)">● success  ○ fail</text>
  </svg>`;
}

// ── Settings ──────────────────────────────────────────────────────────────────

function renderSettings() {
  const screen = document.getElementById('settings-screen');
  const s = state.settings;

  const liftRows = Object.keys(EXERCISES).map(ex => {
    const ls = state.liftState[ex];
    return `<div class="settings-row-inline">
      <span class="settings-row-label">${EXERCISES[ex].name}</span>
      <div style="display:flex;gap:8px;align-items:center">
        <input class="settings-input settings-input-sm" type="number" step="2.5" min="20"
          id="w-${ex}" value="${ls.weightKg}" onchange="updateWeight('${ex}', this.value)">
        <span class="t-sm" style="width:40px">fails:
          <input class="settings-input" type="number" min="0" max="2" style="width:36px;padding:4px 6px;font-size:12px"
            id="f-${ex}" value="${ls.fails}" onchange="updateFails('${ex}', this.value)">
        </span>
      </div>
    </div>`;
  }).join('');

  const withingsStatus = s.withingsConnected
    ? `<span class="settings-status">Connected</span>`
    : `<span class="settings-status">Not connected</span>`;

  screen.innerHTML = `
    <h1 class="screen-title">Settings</h1>

    <div class="settings-section">
      <div class="settings-section-title">Working weights & fails</div>
      ${liftRows}
    </div>

    <div class="settings-section">
      <div class="settings-section-title">Cloud sync</div>
      <div class="settings-row">
        <span class="settings-row-label">Sync token</span>
        <div class="token-display">${s.syncToken}</div>
      </div>
      <div class="settings-row">
        <span class="settings-row-label">Last sync</span>
        <span class="settings-status" id="sync-status-text">${syncStatus.lastAt
          ? 'Synced ' + new Date(syncStatus.lastAt).toLocaleTimeString()
          : (syncStatus.error ? 'Error: ' + syncStatus.error : 'Never')}</span>
        <button class="settings-btn" onclick="manualSync()">Sync now</button>
      </div>
    </div>

    <div class="settings-section">
      <div class="settings-section-title">Withings</div>
      <div class="settings-row-inline">
        ${withingsStatus}
        ${s.withingsConnected
          ? `<button class="settings-btn" onclick="disconnectWithings()">Disconnect</button>`
          : `<button class="settings-btn" onclick="connectWithings()">Connect Withings</button>`}
      </div>
    </div>

    <div class="settings-section">
      <div class="settings-section-title">Data</div>
      <button class="settings-btn full" onclick="exportData()">Export JSON</button>
      <button class="settings-btn full" onclick="importData()">Import JSON</button>
      <button class="settings-btn full" onclick="importCSV()">Import StrongLifts CSV</button>
    </div>

    <div class="settings-section">
      <div class="settings-row-inline">
        <span class="t-sm" style="opacity:.4">v${APP_VERSION}</span>
        <button class="settings-btn" onclick="window.location.reload()">Reload app</button>
      </div>
    </div>`;
}

function updateWeight(ex, val) {
  const kg = parseFloat(val);
  if (!isNaN(kg) && kg >= 20) {
    state.liftState[ex].weightKg = Math.round(kg / 2.5) * 2.5;
    saveState();
  }
}

function updateFails(ex, val) {
  const f = parseInt(val, 10);
  if (!isNaN(f) && f >= 0 && f <= 2) {
    state.liftState[ex].fails = f;
    saveState();
  }
}

function importCSV() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.csv,text/csv';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.onchange = e => {
    document.body.removeChild(input);
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = evt => {
      try {
        const { sessions, lastWeights } = parseStrongLiftsCSV(evt.target.result);
        if (!sessions.length) { alert('No recognised sessions found in CSV.'); return; }
        showModal(
          `Import ${sessions.length} sessions?`,
          `This will replace all current data with your StrongLifts history. Working weights will be set to your last recorded weights.`,
          () => {
            const newState = createInitialState();
            newState.settings = { ...state.settings }; // keep token + sync url
            newState.sessions = sessions;
            // Set liftState to last recorded weights, fails=0
            for (const [ex, kg] of Object.entries(lastWeights)) {
              if (newState.liftState[ex]) newState.liftState[ex].weightKg = kg;
            }
            state = newState;
            saveState();
            renderSettings();
            switchTab('today');
          }
        );
      } catch (err) {
        alert('Could not parse CSV: ' + err.message);
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

function parseStrongLiftsCSV(csvText) {
  const EXERCISE_MAP = {
    'Squat': 'squat',
    'Bench Press': 'bench',
    'Barbell Row': 'row',
    'Overhead Press': 'ohp',
    'Deadlift': 'deadlift',
  };

  const text = csvText.replace(/^﻿/, ''); // strip UTF-8 BOM if present
  const lines = text.trim().split(/\r\n|\r|\n/);
  if (lines.length < 2) throw new Error('File is empty');

  // Columns (0-indexed):
  // 0=Date, 1=WorkoutNo, 2=WorkoutName, 5=Exercise
  // 14=StartTime, 15=EndTime, 16=Notes
  // 17=Set1Reps, 18=Set1LBS(kg), 19=Set2Reps, 20=Set2LBS ... 25=Set5Reps, 26=Set5LBS
  // Weights are in kg despite the "LBS" header (user was in metric mode)

  const workoutMap = new Map();

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols.length < 18) continue;

    const rawDate    = cols[0].trim();
    const workoutNum = cols[1].trim();
    const workoutName = cols[2].trim();
    const exercise   = cols[5].trim();
    const startTime  = cols[14].trim();
    const endTime    = cols[15].trim();

    if (!rawDate || !workoutNum) continue;
    const exKey = EXERCISE_MAP[exercise];
    if (!exKey) continue;

    const date = rawDate.replace(/\//g, '-');
    const key  = `${date}|${workoutNum}`;

    if (!workoutMap.has(key)) {
      const type = workoutName.includes('A') ? 'A' : 'B';
      const pad  = t => t.length === 4 ? '0' + t : t; // "9:00" → "09:00"
      workoutMap.set(key, {
        id: `sl-${date}-${workoutNum}`,
        startedAt: `${date}T${startTime ? pad(startTime) : '00:00'}:00.000Z`,
        closedAt:  `${date}T${endTime   ? pad(endTime)   : '01:00'}:00.000Z`,
        type,
        sets: [],
        sleep: null,
      });
    }

    const session = workoutMap.get(key);

    for (let setNo = 1; setNo <= 5; setNo++) {
      const repsIdx = 15 + setNo * 2; // 17,19,21,23,25
      const wgtIdx  = 16 + setNo * 2; // 18,20,22,24,26
      if (wgtIdx >= cols.length) break;

      const wgtStr  = cols[wgtIdx]?.trim();
      const repsStr = cols[repsIdx]?.trim();
      if (!wgtStr) break;

      const weightKg  = parseFloat(wgtStr);
      if (isNaN(weightKg) || weightKg <= 0) break;
      const actualReps = repsStr ? parseInt(repsStr, 10) : 0;

      session.sets.push({
        exercise: exKey,
        setNo,
        targetReps: 5,
        actualReps: isNaN(actualReps) ? 0 : actualReps,
        weightKg,
      });

      if (exKey === 'deadlift') break; // 1×5 only
    }
  }

  const sessions = Array.from(workoutMap.values())
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  // Last recorded weight per exercise (to seed liftState)
  const lastWeights = {};
  for (const s of sessions) {
    for (const set of s.sets) {
      lastWeights[set.exercise] = set.weightKg;
    }
  }

  return { sessions, lastWeights };
}

function manualSync() {
  attemptSync(true);
}

function connectWithings() {
  window.location.href = `/api/withings/login?token=${state.settings.syncToken}`;
}

function disconnectWithings() {
  showModal('Disconnect Withings?', 'This will remove your Withings connection. Sleep data in existing sessions is kept.', () => {
    state.settings.withingsConnected = false;
    saveState();
    fetch(`/api/withings/disconnect?token=${state.settings.syncToken}`, { method: 'POST' }).catch(() => {});
    renderSettings();
  });
}

function exportData() {
  const json = JSON.stringify(state, null, 2);
  // iOS PWA doesn't support a.download — fall back to Web Share API or textarea
  if (navigator.share) {
    navigator.share({ title: 'fivex5 export', text: json }).catch(() => {});
    return;
  }
  try {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fivex5-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch {
    // Last resort: show JSON in a modal so user can copy
    const ta = document.createElement('textarea');
    ta.value = json;
    ta.style.cssText = 'width:100%;height:200px;background:#111;color:#fff;border:1px solid #333;padding:8px;font-size:11px';
    document.getElementById('modal-title').textContent = 'Copy your data';
    document.getElementById('modal-body').innerHTML = '';
    document.getElementById('modal-body').appendChild(ta);
    document.getElementById('modal-overlay').classList.add('visible');
    ta.select();
  }
}

function importData() {
  // Open file picker directly — must be synchronous with user gesture on iOS
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.onchange = e => {
    document.body.removeChild(input);
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = evt => {
      try {
        const imported = JSON.parse(evt.target.result);
        if (!imported.version || !imported.liftState || !imported.sessions) {
          alert('Invalid export file.');
          return;
        }
        showModal('Replace all data?', `Import ${imported.sessions.length} sessions from "${file.name}"? This cannot be undone.`, () => {
          state = imported;
          saveState();
          renderSettings();
          renderTab('today');
        });
      } catch {
        alert('Could not parse JSON file.');
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

// ── Sync ──────────────────────────────────────────────────────────────────────

async function attemptSync(manual = false) {
  const token = state.settings.syncToken;
  if (!token || token.length < 16) return;
  if (!navigator.onLine && !manual) return;

  try {
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, state }),
    });
    if (!res.ok) throw new Error(res.status);
    syncStatus = { lastAt: new Date().toISOString(), error: null };
    if (currentTab === 'settings') {
      document.getElementById('sync-status-text').textContent =
        'Synced ' + new Date(syncStatus.lastAt).toLocaleTimeString();
    }
  } catch (err) {
    syncStatus.error = String(err.message || err);
  }
}

// ── Withings ──────────────────────────────────────────────────────────────────

async function fetchSleepForSession(session) {
  if (!state.settings.withingsConnected) return;
  const token = state.settings.syncToken;
  // Use the date of session close (prior night = day before)
  const closeDate = new Date(session.closedAt);
  closeDate.setDate(closeDate.getDate() - 1);
  const dateStr = closeDate.toISOString().slice(0, 10);

  try {
    const res = await fetch(`/api/withings/sleep?token=${encodeURIComponent(token)}&date=${dateStr}`);
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    session.sleep = data;
    saveState();
  } catch {
    session.sleep = null;
    saveState();
  }
}

async function backfillSleep() {
  if (!state.settings.withingsConnected || !navigator.onLine) return;
  const token = state.settings.syncToken;
  const recent = state.sessions
    .filter(s => s.closedAt && s.sleep == null)
    .slice(-14);

  for (const session of recent) {
    try {
      const closeDate = new Date(session.closedAt);
      closeDate.setDate(closeDate.getDate() - 1);
      const dateStr = closeDate.toISOString().slice(0, 10);
      const res = await fetch(`/api/withings/sleep?token=${encodeURIComponent(token)}&date=${dateStr}`);
      if (!res.ok) continue;
      session.sleep = await res.json();
    } catch {
      // leave null
    }
  }
  saveState();
}

// ── Modal ─────────────────────────────────────────────────────────────────────

let modalCallback = null;

function showModal(title, body, onConfirm) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').textContent = body;
  document.getElementById('modal-overlay').classList.add('visible');
  modalCallback = onConfirm;
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('visible');
  modalCallback = null;
}

function confirmModal() {
  const cb = modalCallback;
  closeModal();
  if (cb) cb();
}

// ── Init ──────────────────────────────────────────────────────────────────────

function init() {
  loadState();

  // Tab bar
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Start button
  document.getElementById('start-btn').addEventListener('click', startSession);

  // Finish button
  document.getElementById('finish-btn').addEventListener('click', () => {
    const session = getOpenSession(state.sessions);
    if (!session) return;
    const total = Object.keys(EXERCISES).reduce((acc, ex) => {
      const exSessions = session.type === 'A' ? WORKOUT_A : WORKOUT_B;
      return acc + (exSessions.includes(ex) ? EXERCISES[ex].sets : 0);
    }, 0);
    const logged = session.sets.length;
    if (logged < total) {
      showModal(
        'Finish workout?',
        `${total - logged} sets not yet logged. Finish anyway?`,
        finishSession
      );
    } else {
      finishSession();
    }
  });

  // Discard bar
  document.getElementById('discard-btn').addEventListener('click', () => {
    showModal('Discard workout?', 'This empty session will be removed.', discardOpenSession);
  });

  // Timer close
  document.getElementById('timer-close').addEventListener('click', stopTimer);

  // Modal buttons
  document.getElementById('modal-cancel').addEventListener('click', closeModal);
  document.getElementById('modal-confirm').addEventListener('click', confirmModal);

  // Withings connected flag from URL param (after OAuth redirect)
  if (location.search.includes('withings=connected')) {
    state.settings.withingsConnected = true;
    saveState();
    history.replaceState(null, '', location.pathname);
  }

  // Initial render
  switchTab('today');

  // Background tasks
  attemptSync();
  backfillSleep();

  // Periodic sync
  setInterval(attemptSync, SYNC_INTERVAL_MS);
}

document.addEventListener('DOMContentLoaded', init);
