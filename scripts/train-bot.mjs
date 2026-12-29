import { readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { BOARD, PEOPLE } from '../src/board.js';
import { createRuleBasedBot } from '../src/bot.js';
import { BOT_FEATURE_COUNT, MODEL_CONFIDENCE_MARGIN, propertyDecision } from '../src/bot-model.js';
import { actorId, createGame, legalActions, matchesAction, netWorth, play, rentAt } from '../src/game.js';
import { compileEngine } from '../src/risk.js';

const WIDTH = BOT_FEATURE_COUNT;
const HIDDEN = 16;
const ROLLOUTS = 4;
const VALUE_SCALE = 200;
const MATCHES = workerData?.matches ?? Number(process.argv[2] ?? 60);
if (!Number.isInteger(MATCHES) || MATCHES < 10) throw new Error('Cần ít nhất 10 ván mô phỏng.');

const { projectedRisk: risk, scoreActions } = await compileEngine(await readFile(new URL('../assets/risk.wasm', import.meta.url)));
const rules = createRuleBasedBot(risk);
// Seat zero is controlled by the same policy during offline self-play.
Object.assign(PEOPLE[0], { reserve: 135, buildBias: 1.1 });

function seeded(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
}

function choose(game, options) {
  const action = rules.choose({ game, actions: options });
  if (options.some((option) => matchesAction(option, action))) return action;
  const fallback = options.find(({ index }) => index === undefined) ?? options[0];
  return fallback.min === undefined ? fallback : { ...fallback, amount: fallback.min };
}

function simulate(game, action, random) {
  const next = play(game, action, random);
  // The policy and labels read game state, so avoid copying a growing event log in each rollout.
  next.log.length = 0;
  return next;
}

function positionValue(game, id) {
  const player = game.players[id];
  if (player.out) return -2500;
  const active = game.players.filter(({ out }) => !out);
  if (active.length === 1) return 3500 + netWorth(game, id);

  const income = BOARD.map((_, index) => game.deeds[index]?.owner === id ? rentAt(game, index) : 0);
  const exposure = BOARD.map((_, distance) => {
    const index = (player.position + distance) % BOARD.length;
    return BOARD[index].amount ?? (game.deeds[index]?.owner === id ? 0 : rentAt(game, index));
  });
  const expectedIncome = active.filter((opponent) => opponent.id !== id).reduce((sum, opponent) =>
    sum + risk(income.map((_, distance) => income[(opponent.position + distance) % BOARD.length])), 0);
  const leaveCash = 120 + risk(exposure) + (game.business?.loans[id] ?? []).reduce((sum, loan) =>
    sum + (loan.due <= game.round + 1 ? loan.principal : 0), 0);
  const rivals = active.filter((opponent) => opponent.id !== id);
  const rivalWorth = rivals.reduce((sum, opponent) => sum + netWorth(game, opponent.id), 0) / rivals.length;
  return netWorth(game, id) + 1.5 * expectedIncome - 1.3 * Math.max(0, leaveCash - player.cash) - 0.25 * rivalWorth;
}

function targetValues(game, { choices }) {
  const id = actorId(game);
  const scores = choices.map(() => 0);
  for (let replicate = 0; replicate < ROLLOUTS; replicate++) {
    const seed = 91327 + game.revision * 97531 + replicate * 10177;
    const hidden = structuredClone(game);
    const cards = seeded(seed);
    for (const deck of Object.values(hidden.decks)) shuffle(deck, cards);
    for (let i = 0; i < choices.length; i++) {
      const random = seeded(seed + 1);
      let state = simulate(hidden, choices[i], random);
      for (let step = 0; step < 50 && state.round < game.round + 2 && state.phase !== 'finished'; step++) {
        if (state.players[id].out) break;
        state = simulate(state, choose(state, legalActions(state)), random);
      }
      scores[i] += positionValue(state, id);
    }
  }
  return scores.map((score) => Math.max(-4, Math.min(4, (score - scores[0]) / (ROLLOUTS * VALUE_SCALE))));
}

function collectMatch(match) {
  const random = seeded(17377 + match * 11741);
  const sampler = seeded(82973 + match * 7127);
  const groups = [];
  let game = createGame([4, 6, 8][match % 3], random, match % 2 ? 'business' : 'classic');
  for (let step = 0; step < 1400 && game.phase !== 'finished' && game.round <= 32 && groups.length < 24; step++) {
    const actions = legalActions(game);
    let action = choose(game, actions);
    if (sampler() < 0.22) {
      const decision = propertyDecision(game, actions, action, risk);
      if (decision) {
        groups.push({ features: decision.features, labels: targetValues(game, decision) });
        if (sampler() < 0.18) action = decision.choices[Math.floor(sampler() * decision.choices.length)];
      }
    }
    const deal = action.type === 'end' ? rules.suggestTrade(game) : null;
    game = simulate(deal ?? game, action, random);
  }
  return groups;
}

async function collect() {
  const workers = Math.min(MATCHES, 6, Math.max(1, availableParallelism() - 1));
  const matches = new Array(MATCHES);
  let completed = 0;
  let decisions = 0;
  console.log(`Mô phỏng bằng ${workers} luồng.`);
  await Promise.all(Array.from({ length: workers }, (_, offset) => new Promise((resolve, reject) => {
    const from = Math.floor(offset * MATCHES / workers);
    const to = Math.floor((offset + 1) * MATCHES / workers);
    const worker = new Worker(new URL(import.meta.url), { workerData: { matches: MATCHES, from, to } });
    worker.on('message', ({ match, groups }) => {
      matches[match] = groups;
      decisions += groups.length;
      completed++;
      if (completed % 25 === 0 || completed === MATCHES) {
        console.log(`Mô phỏng ${completed}/${MATCHES} ván, thu ${decisions} tình huống.`);
      }
    });
    worker.once('error', reject);
    worker.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`Luồng mô phỏng dừng với mã ${code}.`)));
  })));
  if (completed !== MATCHES) throw new Error(`Chỉ mô phỏng được ${completed}/${MATCHES} ván.`);

  const training = [];
  const validation = [];
  matches.forEach((groups, match) => (match % 5 === 0 ? validation : training).push(...groups));
  return { training, validation };
}

