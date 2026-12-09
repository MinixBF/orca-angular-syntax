// Renders a file to colored HTML using Orca's scope-to-token mapping (plugin-syntax-token-legend.ts)
// and a dark palette, to look at the result without Orca.
//   node scripts/render.mjs examples/demo.component.html > demo.html
import { readFileSync } from 'node:fs'
import { HTML, TS, tokenize } from '../tests/harness.mjs'

const RULES = [
  ['comment', 'comment'], ['string.regexp', 'regexp'], ['string', 'string'],
  ['constant.numeric', 'number'], ['constant.language', 'keyword'],
  ['constant.character.escape', 'string'], ['constant', 'constant'],
  ['support.constant', 'constant'], ['keyword.control', 'keyword.flow'],
  ['keyword.operator', 'operator'], ['keyword', 'keyword'], ['storage', 'keyword'],
  ['variable.language', 'keyword'], ['variable.parameter', 'variable.parameter'],
  ['support.variable', 'variable.predefined'], ['variable', 'identifier'],
  ['entity.name.function', 'function'], ['support.function', 'function'],
  ['entity.name.type', 'type'], ['entity.name.class', 'type'], ['support.type', 'type'],
  ['support.class', 'type'], ['entity.name.tag', 'tag'],
  ['entity.other.attribute-name', 'attribute.name'], ['meta.attribute-value', 'attribute.value'],
  ['invalid', 'invalid']
]
const COLORS = {
  comment: '#7f848e', string: '#98c379', regexp: '#56b6c2', number: '#d19a66',
  constant: '#d19a66', keyword: '#c678dd', 'keyword.flow': '#c678dd', type: '#e5c07b',
  'variable.parameter': '#e06c75', 'variable.predefined': '#e06c75', tag: '#e06c75',
  'attribute.name': '#d19a66', 'attribute.value': '#98c379', delimiter: '#abb2bf',
  function: '#61afef', identifier: '#e06c75', operator: '#56b6c2', invalid: '#ff5555'
}
const typeOf = (scope) =>
  RULES.find(([p]) => scope === p || scope.startsWith(`${p}.`))?.[1] ?? null
function tokenType(scopes) {
  let punctuation = false
  for (let i = scopes.length - 1; i >= 0; i -= 1) {
    if (scopes[i].startsWith('punctuation')) { punctuation = true; continue }
    const type = typeOf(scopes[i])
    if (type) return type
  }
  return punctuation ? 'delimiter' : null
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const file = process.argv[2] ?? 'examples/demo.component.html'
const tokens = await tokenize(readFileSync(file, 'utf8'), /\.ts$|-ts$/.test(file) ? TS : HTML)
let line = 1
let html = ''
for (const t of tokens) {
  while (line < t.line) { html += '\n'; line += 1 }
  const color = COLORS[tokenType(t.scopes)]
  html += color ? `<span style="color:${color}">${esc(t.text)}</span>` : esc(t.text)
}
console.log(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:#282c34">
<pre style="margin:0;padding:20px;color:#abb2bf;font:14px/1.5 ui-monospace,Menlo,Consolas,monospace">${html}</pre>`)
