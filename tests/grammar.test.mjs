import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { grammars, HTML, manifest, scopesOf, TS, tokenize } from './harness.mjs'
import { compare, UPSTREAM_FILES } from './upstream.mjs'

const root = new URL('..', import.meta.url)
const readJson = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const has = (scopes, prefix) => scopes.some((s) => s === prefix || s.startsWith(`${prefix}.`))
const RULE_MAPS = ['repository', 'captures', 'beginCaptures', 'endCaptures', 'whileCaptures']

// ---- What Orca's grammar artifact accepts (plugin-syntax-artifact.ts) ----

const RULE_KEYS = new Set([
  'name', 'contentName', 'comment', 'include', 'match', 'begin', 'end', 'while',
  'applyEndPatternLast', 'patterns', ...RULE_MAPS
])
const INCLUDE =
  /^(?:\$self|\$base|#[A-Za-z0-9_.-]+|[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+(?:#[A-Za-z0-9_.-]+)?)$/

for (const syntax of manifest.contributes.syntaxes) {
  test(`${syntax.id}: fits Orca limits (size, depth, node count, keys)`, () => {
    const grammar = grammars.get(syntax.scopeName)
    const raw = readFileSync(new URL(syntax.path, root))
    assert.ok(raw.byteLength <= 1024 * 1024, `${raw.byteLength} bytes`)
    assert.equal(grammar.scopeName, syntax.scopeName)
    assert.deepEqual(Object.keys(grammar).sort(), ['patterns', 'repository', 'scopeName'])
    let nodes = 0
    const pending = [{ value: grammar, depth: 0 }]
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
      for (const group of RULE_MAPS) for (const child of Object.values(rule[group] ?? {})) checkRule(child)
    }
    checkRule({ patterns: grammar.patterns, repository: grammar.repository })
  })

  test(`${syntax.id}: every include resolves inside the plugin`, () => {
    const grammar = grammars.get(syntax.scopeName)
    const visit = (rule, scope) => {
      const inner = rule.repository ? { repository: rule.repository, parent: scope } : scope
      const include = rule.include
      if (include?.startsWith('#')) {
        const key = include.slice(1)
        let found = false
        for (let s = inner; s && !found; s = s.parent) found = Object.hasOwn(s.repository, key)
        assert.ok(found, `unresolved ${include}`)
      } else if (include && !include.startsWith('$')) {
        const [other, key] = include.split('#')
        assert.ok(grammars.has(other), `${include}: scope outside the plugin`)
        if (key) assert.ok(Object.hasOwn(grammars.get(other).repository, key), `unresolved ${include}`)
      }
      for (const child of rule.patterns ?? []) visit(child, inner)
      for (const group of RULE_MAPS) for (const child of Object.values(rule[group] ?? {})) visit(child, inner)
    }
    visit({ patterns: grammar.patterns, repository: grammar.repository }, null)
  })
}

test('manifests: Angular suffixes for release, unprotected suffixes for the preview', () => {
  assert.equal(manifest.execution, 'data')
  assert.deepEqual(manifest.capabilities, [])
  const extensions = Object.fromEntries(manifest.contributes.syntaxes.map((s) => [s.id, s.extensions]))
  assert.deepEqual(extensions, {
    'angular-html': ['.component.html'],
    'angular-ts': ['.component.ts', '.directive.ts'],
    'angular-css': [],
    'angular-scss': []
  })
  const preview = readJson('preview/orca-plugin.json')
  assert.notEqual(preview.id, manifest.id)
  assert.deepEqual(
    preview.contributes.syntaxes.map((s) => s.extensions),
    [['.ngpreview'], ['.ngpreview-ts'], [], []]
  )
  for (const newFile of preview.contributes.newFiles) {
    const template = readFileSync(new URL(`preview/${newFile.template}`, root))
    assert.ok(template.byteLength > 0 && template.byteLength <= 256 * 1024, newFile.template)
  }
})

