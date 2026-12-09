// Builds the plugin's self-contained grammars from the vendored upstream grammars, the same ones
// the Angular extension for VS Code uses (angular/vscode-ng-language-service) on top of VS Code's
// HTML, TypeScript and CSS grammars.
//
// Orca keeps only scopeName, patterns and repository from a plugin grammar, so Angular's
// grammars, which are injections (injectionSelector), would be dropped. This script merges them
// into the host grammars at the places their selectors target, using only Node built-ins.
//
//   node scripts/build.mjs          writes the generated files
//   node scripts/build.mjs --check  fails if a generated file is out of date

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'))

export const HTML_SCOPE = 'text.html.angular'
export const TS_SCOPE = 'source.ts'
export const CSS_SCOPE = 'source.css'
export const SCSS_SCOPE = 'source.css.scss'

// Keys Orca's grammar artifact keeps (src/shared/plugins/artifacts/plugin-syntax-artifact.ts).
const RULE_KEYS = [
  'name', 'contentName', 'comment', 'include', 'match', 'begin', 'end', 'while',
  'applyEndPatternLast', 'patterns', 'repository', 'captures', 'beginCaptures',
  'endCaptures', 'whileCaptures'
]
const RULE_MAPS = ['repository', 'captures', 'beginCaptures', 'endCaptures', 'whileCaptures']

const DROP = Symbol('drop')

function clean(rule, rewriteInclude) {
  if (Array.isArray(rule)) {
    return rule.map((r) => clean(r, rewriteInclude)).filter((r) => r !== DROP)
  }
  const include = rule.include === undefined ? undefined : rewriteInclude(rule.include)
  if (include === DROP) return DROP
  const out = {}
  for (const key of RULE_KEYS) {
    if (!(key in rule)) continue
    const value = rule[key]
    if (key === 'include') out.include = include
    else if (key === 'patterns') out.patterns = clean(value, rewriteInclude)
    else if (RULE_MAPS.includes(key)) {
      out[key] = Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, clean(v, rewriteInclude)])
      )
    } else out[key] = value
  }
  return out
}

// Upstream references to repository keys that do not exist. VS Code ignores them; Orca refuses a
// grammar with an unresolved include, so they are removed (they matched nothing anyway).
export const DROPPED_INCLUDES = new Set()

// Include rewriter for a grammar merged into another one under `prefix`. `external` maps an
// include of another scope ("scope" or "scope#key") to its new include, or DROP.
function rewriter(prefix, repository, external) {
  return (include) => {
    if (include === '$self') return `#${prefix}root`
    if (include.startsWith('#')) {
      if (!Object.hasOwn(repository, include.slice(1))) {
        DROPPED_INCLUDES.add(`${prefix}${include.slice(1)}`)
        return DROP
      }
      return `#${prefix}${include.slice(1)}`
    }
    const [scope, key] = include.split('#')
    const target = external(scope, key, include)
    if (target === undefined) throw new Error(`Unknown external include ${include}`)
    return target
  }
}

/** Adds a vendored grammar's rules to `grammar.repository` under `prefix`; `<prefix>root` holds
 *  its top-level patterns. */
function merge(grammar, file, prefix, external) {
  const source = read(file)
  const rewrite = rewriter(prefix, source.repository ?? {}, external)
  grammar.repository[`${prefix}root`] = { patterns: clean(source.patterns, rewrite) }
  for (const [key, rule] of Object.entries(source.repository ?? {})) {
    grammar.repository[`${prefix}${key}`] = clean(rule, rewrite)
  }
}

const isComment = (rule) => /(^|\s)comment\./.test(`${rule.name ?? ''} ${rule.contentName ?? ''}`)
const isTag = (rule) => /^meta\.tag\./.test(rule.name ?? '')

// Adds the injected patterns at the front of every begin/while context, the way an `L:`
// injection is tried before the context's own patterns. Comments are left alone.
function inject(rule, decide) {
  if (Array.isArray(rule)) return rule.forEach((r) => inject(r, decide))
  if (!rule || typeof rule !== 'object' || isComment(rule)) return
  if (rule.begin || rule.while) {
    const front = decide(rule)
    if (front.length) rule.patterns = [...front, ...(rule.patterns ?? [])]
  }
  for (const child of rule.patterns ?? []) inject(child, decide)
  for (const child of Object.values(rule.repository ?? {})) inject(child, decide)
}

