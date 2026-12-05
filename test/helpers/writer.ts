// Child process for the crash test: rewrites a JSON file atomically in a tight loop
// until it is killed.
import { writeJsonAtomic } from '../../src/store/fsutil.js';

const file = process.argv[2]!;
const big = 'x'.repeat(200_000);
process.stdout.write('ready\n');
for (let i = 0; ; i++) {
  await writeJsonAtomic(file, { i, big, end: true });
}
