// logic.js — pure domain logic, no DOM access

const EXERCISES = {
  squat:    { name: 'Squat',          increment: 2.5, sets: 5, reps: 5 },
  bench:    { name: 'Bench Press',    increment: 2.5, sets: 5, reps: 5 },
  row:      { name: 'Barbell Row',    increment: 2.5, sets: 5, reps: 5 },
  ohp:      { name: 'Overhead Press', increment: 2.5, sets: 5, reps: 5 },
  deadlift: { name: 'Deadlift',       increment: 5.0, sets: 1, reps: 5 },
};

const WORKOUT_A = ['squat', 'bench', 'row'];
const WORKOUT_B = ['squat', 'ohp', 'deadlift'];

const BAR_KG    = 20;
const MIN_KG    = 20;
const PLATES    = [20, 15, 10, 5, 2.5, 1.25];

// ── helpers ─────────────────────────────────────────────────────────────────

function roundTo2p5(kg) {
  return Math.round(kg / 2.5) * 2.5;
}

function floorTo2p5(kg) {
  return Math.max(MIN_KG, Math.floor(kg / 2.5) * 2.5);
}

// ── plate calculator ─────────────────────────────────────────────────────────

function plateCalc(totalKg) {
  const perSide = (totalKg - BAR_KG) / 2;
  if (perSide <= 0) return [];
  let remaining = Math.round(perSide * 1000) / 1000;
  const result = [];
  for (const plate of PLATES) {
    while (remaining >= plate - 0.001) {
      result.push(plate);
      remaining = Math.round((remaining - plate) * 1000) / 1000;
    }
  }
  return result;
}

// ── warmup calculator ────────────────────────────────────────────────────────

function warmupSets(exercise, weightKg) {
  const isDLRow = exercise === 'deadlift' || exercise === 'row';
  const sets = [];

  if (!isDLRow && weightKg > BAR_KG) {
    sets.push({ weightKg: BAR_KG, reps: 5 });
    sets.push({ weightKg: BAR_KG, reps: 5 });
  }

  if (isDLRow) {
    // Start at min(60, 50% of W) but ≥ 40 kg; only ramp if startW < W
    const startW = Math.max(40, Math.min(60, roundTo2p5(weightKg * 0.5)));
    if (startW < weightKg) {
      sets.push({ weightKg: startW, reps: 5 });

      const w60 = roundTo2p5(weightKg * 0.6);
      if (w60 > startW && w60 < weightKg) sets.push({ weightKg: w60, reps: 3 });

      const lastW = sets[sets.length - 1].weightKg;
      const w80 = roundTo2p5(weightKg * 0.8);
      if (w80 > lastW && w80 < weightKg) sets.push({ weightKg: w80, reps: 2 });
    }
  } else {
    const w40 = roundTo2p5(weightKg * 0.4);
    if (w40 > BAR_KG && w40 < weightKg) sets.push({ weightKg: w40, reps: 5 });

    const w60 = roundTo2p5(weightKg * 0.6);
    if (w60 > BAR_KG && w60 < weightKg) sets.push({ weightKg: w60, reps: 3 });

    const w80 = roundTo2p5(weightKg * 0.8);
    if (w80 > BAR_KG && w80 < weightKg) sets.push({ weightKg: w80, reps: 2 });
  }

  return sets;
}

// ── session helpers ──────────────────────────────────────────────────────────

function getNextWorkoutType(sessions) {
  const closed = sessions.filter(s => s.closedAt != null);
  if (!closed.length) return 'A';
  return closed[closed.length - 1].type === 'A' ? 'B' : 'A';
}

function getOpenSession(sessions) {
  return sessions.find(s => s.closedAt == null) || null;
}

function createSession(id, type, startedAt) {
  return { id, startedAt, closedAt: null, type, sets: [], sleep: null };
}

// ── progression ──────────────────────────────────────────────────────────────

function applyProgression(liftState, session) {
  const exercises = session.type === 'A' ? WORKOUT_A : WORKOUT_B;
  const next = JSON.parse(JSON.stringify(liftState));

  for (const ex of exercises) {
    const meta = EXERCISES[ex];
    const workingSets = session.sets.filter(s => s.exercise === ex);

    if (!workingSets.length) continue;

    const allHit =
      workingSets.length === meta.sets &&
      workingSets.every(s => s.actualReps != null && s.actualReps >= s.targetReps);

    if (allHit) {
      next[ex].weightKg += meta.increment;
      next[ex].fails = 0;
    } else {
      next[ex].fails += 1;
      if (next[ex].fails >= 3) {
        next[ex].weightKg = floorTo2p5(next[ex].weightKg * 0.9);
        next[ex].fails = 0;
      }
    }
  }

  return next;
}

// ── initial state ────────────────────────────────────────────────────────────

function initLiftState() {
  const s = {};
  for (const key of Object.keys(EXERCISES)) {
    s[key] = { weightKg: BAR_KG, fails: 0 };
  }
  return s;
}

function createInitialState() {
  const token = generateToken();
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    settings: { syncToken: token, syncUrl: '/api/sync', withingsConnected: false },
    liftState: initLiftState(),
    sessions: [],
  };
}

function generateToken() {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const buf = new Uint8Array(16);
    crypto.getRandomValues(buf);
    return Array.from(buf).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  // Node fallback for tests
  return require('crypto').randomBytes(16).toString('hex');
}

// ── exports ──────────────────────────────────────────────────────────────────

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    EXERCISES, WORKOUT_A, WORKOUT_B, BAR_KG, MIN_KG, PLATES,
    roundTo2p5, floorTo2p5,
    plateCalc, warmupSets,
    getNextWorkoutType, getOpenSession, createSession,
    applyProgression, initLiftState, createInitialState, generateToken,
  };
}
