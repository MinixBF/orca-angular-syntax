# Third-party notices

The grammars in `syntaxes/` (and their copies in `preview/`) are generated from the grammars
below by `scripts/build.mjs`. Changes common to all: keys Orca does not read removed, repository
keys prefixed and includes rewritten to merge grammars, scopes renamed where noted.

## Angular Language Service grammars

- Source: https://github.com/angular/vscode-ng-language-service/tree/64b23febe62342ed155b170dc1f7ae5b31a2a141/syntaxes
- Files: `template.json`, `template-blocks.json`, `template-tag.json`, `let-declaration.json`,
  `expression.json`, `inline-template.json`, `inline-styles.json`, `host-object-literal.json`,
  and the test files in `vendor/angular/test-data/` (used by the tests, not shipped in the grammars).
- License: MIT, Copyright (c) 2014-2016 Google, Inc. Full text: `vendor/angular/LICENSE`.
- Changes: merged into the host grammars at the places their injection selectors target; two
  includes to missing keys removed.

## Visual Studio Code grammars

License for all four: MIT, Copyright (c) Microsoft Corporation. Full text in each
`vendor/vscode-*/LICENSE`. Each was itself converted from an upstream project, whose license is
kept next to it:

- **HTML**: https://github.com/microsoft/vscode/blob/45324363153075dab0482312ae24d8c068d81e4f/extensions/html/syntaxes/html.tmLanguage.json,
  from textmate/html.tmbundle (TextMate bundle license, `vendor/vscode-html/LICENSE.html-tmbundle`).
  Scope renamed to `text.html.angular`; Angular patterns added; its `injections` block (illegal
  `<` marking) removed, as Orca drops it.
- **TypeScript**: https://github.com/microsoft/vscode/blob/210541906e5a96ab39f9c753f921b1bd35f4138b/extensions/typescript-basics/syntaxes/TypeScript.tmLanguage.json,
  from microsoft/TypeScript-TmLanguage (MIT, `vendor/vscode-typescript/LICENSE.TypeScript-TmLanguage`).
  Rules reachable from a decorator copied with the Angular decorator patterns added.
- **CSS**: https://github.com/microsoft/vscode/blob/af600487b1e94374d9f48f57cbf2cad24656b07f/extensions/css/syntaxes/css.tmLanguage.json,
  from microsoft/vscode-css (MIT, `vendor/vscode-css/LICENSE.vscode-css`).
- **SCSS**: https://github.com/microsoft/vscode/blob/cf8d61ebd2f022f4ce8280171f0360d1fe0a206d/extensions/scss/syntaxes/scss.tmLanguage.json,
  from atom/language-sass (MIT, `vendor/vscode-scss/LICENSE.language-sass`). The SassDoc include
  removed.
