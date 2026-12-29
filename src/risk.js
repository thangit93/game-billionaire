import { BOARD } from './board.js';
import { BOT_FEATURE_COUNT } from './bot-model.js';

export async function compileEngine(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes);
  const {
    memory, initialize_risk: initialize, rent_buffer: address, projected_risk: risk,
    bot_feature_count: featureCount, bot_batch_capacity: batchCapacity, bot_input_buffer: inputAddress,
    bot_score_buffer: scoreAddress, score_bot_actions: score,
  } = instance.exports;
  initialize();
  const rents = new Int32Array(memory.buffer, address(), BOARD.length);
  const projectedRisk = (input) => {
    rents.set(input);
    return risk();
  };
  if (featureCount?.() !== BOT_FEATURE_COUNT) return { projectedRisk };

  const capacity = batchCapacity();
  const inputs = new Float32Array(memory.buffer, inputAddress(), capacity * BOT_FEATURE_COUNT);
  const outputs = new Float32Array(memory.buffer, scoreAddress(), capacity);
  const scoreActions = (rows) => {
    if (!rows.length || rows.length > capacity || rows.some((row) =>
      row.length !== BOT_FEATURE_COUNT || !row.every(Number.isFinite))) return null;
    rows.forEach((row, index) => inputs.set(row, index * BOT_FEATURE_COUNT));
    score(rows.length);
    return outputs.slice(0, rows.length);
  };
  return { projectedRisk, scoreActions };
}

/** Compile the rent estimator independently of the bot using it. */
export async function compileRisk(bytes) {
  return (await compileEngine(bytes)).projectedRisk;
}

export async function loadEngine() {
  const response = await fetch(new URL('../assets/risk.wasm', import.meta.url));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return compileEngine(await response.arrayBuffer());
}
