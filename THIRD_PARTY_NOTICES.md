# Third-party notices

`syntaxes/angular-html.tmLanguage.json` (and its copy in `preview/`) is generated from:

## Angular Language Service grammars

- Source: https://github.com/angular/vscode-ng-language-service/tree/64b23febe62342ed155b170dc1f7ae5b31a2a141/syntaxes
- Files: `template.json`, `template-blocks.json`, `template-tag.json`, `let-declaration.json`, `expression.json`
- License: MIT, Copyright (c) 2014-2016 Google, Inc. Full text: `vendor/angular/LICENSE`.
- Changes: repository keys prefixed and includes rewritten to merge them into one grammar;
  two includes to missing keys removed; keys Orca does not read removed.

## Visual Studio Code HTML grammar

- Source: https://github.com/microsoft/vscode/blob/45324363153075dab0482312ae24d8c068d81e4f/extensions/html/syntaxes/html.tmLanguage.json
  (itself converted from textmate/html.tmbundle)
- License: MIT, Copyright (c) Microsoft Corporation. Full text: `vendor/vscode-html/LICENSE`.
- Changes: scope renamed to `text.html.angular`; Angular patterns added at the front of its
  contexts; its own `injections` block (illegal `<` marking) removed, as Orca drops it.