function train(groups) {
  const random = seeded(48111);
  const initialize = (length, scale) => Float64Array.from({ length }, () => (random() * 2 - 1) * scale);
  const weights = initialize(WIDTH * HIDDEN, 0.24);
  const bias = new Float64Array(HIDDEN);
  const output = initialize(HIDDEN, 0.23);
  let intercept = 0;
  const hidden = new Float64Array(HIDDEN);
  function predict(row) {
    let answer = intercept;
    for (let h = 0; h < HIDDEN; h++) {
      let activation = bias[h];
      for (let k = 0; k < WIDTH; k++) activation += weights[h * WIDTH + k] * row[k];
      hidden[h] = Math.max(0, activation);
      answer += hidden[h] * output[h];
    }
    return answer;
  }

  const examples = groups.flatMap(({ features, labels }) => features.map((row, index) => ({ row, target: labels[index] })));
  for (let epoch = 0; epoch < 65; epoch++) {
    shuffle(examples, random);
    const rate = 0.015 / (1 + epoch / 25);
    for (const { row, target } of examples) {
      const error = Math.max(-1, Math.min(1, predict(row) - target));
      intercept -= rate * error;
      for (let h = 0; h < HIDDEN; h++) {
        const gradient = rate * error * output[h];
        output[h] -= rate * error * hidden[h];
        if (!hidden[h]) continue;
        bias[h] -= gradient;
        for (let k = 0; k < WIDTH; k++) weights[h * WIDTH + k] -= gradient * row[k];
      }
    }
  }
  return { weights, bias, output, intercept, predict };
}

function validate(name, predictBatch, groups) {
  let changed = 0;
  let improved = 0;
  let total = 0;
  for (const { features, labels } of groups) {
    const scores = predictBatch(features);
    const best = scores.indexOf(Math.max(...scores));
    if (scores[best] <= scores[0] + MODEL_CONFIDENCE_MARGIN) continue;
    changed++;
    if (labels[best] > 0) improved++;
    total += labels[best] * VALUE_SCALE;
  }
  console.log(JSON.stringify({
    model: name,
    validationDecisions: groups.length,
    changed,
    improved,
    meanSimulatedValueDelta: Number((total / groups.length).toFixed(2)),
  }));
}

function exportHeader(model) {
  const literal = (value) => Math.fround(value).toExponential(8) + 'f';
  const list = (values) => Array.from(values, literal).join(', ');
  const rows = Array.from({ length: HIDDEN }, (_, h) => model.weights.slice(h * WIDTH, (h + 1) * WIDTH));
  return `/* Generated by npm run train:bot from seeded self-play and two-round rollouts. */
static const float hidden_weights[HIDDEN][FEATURES] = {
${rows.map((row) => '    {' + list(row) + '},').join('\n')}
};
static const float hidden_bias[HIDDEN] = {${list(model.bias)}};
static const float output_weights[HIDDEN] = {${list(model.output)}};
static const float output_bias = ${literal(model.intercept)};
`;
}

if (isMainThread) {
  const { training, validation } = await collect();
  console.log(`Huấn luyện trên ${training.length} tình huống, kiểm tra trên ${validation.length} tình huống.`);
  const model = train(training);
  if (scoreActions) validate('current-wasm', scoreActions, validation);
  validate('new', (rows) => rows.map(model.predict), validation);
  await writeFile(new URL('../engine/bot-weights.h', import.meta.url), exportHeader(model));
} else {
  for (let match = workerData.from; match < workerData.to; match++) {
    parentPort.postMessage({ match, groups: collectMatch(match) });
  }
}