test('language configurations respect Orca literal limits', () => {
  const printable = /^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+$/u
  for (const syntax of manifest.contributes.syntaxes) {
    const config = readJson(syntax.configuration)
    for (const pair of [...config.autoClosingPairs, ...config.surroundingPairs]) {
      for (const text of [pair.open, pair.close]) assert.ok(printable.test(text) && text.length <= 8)
    }
    for (const pair of config.brackets) for (const text of pair) assert.ok(text.length <= 128)
  }
})

// ---- Same result as the Angular extension for VS Code, on its own test files ----

for (const file of UPSTREAM_FILES) {
  test(`upstream Angular grammar test: ${file}`, async () => {
    const { total, misses } = await compare(file)
    assert.ok(total > 0)
    assert.deepEqual(misses.slice(0, 5), [], `${misses.length}/${total} characters differ`)
  })
}

// ---- Templates (.component.html) ----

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

test('<style> and <script> are colored', async () => {
  const t = await tokenize('<style>.box { color: red; }</style>\n<script>const n = 1</script>')
  assert.ok(has(scopesOf(t, 'color'), 'support.type.property-name'))
  assert.ok(has(scopesOf(t, 'const'), 'storage.type'))
})

// ---- Components (.component.ts) ----

test('the demo component tokenizes within Orca per-line limits', async () => {
  const tokens = await tokenize(readFileSync(new URL('examples/demo.component.ts', root), 'utf8'), TS)
  assert.ok(tokens.length > 300)
})

test('inline template: HTML, blocks, bindings and pipes inside the backticks', async () => {
  const t = await tokenize(
    "@Component({\n  template: `\n    @if (ok) {\n      <li (click)=\"pick(i)\">{{ i.label | titlecase }}</li>\n    }\n  `,\n})\nclass A {}",
    TS
  )
  assert.ok(has(scopesOf(t, 'if'), 'keyword.control.block.kind.ng'))
  assert.ok(has(scopesOf(t, 'li'), 'entity.name.tag'))
  assert.ok(has(scopesOf(t, 'click'), 'entity.other.ng-binding-name.click'))
  assert.ok(has(scopesOf(t, 'titlecase'), 'entity.name.function.pipe.ng'))
  assert.ok(has(scopesOf(t, 'class'), 'storage.type.class'), 'TypeScript resumes after the decorator')
})

test('inline styles: SCSS inside the backticks', async () => {
  const t = await tokenize('@Component({\n  styles: `\n    .a { .b { color: red; } }\n  `,\n})\nclass A {}', TS)
  assert.ok(has(scopesOf(t, 'color'), 'support.type.property-name'))
  assert.ok(has(scopesOf(t, 'b'), 'entity.other.attribute-name.class'), 'nested SCSS rule')
})

// One binding per line, as Angular's formatter writes them: upstream's rule for a dynamic binding
// starts at the beginning of the entry, so a second binding after a comma on the same line is
// not recognized, in VS Code either.
test('host bindings', async () => {
  const t = await tokenize(
    "@Directive({\n  host: {\n    '(click)': 'toggle()',\n    '[class.on]': 'on',\n  },\n})\nclass A {}",
    TS
  )
  assert.ok(has(scopesOf(t, '(click)'), 'entity.other.attribute-name'))
  assert.ok(has(scopesOf(t, 'toggle'), 'entity.name.function'))
  assert.ok(has(scopesOf(t, 'on'), 'variable.other.readwrite'))
})

test('a `template` key outside a decorator stays a plain string', async () => {
  const t = await tokenize("const options = { template: '<b>x</b>' }", TS)
  assert.ok(has(scopesOf(t, '<b>x</b>'), 'string.quoted.single'))
  assert.ok(!t.some((token) => token.scopes.some((s) => s.startsWith('text.html'))))
})

test('ordinary TypeScript is unchanged', async () => {
  const t = await tokenize('export class Cart {\n  total(): number { return 1 }\n}', TS)
  assert.ok(has(scopesOf(t, 'Cart'), 'entity.name.type.class'))
  assert.ok(has(scopesOf(t, 'total'), 'entity.name.function'))
  assert.ok(!t.some((token) => token.scopes.some((s) => s.endsWith('.ng'))))
})
