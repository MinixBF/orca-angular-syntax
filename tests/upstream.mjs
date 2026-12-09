// Compares the merged grammar with the snapshots of Angular's own grammar tests
// (vendor/angular/test-data, from angular/vscode-ng-language-service syntaxes/test/data).
// Upstream runs each grammar alone over dummy HTML/TS grammars, so full scope stacks differ.
// The check: at every annotated character, the innermost scope the snapshot expects must be
// somewhere in our scope stack.
import { readFileSync } from 'node:fs'
import { HTML, TS, tokenize } from './harness.mjs'

const UPSTREAM_ROOTS = new Set([
  'template.ng', 'template.blocks.ng', 'template.tag.ng', 'template.let.ng',
  'inline-template.ng', 'inline-styles.ng', 'host-object-literal.ng'
])
// Upstream tests run over dummy TypeScript grammars that do not know `//` comments, so their
// snapshot colors a template key inside a line comment. VS Code itself does not (the injection
// selector says `-comment`), and neither does this plugin.
export const KNOWN_DIFFERENCES = [
  { file: 'inline-template.ts', line: "  // template: '<div></div>'" }
]
const dir = new URL('../vendor/angular/test-data/', import.meta.url)

export function parseSnapshot(text) {
  const lines = []
  const expected = []
  for (const raw of text.split('\n')) {
    if (raw.startsWith('>')) lines.push(raw.slice(1))
    else if (raw.startsWith('#')) {
      const match = /^#(\s*)(\^+)\s+(.+)$/.exec(raw)
      if (!match) continue
      const start = match[1].length
      const scopes = match[3].trim().split(/\s+/)
      expected.push({ line: lines.length, start, end: start + match[2].length, scope: scopes.at(-1) })
    }
  }
  return { source: lines.join('\n'), expected }
}

export const UPSTREAM_FILES = [
  'template.html', 'expression.html', 'template-blocks.html', 'template-tag.html',
  'let-declaration.html', 'inline-template.ts', 'inline-styles.ts', 'host-object-literal.ts'
]

export async function compare(file) {
  const { source, expected } = parseSnapshot(readFileSync(new URL(`${file}.snap`, dir), 'utf8'))
  const tokens = await tokenize(source, file.endsWith('.ts') ? TS : HTML)
  const byLine = new Map()
  for (const t of tokens) {
    if (!byLine.has(t.line)) byLine.set(t.line, [])
    byLine.get(t.line).push(t)
  }
  const scopesAt = (line, column) => {
    let offset = 0
    for (const t of byLine.get(line) ?? []) {
      if (column < offset + t.text.length) return t.scopes
      offset += t.text.length
    }
    return []
  }
  let total = 0
  const misses = []
  const lines = source.split('\n')
  for (const e of expected) {
    if (KNOWN_DIFFERENCES.some((d) => d.file === file && d.line === lines[e.line - 1])) continue
    // Text that only carries the tested grammar's root scope: plain HTML/TS outside Angular.
    if (UPSTREAM_ROOTS.has(e.scope)) continue
    // Snapshots count the line break as a character; tokens stop at the end of the line.
    const end = Math.min(e.end, source.split('\n')[e.line - 1].length)
    for (let column = e.start; column < end; column += 1) {
      total += 1
      const ours = scopesAt(e.line, column)
      if (!ours.includes(e.scope)) misses.push({ ...e, column, ours: ours.slice(1).join(' ') })
    }
  }
  return { total, misses, lines }
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const files = process.argv.slice(2)
  for (const file of files.length ? files : UPSTREAM_FILES) {
    const { total, misses, lines } = await compare(file)
    console.log(`${file}: ${total - misses.length}/${total} characters match`)
    const seen = new Set()
    for (const m of misses) {
      const key = `${m.line}:${m.start}`
      if (seen.has(key)) continue
      seen.add(key)
      const text = lines[m.line - 1].slice(m.start, m.end)
      console.log(`  L${m.line} ${JSON.stringify(text)} want ${m.scope}\n      got ${m.ours}`)
    }
  }
}
