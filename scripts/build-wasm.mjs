import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const clang = process.env.WASM_CLANG || 'clang';
const llc = process.env.WASM_LLC;
const linker = process.env.WASM_LD;
const flags = ['--target=wasm32', '-O3', '-ffreestanding', '-msimd128'];
const linkFlags = [
  '--no-entry', '--strip-all', '-z', 'stack-size=1024', '--initial-memory=65536',
  '--export=initialize_risk', '--export=rent_buffer', '--export=projected_risk',
  '--export=bot_feature_count', '--export=bot_batch_capacity', '--export=bot_input_buffer',
  '--export=bot_score_buffer', '--export=score_bot_actions',
];
const sources = ['risk', 'bot-model'];
const output = 'assets/risk.wasm';

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status}.`);
}

mkdirSync(new URL('../assets/', import.meta.url), { recursive: true });

if (llc) {
  // Apple Clang can emit LLVM IR. Use an LLVM build with the Wasm backend to lower it.
  const work = mkdtempSync(join(tmpdir(), 'pho-phuong-wasm-'));
  try {
    const objects = sources.map((source) => {
      const ir = join(work, `${source}.ll`);
      const object = join(work, `${source}.o`);
      run(clang, [...flags, '-S', '-emit-llvm', `engine/${source}.c`, '-o', ir]);
      run(llc, ['-O3', '-filetype=obj', ir, '-o', object]);
      return object;
    });
    run(linker || 'wasm-ld', [...linkFlags, ...objects, '-o', output]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
} else {
  run(clang, [
    ...flags, '-nostdlib', ...(linker ? [`-fuse-ld=${linker}`] : []),
    ...linkFlags.map((flag) => `-Wl,${flag}`), ...sources.map((source) => `engine/${source}.c`), '-o', output,
  ]);
}