// ---- text.html.angular: .component.html files and inline templates ----

const ANGULAR_HTML = [
  { file: 'template.json', scope: 'template.ng', prefix: 'ng-interp-' },
  { file: 'template-blocks.json', scope: 'template.blocks.ng', prefix: 'ng-block-' },
  { file: 'template-tag.json', scope: 'template.tag.ng', prefix: 'ng-tag-' },
  { file: 'let-declaration.json', scope: 'template.let.ng', prefix: 'ng-let-' },
  { file: 'expression.json', scope: 'expression.ng', prefix: 'ng-expr-' }
]
const HTML_PREFIX = new Map(ANGULAR_HTML.map((g) => [g.scope, g.prefix]))
const HTML_SCOPES = new Set(['text.html', 'text.html.basic', 'text.html.derivative'])

export function buildHtmlGrammar() {
  const html = read('vendor/vscode-html/html.tmLanguage.json')
  // Embedded CSS uses the plugin's CSS grammar; <script> uses its TypeScript grammar, which
  // also reads JavaScript.
  const htmlInclude = (include) => {
    if (include === 'text.html.basic') return '$self'
    if (include.startsWith('#') || include === '$self' || include === '$base') return include
    if (include === 'source.css') return CSS_SCOPE
    if (include === 'source.js') return TS_SCOPE
    throw new Error(`Unknown external include ${include}`)
  }
  const grammar = {
    scopeName: HTML_SCOPE,
    patterns: clean(html.patterns, htmlInclude),
    repository: Object.fromEntries(
      Object.entries(html.repository).map(([k, v]) => [k, clean(v, htmlInclude)])
    )
  }

  // Selectors from the upstream grammars:
  //   template.ng         L:text.html -comment                        ({{ }} interpolation)
  //   template.tag.ng     L:text.html#meta.tag -comment               (bindings in a start tag)
  //   template.blocks.ng  L:text.html -comment -expression.ng -meta.tag -source.css -source.js
  //   template.let.ng     same as blocks                              (@let)
  const interp = { include: '#ng-interp-root' }
  const tag = { include: '#ng-tag-root' }
  inject(Object.values(grammar.repository), (rule) => (isTag(rule) ? [tag, interp] : [interp]))
  grammar.patterns = [
    { include: '#ng-let-root' },
    { include: '#ng-block-root' },
    interp,
    ...grammar.patterns
  ]

  for (const { file, prefix } of ANGULAR_HTML) {
    merge(grammar, `vendor/angular/${file}`, prefix, (scope, key) => {
      if (HTML_SCOPES.has(scope) && !key) return '$self'
      const target = HTML_PREFIX.get(scope)
      return target && `#${target}${key ?? 'root'}`
    })
  }
  // `$base` in an Angular grammar is the HTML document.
  return JSON.parse(JSON.stringify(grammar).replaceAll('"include":"$base"', '"include":"$self"'))
}

// ---- source.ts: .component.ts files, with inline templates, styles and host bindings ----

// Prefix of the TypeScript rules copied for use inside a decorator (see below).
const DECORATOR = 'in-decorator-'

