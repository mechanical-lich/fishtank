// Minimal dependency-free test runner.
//
//   npm test              run every tests/*.test.js
//   npm test dna          run only test files matching "dna"
//
// A test file exports named functions; each exported function is a test case.
// Throwing (including via node:assert) fails the case.

import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const testDir = dirname(fileURLToPath(import.meta.url));
const filter = process.argv[2];

const files = readdirSync(testDir)
    .filter((f) => f.endsWith('.test.js'))
    .filter((f) => !filter || f.includes(filter))
    .sort();

let passed = 0;
const failures = [];

for (const file of files) {
    const mod = await import(join(testDir, file));
    const suite = file.replace('.test.js', '');
    for (const [name, fn] of Object.entries(mod)) {
        if (typeof fn !== 'function') continue;
        try {
            await fn();
            passed++;
            process.stdout.write('.');
        } catch (err) {
            failures.push({ suite, name, err });
            process.stdout.write('F');
        }
    }
}

process.stdout.write('\n\n');

for (const { suite, name, err } of failures) {
    console.error(`FAIL ${suite} > ${name}`);
    console.error(`  ${err.message}`);
    if (err.stack) {
        const line = err.stack.split('\n').find((l) => l.includes('.test.js'));
        if (line) console.error(`  ${line.trim()}`);
    }
    console.error('');
}

console.log(`${passed} passed, ${failures.length} failed (${files.length} files)`);
process.exit(failures.length > 0 ? 1 : 0);
