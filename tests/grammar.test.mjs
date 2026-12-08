import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { grammarJson, scopesOf, tokenize } from './harness.mjs'

const root = new URL('..', import.meta.url)
const readJson = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const has = (scopes, prefix) => scopes.some((s) => s === prefix || s.startsWith(`${prefix}.`))

// ---- What Orca's grammar artifact accepts (plugin-syntax-artifact.ts) ----

const RULE_KEYS = new Set([
  'name', 'contentName', 'comment', 'include', 'match', 'begin', 'end', 'while',
  'applyEndPatternLast', 'patterns', 'repository', 'captures', 'beginCaptures',
  'endCaptures', 'whileCaptures'
])
const INCLUDE =
  /^(?:\$self|\$base|#[A-Za-z0-9_.-]+|[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+(?:#[A-Za-z0-9_.-]+)?)$/

test('grammar fits Orca limits: size, depth, node count, keys', () => {
  const raw = readFileSync(new URL('syntaxes/angular-html.tmLanguage.json', root))
  assert.ok(raw.byteLength <= 1024 * 1024, `${raw.byteLength} bytes`)
  assert.deepEqual(Object.keys(grammarJson).sort(), ['patterns', 'repository', 'scopeName'])
  let nodes = 0
  const pending = [{ value: grammarJson, depth: 0 }]
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    nodes += 1
    assert.ok(entry.depth <= 64, 'too deep')
    if (entry.value && typeof entry.value === 'object') {
      for (const child of Object.values(entry.value)) pending.push({ value: child, depth: entry.depth + 1 })
    }
  }
  assert.ok(nodes <= 100_000, `${nodes} nodes`)

  const checkRule = (rule) => {
    for (const key of Object.keys(rule)) assert.ok(RULE_KEYS.has(key), `unknown key ${key}`)
    if (rule.include) assert.match(rule.include, INCLUDE)
    for (const child of rule.patterns ?? []) checkRule(child)
    for (const group of ['repository', 'captures', 'beginCaptures', 'endCaptures', 'whileCaptures']) {
      for (const child of Object.values(rule[group] ?? {})) checkRule(child)
    }
  }
  checkRule({ patterns: grammarJson.patterns, repository: grammarJson.repository })
})

test('every local include resolves; only CSS and JS stay external', () => {
  const external = new Set()
  const visit = (rule, scope) => {
    const inner = rule.repository ? { repository: rule.repository, parent: scope } : scope
    if (rule.include?.startsWith('#')) {
      const key = rule.include.slice(1)
      let found = false
      for (let s = inner; s && !found; s = s.parent) found = Object.hasOwn(s.repository, key)
      assert.ok(found, `unresolved ${rule.include}`)
    } else if (rule.include && !rule.include.startsWith('$')) {
      external.add(rule.include)
    }
    for (const child of rule.patterns ?? []) visit(child, inner)
    for (const child of Object.values(rule.repository ?? {})) visit(child, inner)
  }
  const top = { repository: grammarJson.repository, parent: null }
  for (const rule of grammarJson.patterns) visit(rule, top)
  for (const rule of Object.values(grammarJson.repository)) visit(rule, top)
  assert.deepEqual([...external].sort(), ['source.css', 'source.js'])
})

test('manifests: .component.html for release, .ngpreview for the preview', () => {
  const manifest = readJson('orca-plugin.json')
  const [syntax] = manifest.contributes.syntaxes
  assert.equal(manifest.execution, 'data')
  assert.deepEqual(manifest.capabilities, [])
  assert.equal(syntax.scopeName, grammarJson.scopeName)
  assert.deepEqual(syntax.extensions, ['.component.html'])
  const preview = readJson('preview/orca-plugin.json')
  assert.deepEqual(preview.contributes.syntaxes[0].extensions, ['.ngpreview'])
  assert.notEqual(preview.id, manifest.id)
})

test('language configuration respects Orca literal limits', () => {
  const config = readJson('syntaxes/language-configuration.json')
  const printable = /^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+$/u
  for (const pair of [...config.autoClosingPairs, ...config.surroundingPairs]) {
    for (const text of [pair.open, pair.close]) assert.ok(printable.test(text) && text.length <= 8)
  }
  for (const pair of config.brackets) for (const text of pair) assert.ok(text.length <= 128)
})

// ---- Real tokenization, with Orca's engine and per-line limits ----

test('the demo template tokenizes within Orca per-line limits', async () => {
  const tokens = await tokenize(readFileSync(new URL('examples/demo.component.html', root), 'utf8'))
  assert.ok(tokens.length > 300)
})

test('control flow blocks', async () => {
  const t = await tokenize('@if (user(); as u) {\n  <p>{{ u.name }}</p>\n} @else {\n  <span>none</span>\n}')
  assert.ok(has(scopesOf(t, 'if'), 'keyword.control.block.kind.ng'))
  assert.ok(has(scopesOf(t, 'else'), 'keyword.control.block.kind.ng'))
  assert.ok(has(scopesOf(t, 'user'), 'entity.name.function'))
  assert.ok(has(scopesOf(t, 'p'), 'entity.name.tag'), 'HTML still colored inside a block')
  assert.ok(has(scopesOf(t, 'name'), 'variable.other.property'))
})

test('@for with track and @let', async () => {
  const t = await tokenize('@let total = items().length;\n@for (item of items(); track item.id) {<li>{{ item }}</li>}')
  assert.ok(has(scopesOf(t, '@let'), 'storage.type.ng'))
  assert.ok(has(scopesOf(t, 'total'), 'variable.other.constant.ng'))
  assert.ok(has(scopesOf(t, 'track'), 'keyword.control.track.ng'))
  assert.ok(has(scopesOf(t, 'of'), 'keyword.operator.expression.of.ng'))
})

test('bindings on standard and custom elements', async () => {
  const t = await tokenize(
    '<app-row [item]="row" (select)="pick($event)" [(value)]="v" *ngIf="show"></app-row>'
  )
  assert.ok(has(scopesOf(t, 'item'), 'entity.other.attribute-name'))
  assert.ok(has(scopesOf(t, 'row'), 'variable.other.readwrite'))
  assert.ok(has(scopesOf(t, 'select'), 'entity.other.ng-binding-name.select'))
  assert.ok(has(scopesOf(t, 'pick'), 'entity.name.function'))
  assert.ok(has(scopesOf(t, 'value'), 'entity.other.ng-binding-name.value'))
  assert.ok(has(scopesOf(t, 'ngIf'), 'entity.other.ng-binding-name.ngIf'))
})

test('interpolation and pipes, in text and in attribute values', async () => {
  const t = await tokenize('<a title="Hi {{ name }}">{{ price | currency: "EUR" }}</a>')
  assert.ok(has(scopesOf(t, 'name'), 'variable.other.readwrite'), 'inside an attribute value')
  assert.ok(has(scopesOf(t, 'currency'), 'entity.name.function.pipe.ng'))
})

test('comments stay comments', async () => {
  const t = await tokenize('<!-- @if (x) { {{ y }} } -->')
  for (const token of t) assert.ok(has(token.scopes, 'comment.block.html'), token.text)
})

test('plain HTML is unchanged', async () => {
  const t = await tokenize('<div class="box" id="main">Text</div>')
  assert.ok(has(scopesOf(t, 'class'), 'entity.other.attribute-name'))
  assert.ok(has(scopesOf(t, 'box'), 'string.quoted.double.html'))
  assert.ok(!t.some((token) => token.scopes.some((s) => s.endsWith('.ng'))))
})
