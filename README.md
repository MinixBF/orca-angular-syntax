# Angular Syntax for Orca

Angular highlighting in Orca 1.4.246 or newer, with the same grammars as the official Angular
extension for VS Code (angular/vscode-ng-language-service):

- **Templates** (`*.component.html`): control flow blocks (`@if`, `@for`, `@switch`, `@defer`,
  `@let`), `{{ }}` interpolation, property, event and two-way bindings, structural directives
  (`*ngIf`), pipes, and CSS/JavaScript in `<style>`/`<script>`.
- **Components and directives** (`*.component.ts`, `*.directive.ts`): full TypeScript, plus
  inline `template:` (everything above), inline `styles:` (SCSS) and `host:` bindings.

Highlighting only: no completions, diagnostics or language service (those come from Angular's
language server, which an Orca plugin cannot run). The plugin uses the `data` execution
profile, requests no capabilities and runs no code.

> **Current Orca limitation.** Orca keeps its own HTML and TypeScript languages for every file it
> opens as HTML or TypeScript, so a plugin cannot color `.component.html` or `.component.ts` yet
> (`canPluginSyntaxReplaceCoreLanguage`, stablyai/orca#36468). Until Orca lets a more specific
> suffix win, use the preview plugin below to see the colors. Upstream request: _issue link to come_.

## Try it (preview)

`preview/` is a second plugin with the same grammars on suffixes Orca does not protect:
`.ngpreview` (template) and `.ngpreview-ts` (component). With Orca running:

```sh
cd preview
orca plugin dev watch .
```

Then click **Create** next to *Angular template example* or *Angular component example* on the
plugin page (also in the + menu), or open any `.ngpreview` / `.ngpreview-ts` file. Ctrl-C unloads
it. The released plugin has no example entries, so nothing is added to your + menu.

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
| Inline template | `` template: `...` `` (also `'...'`, `"..."`, parenthesized) in `@Component` |
| Inline styles | `` styles: `...` `` and `styles: ['...']`, as SCSS |
| Host bindings | `host: { '(click)': 'toggle()', '[class.on]': 'on', role: 'button' }` |

The result is checked against Angular's own grammar tests (`vendor/angular/test-data`): every
Angular scope their snapshots expect is produced, in all eight test files. One known difference:
their snapshot colors a `template:` key inside a `//` comment because their test runs without a
real TypeScript grammar; VS Code and this plugin leave it a comment.

`template:` keys outside a decorator stay ordinary TypeScript strings. As in VS Code, a host
binding is recognized only at the start of its entry, so write one per line.

## How the grammars are built

Orca keeps only `scopeName`, `patterns` and `repository` from a plugin grammar and resolves
includes only between the plugin's own syntaxes, so Angular's grammars, which are injections,
cannot be shipped as they are. `scripts/build.mjs` merges them into VS Code's grammars at the
places their injection selectors target:

- `{{ }}` interpolation (`L:text.html -comment`): at the front of every HTML context except comments.
- Bindings (`L:text.html#meta.tag`): at the front of every start and end tag context.
- Blocks and `@let` (`... -meta.tag -source.css -source.js`): at the top level, and in block bodies
  through `$self`.
- Inline template, styles and host (`L:meta.decorator.ts -comment`): TypeScript's rules are shared
  with code outside decorators, so the rules a decorator reaches are copied and only the copies
  get the injection.

Two syntaxes ship: `angular-html` (`text.html.angular`) and `angular-ts` (`source.ts`). The CSS
and SCSS grammars are merged into them (`css-` and `scss-` keys) rather than shipped as syntaxes
of their own, which Orca would list on the plugin page with no file to open. SassDoc tags in
`///` comments are not colored (the comment is).

Two upstream includes that point to missing repository keys (`#decorator`,
`#support-function-call-identifiers` in `expression.json`) are dropped: VS Code ignores them,
Orca refuses a grammar with an unresolved include. Do not edit `syntaxes/` or `preview/` by
hand; edit the build script or the vendored sources and rebuild.

Sources, pinned in `vendor/`:

| Grammar | Repository and path | Commit |
| --- | --- | --- |
| Angular (8 grammars + tests) | angular/vscode-ng-language-service `syntaxes/` | `64b23febe62342ed155b170dc1f7ae5b31a2a141` |
| HTML | microsoft/vscode `extensions/html/syntaxes/html.tmLanguage.json` | `45324363153075dab0482312ae24d8c068d81e4f` |
| TypeScript | microsoft/vscode `extensions/typescript-basics/syntaxes/TypeScript.tmLanguage.json` | `210541906e5a96ab39f9c753f921b1bd35f4138b` |
| CSS | microsoft/vscode `extensions/css/syntaxes/css.tmLanguage.json` | `af600487b1e94374d9f48f57cbf2cad24656b07f` |
| SCSS | microsoft/vscode `extensions/scss/syntaxes/scss.tmLanguage.json` | `cf8d61ebd2f022f4ce8280171f0360d1fe0a206d` |

## Development

Node 22 or newer.

```sh
npm install          # dev only: the TextMate engine and Oniguruma, same as Orca's
npm run build        # regenerate syntaxes/ and preview/
npm test             # generated files up to date + Orca limits + upstream tests + real tokenization
orca plugin validate . --json
node tests/upstream.mjs                              # upstream test report, file by file
node scripts/dump.mjs examples/demo.component.ts     # tokens and scopes, by eye
node scripts/render.mjs examples/demo.component.ts > demo.html   # colored preview
```

The tests tokenize with `@shikijs/vscode-textmate` and `vscode-oniguruma`, the engine Orca's
plugin grammar worker uses, with only the plugin's grammars and under Orca's per-line limits
(1,000 characters, 50 ms).

## License

MIT. Third-party grammars: see `THIRD_PARTY_NOTICES.md`.