export function buildTsGrammar() {
  const ts = read('vendor/vscode-typescript/TypeScript.tmLanguage.json')
  const own = (include) => include
  const grammar = {
    scopeName: TS_SCOPE,
    patterns: clean(ts.patterns, own),
    repository: Object.fromEntries(Object.entries(ts.repository).map(([k, v]) => [k, clean(v, own)]))
  }

  // Angular's inline grammars are injected with `L:meta.decorator.ts -comment -text.html`: they
  // apply at any depth inside a decorator, and only there. Injecting into the shared TypeScript
  // rules would also turn `template:` keys of ordinary object literals into HTML, so the rules a
  // decorator can reach are copied under DECORATOR and only the copies get the injection.
  const reachable = new Set()
  let reachesRoot = false
  const visit = (rule) => {
    if (Array.isArray(rule)) return rule.forEach(visit)
    if (!rule || typeof rule !== 'object') return
    if (rule.include === '$self' || rule.include === '$base') {
      if (!reachesRoot) { reachesRoot = true; visit(grammar.patterns) }
    } else if (rule.include?.startsWith('#')) {
      const key = rule.include.slice(1)
      if (!reachable.has(key)) { reachable.add(key); visit(grammar.repository[key]) }
    }
    visit(rule.patterns)
    for (const map of RULE_MAPS) for (const child of Object.values(rule[map] ?? {})) visit(child)
  }
  visit(grammar.repository.decorator)
  // `host: { ... }` includes the whole TypeScript grammar (`source.ts`) for its other content,
  // still inside the decorator, so the copy needs a root even if no rule reaches `$self`.
  if (!reachesRoot) { reachesRoot = true; visit(grammar.patterns) }

  const toCopy = (include) => {
    if (include === '$self' || include === '$base') return `#${DECORATOR}root`
    if (include.startsWith('#')) return `#${DECORATOR}${include.slice(1)}`
    return include
  }
  const injected = [
    { include: '#ng-inline-template-root' },
    { include: '#ng-inline-styles-root' },
    { include: '#ng-host-root' }
  ]
  const copies = {}
  for (const key of reachable) copies[`${DECORATOR}${key}`] = clean(grammar.repository[key], toCopy)
  if (reachesRoot) copies[`${DECORATOR}root`] = { patterns: clean(grammar.patterns, toCopy) }
  inject(Object.values(copies), () => injected)
  const decorator = copies[`${DECORATOR}decorator`]
  Object.assign(grammar.repository, copies)
  grammar.repository.decorator = decorator

  const tsExternal = (scope, key) => {
    if (scope === 'source.ts' && !key) return `#${DECORATOR}root`
    if (scope === 'source.css.scss' && !key) return SCSS_SCOPE
    // The HTML grammar already starts with interpolation, so `template.ng` adds nothing.
    if (scope === 'template.ng' && !key) return DROP
    if (scope === 'text.html.derivative' && !key) return HTML_SCOPE
    if (scope === 'expression.ng' && !key) return `${HTML_SCOPE}#ng-expr-root`
    return undefined
  }
  merge(grammar, 'vendor/angular/inline-template.json', 'ng-inline-template-', tsExternal)
  merge(grammar, 'vendor/angular/inline-styles.json', 'ng-inline-styles-', tsExternal)
  merge(grammar, 'vendor/angular/host-object-literal.json', 'ng-host-', tsExternal)
  return grammar
}

// ---- source.css: embedded only (inline styles, <style>) ----

export function buildCssGrammar() {
  const css = read('vendor/vscode-css/css.tmLanguage.json')
  const own = (include) => include
  return {
    scopeName: CSS_SCOPE,
    patterns: clean(css.patterns, own),
    repository: Object.fromEntries(Object.entries(css.repository).map(([k, v]) => [k, clean(v, own)]))
  }
}

// ---- source.css.scss: embedded only (inline `styles:`, which Angular marks as SCSS) ----

export function buildScssGrammar() {
  const scss = read('vendor/vscode-scss/scss.tmLanguage.json')
  const include = (value) => {
    if (value.startsWith('#') || value === '$self' || value === '$base') return value
    if (value.startsWith(`${CSS_SCOPE}#`)) return value
    // SassDoc inside `///` comments: the comment keeps its color, the tags stay plain.
    if (value === 'source.sassdoc') return DROP
    throw new Error(`Unknown external include ${value}`)
  }
  return {
    scopeName: SCSS_SCOPE,
    patterns: clean(scss.patterns, include),
    repository: Object.fromEntries(Object.entries(scss.repository).map(([k, v]) => [k, clean(v, include)]))
  }
}

// ---- Language configurations ----

const PAIRS = [
  { open: '{', close: '}' },
  { open: '[', close: ']' },
  { open: '(', close: ')' },
  { open: "'", close: "'" },
  { open: '"', close: '"' }
]

