// Builds the self-contained Angular template grammar from the vendored upstream grammars.
// Orca keeps only scopeName, patterns and repository from a plugin grammar, so the upstream
// Angular injections (injectionSelector) would be dropped. This script merges them into the
// VS Code HTML grammar at the places their selectors target, using only Node built-ins.
//
//   node scripts/build.mjs          writes the generated files
//   node scripts/build.mjs --check  fails if a generated file is out of date

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'))

export const SCOPE = 'text.html.angular'

// Keys Orca's grammar artifact keeps (src/shared/plugins/artifacts/plugin-syntax-artifact.ts).
const RULE_KEYS = [
  'name', 'contentName', 'comment', 'include', 'match', 'begin', 'end', 'while',
  'applyEndPatternLast', 'patterns', 'repository', 'captures', 'beginCaptures',
  'endCaptures', 'whileCaptures'
]

// Angular grammars, each with the prefix its repository keys get in the merged grammar.
const ANGULAR = [
  { file: 'template.json', scope: 'template.ng', prefix: 'ng-interp-' },
  { file: 'template-blocks.json', scope: 'template.blocks.ng', prefix: 'ng-block-' },
  { file: 'template-tag.json', scope: 'template.tag.ng', prefix: 'ng-tag-' },
  { file: 'let-declaration.json', scope: 'template.let.ng', prefix: 'ng-let-' },
  { file: 'expression.json', scope: 'expression.ng', prefix: 'ng-expr-' }
]
const PREFIX_BY_SCOPE = new Map(ANGULAR.map((g) => [g.scope, g.prefix]))
const HTML_SCOPES = new Set(['text.html', 'text.html.basic', 'text.html.derivative'])

const DROP = Symbol('drop')

function clean(rule, rewriteInclude) {
  if (Array.isArray(rule)) {
    return rule.map((r) => clean(r, rewriteInclude)).filter((r) => r !== DROP)
  }
  if (rule.include && rewriteInclude(rule.include) === DROP) return DROP
  const out = {}
  for (const key of RULE_KEYS) {
    if (!(key in rule)) continue
    const value = rule[key]
    if (key === 'include') out.include = rewriteInclude(value)
    else if (key === 'patterns') out.patterns = clean(value, rewriteInclude)
    else if (['repository', 'captures', 'beginCaptures', 'endCaptures', 'whileCaptures'].includes(key)) {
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

// Rewrites an include found in the Angular grammar `own` (prefix) to the merged repository.
function angularInclude(ownPrefix, ownRepository) {
  return (include) => {
    if (include === '$self') return `#${ownPrefix}root`
    if (include === '$base') return '$self'
    if (include.startsWith('#')) {
      if (!Object.hasOwn(ownRepository, include.slice(1))) {
        DROPPED_INCLUDES.add(`${ownPrefix}${include.slice(1)}`)
        return DROP
      }
      return `#${ownPrefix}${include.slice(1)}`
    }
    const [scope, key] = include.split('#')
    if (HTML_SCOPES.has(scope) && !key) return '$self'
    const prefix = PREFIX_BY_SCOPE.get(scope)
    if (!prefix) throw new Error(`Unknown external include ${include}`)
    return `#${prefix}${key ?? 'root'}`
  }
}

// HTML: its own name is replaced; embedded CSS and JavaScript stay external (plain in Orca).
function htmlInclude(include) {
  if (include === 'text.html.basic') return '$self'
  if (include.startsWith('#') || include === '$self' || include === '$base') return include
  if (include === 'source.css' || include === 'source.js') return include
  throw new Error(`Unknown external include ${include}`)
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

export function buildGrammar() {
  const html = read('vendor/vscode-html/html.tmLanguage.json')
  const grammar = {
    scopeName: SCOPE,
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

  for (const { file, prefix } of ANGULAR) {
    const source = read(`vendor/angular/${file}`)
    const rewrite = angularInclude(prefix, source.repository ?? {})
    grammar.repository[`${prefix}root`] = { patterns: clean(source.patterns, rewrite) }
    for (const [key, rule] of Object.entries(source.repository ?? {})) {
      grammar.repository[`${prefix}${key}`] = clean(rule, rewrite)
    }
  }
  return grammar
}

export const CONFIGURATION = {
  comments: { blockComment: ['<!--', '-->'] },
  brackets: [['<!--', '-->'], ['<', '>'], ['{', '}'], ['(', ')'], ['[', ']']],
  autoClosingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: "'", close: "'" },
    { open: '"', close: '"' },
    { open: '<!--', close: '-->' }
  ],
  surroundingPairs: [
    { open: "'", close: "'" },
    { open: '"', close: '"' },
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '<', close: '>' }
  ]
}

export function outputs() {
  const grammar = `${JSON.stringify(buildGrammar(), null, 2)}\n`
  const configuration = `${JSON.stringify(CONFIGURATION, null, 2)}\n`
  const manifest = read('orca-plugin.json')
  // The preview plugin: same grammar on a file suffix Orca does not protect, so the colors can
  // be checked in a stock Orca while `.component.html` stays reserved to its HTML language.
  const preview = {
    ...manifest,
    id: `${manifest.id}-preview`,
    name: `${manifest.name} (preview)`,
    description: 'Development preview of Angular Syntax on .ngpreview files. Not for release.',
    contributes: {
      syntaxes: manifest.contributes.syntaxes.map((s) => ({
        ...s,
        id: `${s.id}-preview`,
        extensions: ['.ngpreview']
      }))
    }
  }
  delete preview.cover
  return {
    'syntaxes/angular-html.tmLanguage.json': grammar,
    'syntaxes/language-configuration.json': configuration,
    'preview/orca-plugin.json': `${JSON.stringify(preview, null, 2)}\n`,
    'preview/syntaxes/angular-html.tmLanguage.json': grammar,
    'preview/syntaxes/language-configuration.json': configuration,
    'preview/examples/demo.ngpreview': readFileSync(join(root, 'examples/demo.component.html'), 'utf8')
  }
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
