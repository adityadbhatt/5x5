// tests/logic.test.js — run with: node tests/logic.test.js

const assert = require('assert');
const {
  EXERCISES, WORKOUT_A, WORKOUT_B, BAR_KG,
  plateCalc, warmupSets,
  getNextWorkoutType, createSession,
  applyProgression, initLiftState, createInitialState,
  floorTo2p5, roundTo2p5,
} = require('../logic.js');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (e) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${e.message}`);
    failed++;
  }
}

function eq(a, b) {
  const as = JSON.stringify(a);
  const bs = JSON.stringify(b);
  assert.strictEqual(as, bs, `Expected ${bs} but got ${as}`);
}

console.log('\n5×5 Logic Tests\n');

// ── 1. A→B→A alternation ────────────────────────────────────────────────────
test('1. A→B→A alternation', () => {
  const sessions = [];
  eq(getNextWorkoutType(sessions), 'A');

  const s1 = createSession('1', 'A', new Date().toISOString());
  s1.closedAt = new Date().toISOString();
  sessions.push(s1);
  eq(getNextWorkoutType(sessions), 'B');

  const s2 = createSession('2', 'B', new Date().toISOString());
  s2.closedAt = new Date().toISOString();
  sessions.push(s2);
  eq(getNextWorkoutType(sessions), 'A');

  const s3 = createSession('3', 'A', new Date().toISOString());
  s3.closedAt = new Date().toISOString();
  sessions.push(s3);
  eq(getNextWorkoutType(sessions), 'B');
});

// ── 2. Success: squat +2.5, deadlift +5 ─────────────────────────────────────
test('2. Success: squat +2.5 kg, deadlift +5 kg', () => {
  const liftState = initLiftState();
  liftState.squat.weightKg = 100;
  liftState.ohp.weightKg = 60;
  liftState.deadlift.weightKg = 140;

  // Workout B success: squat, ohp, deadlift all hit
  const session = createSession('s1', 'B', new Date().toISOString());
  session.closedAt = new Date().toISOString();
  for (let i = 1; i <= 5; i++) {
    session.sets.push({ exercise: 'squat', setNo: i, targetReps: 5, actualReps: 5, weightKg: 100 });
    session.sets.push({ exercise: 'ohp',   setNo: i, targetReps: 5, actualReps: 5, weightKg: 60 });
  }
  session.sets.push({ exercise: 'deadlift', setNo: 1, targetReps: 5, actualReps: 5, weightKg: 140 });

  const next = applyProgression(liftState, session);
  eq(next.squat.weightKg, 102.5);
  eq(next.squat.fails, 0);
  eq(next.deadlift.weightKg, 145);
  eq(next.deadlift.fails, 0);
});

// ── 3. One short set → unchanged, fails=1 ───────────────────────────────────
test('3. One short set → weight unchanged, fails=1', () => {
  const liftState = initLiftState();
  liftState.squat.weightKg = 100;
  liftState.bench.weightKg = 80;
  liftState.row.weightKg = 70;

  const session = createSession('s2', 'A', new Date().toISOString());
  session.closedAt = new Date().toISOString();
  // squat: 4 sets hit, 1 short
  for (let i = 1; i <= 4; i++)
    session.sets.push({ exercise: 'squat', setNo: i, targetReps: 5, actualReps: 5, weightKg: 100 });
  session.sets.push({ exercise: 'squat', setNo: 5, targetReps: 5, actualReps: 3, weightKg: 100 });
  // bench: all hit
  for (let i = 1; i <= 5; i++)
    session.sets.push({ exercise: 'bench', setNo: i, targetReps: 5, actualReps: 5, weightKg: 80 });
  // row: all hit
  for (let i = 1; i <= 5; i++)
    session.sets.push({ exercise: 'row', setNo: i, targetReps: 5, actualReps: 5, weightKg: 70 });

  const next = applyProgression(liftState, session);
  eq(next.squat.weightKg, 100);
  eq(next.squat.fails, 1);
  eq(next.bench.weightKg, 82.5);
  eq(next.row.weightKg, 72.5);
});

// ── 4. Third fail → −10% floored to 2.5 step, fails reset ──────────────────
test('4. Third failure → deload −10%, fails reset', () => {
  const liftState = initLiftState();
  liftState.squat.weightKg = 100;
  liftState.squat.fails = 2; // already at 2
  liftState.bench.weightKg = 80;
  liftState.row.weightKg = 70;

  const session = createSession('s3', 'A', new Date().toISOString());
  session.closedAt = new Date().toISOString();
  // squat fails again (third fail)
  for (let i = 1; i <= 5; i++)
    session.sets.push({ exercise: 'squat', setNo: i, targetReps: 5, actualReps: 3, weightKg: 100 });
  for (let i = 1; i <= 5; i++)
    session.sets.push({ exercise: 'bench', setNo: i, targetReps: 5, actualReps: 5, weightKg: 80 });
  for (let i = 1; i <= 5; i++)
    session.sets.push({ exercise: 'row', setNo: i, targetReps: 5, actualReps: 5, weightKg: 70 });

  const next = applyProgression(liftState, session);
  // 100 * 0.9 = 90, floor to 2.5 = 90
  eq(next.squat.weightKg, 90);
  eq(next.squat.fails, 0);
});

// ── 5. Floor at 20 kg ────────────────────────────────────────────────────────
test('5. Deload floor at 20 kg (empty bar)', () => {
  const liftState = initLiftState();
  liftState.squat.weightKg = 20; // at the floor
  liftState.squat.fails = 2;
  liftState.bench.weightKg = 80;
  liftState.row.weightKg = 70;

  const session = createSession('s4', 'A', new Date().toISOString());
  session.closedAt = new Date().toISOString();
  for (let i = 1; i <= 5; i++)
    session.sets.push({ exercise: 'squat', setNo: i, targetReps: 5, actualReps: 0, weightKg: 20 });
  for (let i = 1; i <= 5; i++)
    session.sets.push({ exercise: 'bench', setNo: i, targetReps: 5, actualReps: 5, weightKg: 80 });
  for (let i = 1; i <= 5; i++)
    session.sets.push({ exercise: 'row', setNo: i, targetReps: 5, actualReps: 5, weightKg: 70 });

  const next = applyProgression(liftState, session);
  // 20 * 0.9 = 18 → floor to 2.5 step AND min 20 → 20
  eq(next.squat.weightKg, 20);
  eq(next.squat.fails, 0);
});

// ── 6. Plate calculator ──────────────────────────────────────────────────────
test('6a. plateCalc(62.5) → [20, 1.25]', () => {
  eq(plateCalc(62.5), [20, 1.25]);
});
test('6b. plateCalc(20) → []', () => {
  eq(plateCalc(20), []);
});
test('6c. plateCalc(102.5) → [20, 20, 1.25]', () => {
  eq(plateCalc(102.5), [20, 20, 1.25]);
});

// ── 7. State round-trip ──────────────────────────────────────────────────────
test('7. State round-trip: serialize → restore → identical', () => {
  const state = createInitialState();
  state.sessions.push(createSession('x', 'A', '2026-01-01T10:00:00Z'));
  state.liftState.squat.weightKg = 102.5;

  const json = JSON.stringify(state);
  const restored = JSON.parse(json);
  eq(restored, state);
});

// ── 8. Warmup ramps ──────────────────────────────────────────────────────────
test('8a. Warmup squat W=100 matches spec', () => {
  const sets = warmupSets('squat', 100);
  // 20×5, 20×5, 40×5, 60×3, 80×2
  eq(sets, [
    { weightKg: 20, reps: 5 },
    { weightKg: 20, reps: 5 },
    { weightKg: 40, reps: 5 },
    { weightKg: 60, reps: 3 },
    { weightKg: 80, reps: 2 },
  ]);
});
test('8b. Warmup deadlift W=140 matches spec', () => {
  const sets = warmupSets('deadlift', 140);
  // no empty bar; start=max(40,min(60,70))=60; 60%=84→85; 80%=112→112.5
  eq(sets, [
    { weightKg: 60,    reps: 5 },
    { weightKg: 85,    reps: 3 },
    { weightKg: 112.5, reps: 2 },
  ]);
});

// ── 9. Session closes cleanly with sleep:null ────────────────────────────────
test('9. Progression independent of Withings (sleep:null)', () => {
  const liftState = initLiftState();
  liftState.squat.weightKg = 80;
  liftState.bench.weightKg = 60;
  liftState.row.weightKg = 50;

  const session = createSession('s9', 'A', '2026-01-01T10:00:00Z');
  session.closedAt = '2026-01-01T11:00:00Z';
  session.sleep = null; // sleep fetch rejected

  for (let i = 1; i <= 5; i++) {
    session.sets.push({ exercise: 'squat', setNo: i, targetReps: 5, actualReps: 5, weightKg: 80 });
    session.sets.push({ exercise: 'bench', setNo: i, targetReps: 5, actualReps: 5, weightKg: 60 });
    session.sets.push({ exercise: 'row',   setNo: i, targetReps: 5, actualReps: 5, weightKg: 50 });
  }

  let next;
  assert.doesNotThrow(() => {
    next = applyProgression(liftState, session);
  }, 'applyProgression must not throw when session.sleep is null');

  eq(next.squat.weightKg, 82.5);
  eq(next.bench.weightKg, 62.5);
  eq(next.row.weightKg, 52.5);
});

// ── summary ──────────────────────────────────────────────────────────────────
console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
