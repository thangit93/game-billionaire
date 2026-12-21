import { BOARD } from './board.js';

/** Compile the Wasm kernel and return a synchronous function over a 40-tile rent vector. */
export async function compileRisk(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes);
  const { memory, initialize_risk: initialize, rent_buffer: address, projected_risk: risk } = instance.exports;
  initialize();
  const rents = new Int32Array(memory.buffer, address(), BOARD.length);
  return (input) => {
    rents.set(input);
    return risk();
  };
}

export async function loadRisk() {
  const response = await fetch(new URL('../assets/risk.wasm', import.meta.url));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return compileRisk(await response.arrayBuffer());
}
