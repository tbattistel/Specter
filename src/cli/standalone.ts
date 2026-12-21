// Entry point of the standalone binary (see scripts/build-binary.mjs). The single-executable
// bundle is CommonJS, which has no top-level await, so this replaces index.ts there.
import { main } from './main.js';

void main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
