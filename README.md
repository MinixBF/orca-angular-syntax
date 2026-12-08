# Angular Syntax for Orca

Angular template highlighting for `*.component.html` files in Orca 1.4.246 or newer:
control flow blocks (`@if`, `@for`, `@switch`, `@defer`, `@let`), `{{ }}` interpolation,
property, event and two-way bindings, structural directives (`*ngIf`) and pipes.

Highlighting only: no completions, diagnostics or language service. The plugin uses the `data`
execution profile, requests no capabilities and runs no code.

> **Current Orca limitation.** Orca keeps its own HTML language for every file it opens as HTML,
> so a plugin cannot color `.component.html` yet (`canPluginSyntaxReplaceCoreLanguage`,
> stablyai/orca#36468). Until Orca lets a more specific suffix win, use the preview plugin below
> to see the colors. Upstream request: _issue link to come_.

## Try it (preview)

`preview/` is a second plugin with the same grammar on the `.ngpreview` suffix, which Orca does
not protect. With Orca running:

```sh
cd preview
orca plugin dev watch .
```

Then open `preview/examples/demo.ngpreview` in Orca. Ctrl-C unloads it.

## Install (once Orca allows it)

**Settings → Plugins → Add → Git URL**: `https://github.com/MinixBF/orca-angular-syntax`.

## Coverage

| Angular | Example |
| --- | --- |
| Control flow | `@if (x) { } @else { }`, `@for (i of items; track i.id) { } @empty { }`, `@switch`, `@case`, `@defer (on viewport) { } @placeholder { }` |
| Local variables | `@let total = items().length;` |
| Bindings | `[value]`, `[class.active]`, `[attr.aria-label]`, `[style.width.px]`, `(click)`, `[(ngModel)]`, `*ngIf`, `*ngFor` |
| Expressions | functions, properties, operators, `?.`, `??`, strings, numbers, pipes with arguments |
| Interpolation | `{{ }}` in text and in attribute values |
| HTML | the full VS Code HTML grammar, custom elements such as `<app-row>` included |

Not covered: inline `template:` strings in `.component.ts` (Orca protects TypeScript too), CSS and
JavaScript inside `<style>`/`<script>` (left plain: Orca resolves no grammar outside the plugin),
template references (`#ref`) are colored as plain attributes, as in VS Code.

## How the grammar is built

Orca keeps only `scopeName`, `patterns` and `repository` from a plugin grammar, so Angular's
upstream grammars, which are injections, cannot be shipped as they are. `scripts/build.mjs`
merges them into the VS Code HTML grammar at the places their injection selectors target:

- `{{ }}` interpolation (`L:text.html -comment`): at the front of every HTML context except comments.
- Bindings (`L:text.html#meta.tag`): at the front of every start and end tag context.
- Blocks and `@let` (`... -meta.tag -source.css -source.js`): at the top level, and in block bodies
  through `$self`.

Two upstream includes that point to missing repository keys (`#decorator`,
`#support-function-call-identifiers` in `expression.json`) are dropped: VS Code ignores them,
Orca refuses a grammar with an unresolved include. Do not edit `syntaxes/` or `preview/` by
hand; edit the build script or the vendored sources and rebuild.

Sources, pinned in `vendor/`:

- Angular grammars: angular/vscode-ng-language-service `syntaxes/` at
  `64b23febe62342ed155b170dc1f7ae5b31a2a141` (MIT).
- HTML grammar: microsoft/vscode `extensions/html/syntaxes/html.tmLanguage.json` at
  `45324363153075dab0482312ae24d8c068d81e4f` (MIT).

## Development

Node 22 or newer.

```sh
npm install          # dev only: the TextMate engine and Oniguruma, same as Orca's
npm run build        # regenerate syntaxes/ and preview/
npm test             # generated files up to date + Orca limits + real tokenization tests
orca plugin validate . --json
node scripts/dump.mjs examples/demo.component.html   # tokens and scopes, by eye
```

The tests tokenize with `@shikijs/vscode-textmate` and `vscode-oniguruma`, the engine Orca's
plugin grammar worker uses, under Orca's per-line limits (1,000 characters, 50 ms).

## License

MIT. Third-party grammars: see `THIRD_PARTY_NOTICES.md`.
