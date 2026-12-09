// Prints the tokens of a file with their innermost scopes, for reviewing the grammar by eye.
//   node scripts/dump.mjs examples/demo.component.html
import { readFileSync } from 'node:fs'
import { HTML, TS, tokenize } from '../tests/harness.mjs'

const file = process.argv[2] ?? 'examples/demo.component.html'
for (const token of await tokenize(readFileSync(file, 'utf8'), /\.ts$|-ts$/.test(file) ? TS : HTML)) {
  if (!token.text.trim()) continue
  const inner = token.scopes.slice(1).slice(-2).join(' > ')
  console.log(`${String(token.line).padStart(3)}  ${JSON.stringify(token.text).padEnd(24)} ${inner}`)
}
