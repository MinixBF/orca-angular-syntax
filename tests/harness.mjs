// Tokenizes text the way Orca's plugin grammar worker does: a TextMate registry that knows only
// this plugin's grammars (any other scope resolves to nothing) on the Oniguruma engine.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { INITIAL, Registry } from '@shikijs/vscode-textmate'
import oniguruma from 'vscode-oniguruma'

const require = createRequire(import.meta.url)
const root = new URL('..', import.meta.url)

export const grammarJson = JSON.parse(
  readFileSync(new URL('syntaxes/angular-html.tmLanguage.json', root), 'utf8')
)

let grammarPromise
export function loadGrammar() {
  grammarPromise ??= (async () => {
    const wasm = readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'))
    await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength))
    const registry = new Registry({
      onigLib: {
        createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
        createOnigString: (text) => new oniguruma.OnigString(text)
      },
      // Like Orca: synchronous, and null for any scope outside the plugin.
      loadGrammar: (scope) => (scope === grammarJson.scopeName ? grammarJson : null)
    })
    return registry.loadGrammar(grammarJson.scopeName)
  })()
  return grammarPromise
}

/** Tokens of a document as { line, text, scopes } with the innermost scope last. */
export async function tokenize(text) {
  const grammar = await loadGrammar()
  let stack = INITIAL
  const tokens = []
  text.split('\n').forEach((line, index) => {
    // Orca's limits (textmate-core.ts): 50 ms per line, retried while the grammar compiles its
    // regexes (up to 10 attempts on a cold grammar), lines over 1,000 characters stay plain.
    if (line.length > 1000) throw new Error(`line ${index + 1} is over 1,000 characters`)
    let result = grammar.tokenizeLine(line, stack, 50)
    for (let attempt = 1; result.stoppedEarly && attempt < 10; attempt += 1) {
      result = grammar.tokenizeLine(line, stack, 50)
    }
    if (result.stoppedEarly) throw new Error(`line ${index + 1} exceeded the time limit`)
    for (const token of result.tokens) {
      tokens.push({
        line: index + 1,
        text: line.slice(token.startIndex, token.endIndex),
        scopes: token.scopes
      })
    }
    stack = result.ruleStack
  })
  return tokens
}

/** Scopes of the first token whose text is exactly `text` (after `from` tokens). */
export function scopesOf(tokens, text, nth = 0) {
  const found = tokens.filter((t) => t.text === text)[nth]
  if (!found) throw new Error(`no token "${text}" (#${nth})`)
  return found.scopes
}