export const HTML_CONFIGURATION = {
  comments: { blockComment: ['<!--', '-->'] },
  brackets: [['<!--', '-->'], ['<', '>'], ['{', '}'], ['(', ')'], ['[', ']']],
  autoClosingPairs: [...PAIRS, { open: '<!--', close: '-->' }],
  surroundingPairs: [...PAIRS, { open: '<', close: '>' }]
}

export const TS_CONFIGURATION = {
  comments: { lineComment: '//', blockComment: ['/*', '*/'] },
  brackets: [['{', '}'], ['[', ']'], ['(', ')']],
  autoClosingPairs: [...PAIRS, { open: '`', close: '`' }, { open: '/**', close: ' */' }],
  surroundingPairs: [...PAIRS, { open: '`', close: '`' }, { open: '<', close: '>' }]
}

export const CSS_CONFIGURATION = {
  comments: { blockComment: ['/*', '*/'] },
  brackets: [['{', '}'], ['[', ']'], ['(', ')']],
  autoClosingPairs: PAIRS,
  surroundingPairs: PAIRS
}

// ---- Outputs ----

const json = (value) => `${JSON.stringify(value, null, 2)}\n`

// The preview plugin: same grammars on file suffixes Orca does not protect, so the colors can be
// checked in a stock Orca while `.component.html` and `.component.ts` stay reserved to its own
// HTML and TypeScript languages.
const PREVIEW_EXTENSIONS = {
  'angular-html': ['.ngpreview'],
  'angular-ts': ['.ngpreview-ts'],
  'angular-css': [],
  'angular-scss': []
}

export function outputs() {
  const files = {
    'syntaxes/angular-html.tmLanguage.json': json(buildHtmlGrammar()),
    'syntaxes/angular-ts.tmLanguage.json': json(buildTsGrammar()),
    'syntaxes/angular-css.tmLanguage.json': json(buildCssGrammar()),
    'syntaxes/angular-scss.tmLanguage.json': json(buildScssGrammar()),
    'syntaxes/language-configuration.json': json(HTML_CONFIGURATION),
    'syntaxes/ts-language-configuration.json': json(TS_CONFIGURATION),
    'syntaxes/css-language-configuration.json': json(CSS_CONFIGURATION)
  }
  const manifest = read('orca-plugin.json')
  const preview = {
    ...manifest,
    id: `${manifest.id}-preview`,
    name: `${manifest.name} (preview)`,
    description:
      'Development preview of Angular Syntax on .ngpreview and .ngpreview-ts files. Not for release.',
    contributes: {
      syntaxes: manifest.contributes.syntaxes.map((s) => ({
        ...s,
        id: `${s.id}-preview`,
        extensions: PREVIEW_EXTENSIONS[s.id]
      })),
      // "Try it" on a syntax opens an empty untitled file; a new file with a template opens the
      // demo instead (Orca's plugin-try-action.ts picks `newFiles` first). Also in the + menu.
      newFiles: [
        {
          id: 'demo-template',
          title: 'Angular template demo',
          extension: '.ngpreview',
          template: 'examples/demo.ngpreview'
        },
        {
          id: 'demo-component',
          title: 'Angular component demo',
          extension: '.ngpreview-ts',
          template: 'examples/demo.ngpreview-ts'
        }
      ]
    }
  }
  delete preview.cover
  const out = { ...files, 'preview/orca-plugin.json': json(preview) }
  for (const [path, content] of Object.entries(files)) out[`preview/${path}`] = content
  out['preview/examples/demo.ngpreview'] = readFileSync(join(root, 'examples/demo.component.html'), 'utf8')
  out['preview/examples/demo.ngpreview-ts'] = readFileSync(join(root, 'examples/demo.component.ts'), 'utf8')
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check')
  let stale = 0
  for (const [path, content] of Object.entries(outputs())) {
    const full = join(root, path)
    let current = null
    try { current = readFileSync(full, 'utf8') } catch {}
    if (current === content) continue
    if (check) { console.error(`out of date: ${path}`); stale += 1; continue }
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content)
    console.log(`wrote ${path}`)
  }
  if (stale) process.exit(1)
}
