# Coding standards — v2-blog

Judgement calls a change is reviewed against (for example by `/mattpocock-skills:code-review`). Tooling, commands and architecture live in [CLAUDE.md](./CLAUDE.md); terms in [GLOSSARY.md](../GLOSSARY.md). Where a rule can be checked mechanically, a linter in `npm run check` checks it, and the rule says so.

## CSS

- No raw sizes or magic numbers. Add or reuse a named token in `src/assets/styles/config-theme.css` (mirrored in `shadow-config.css` when shadow components need it), or use the Tailwind scale (`--spacing`, `--text-*`, `--container-*`).
- Tests read the token instead of hardcoding its number.
- **Enforced:** stylelint's `declaration-property-unit-disallowed-list` rejects `px` / `rem` in `font-size`. Exempt in `.stylelintrc.json`: `config-theme.css` (where the tokens are defined), `default.css` (inline pre-paint CSS, its `var()` fallbacks need literals), and the books shell's `terminal.css` / `books-terminal-deferred.css` (outside the token system; pre-existing debt).

## Comments

- Every new function, helper method and internal callback gets a short, direct doc comment that explains why the code does what it does, not how.
- Add an inline comment only where the code is not clear on its own. Never write tautological comments.
- Comments must be true: the names, selectors, files and numbers a comment mentions exist and match.
- When a value is copied across files, the comment names the source, and a test keeps the copies in sync.

## Content

- Names, taglines, places and dates live in `src/_data/` or markdown, not in templates or components.

## Vocabulary

- Use [GLOSSARY.md](../GLOSSARY.md) terms in code, comments and test names (for example **Terminal** and **Summon**, never "console").

## Components

- Behaviour-only elements (`book-pages`, `menu-flower`) extend `HTMLElement`: the server renders their markup, and the element only adds behaviour.
- Custom element setup is idempotent because `disconnectedCallback` mirrors it, not because of a re-entry guard in `connectedCallback`.
- Replacing a component removes the old one (code, styles, tests, docs) in the same change.

## Tests

- No registration-only tests: a test whose only assertion is `customElements.get(...)` adds nothing. Import the component for its side effect instead.
- Tests must be able to fail: don't assert a value that the CSS or template fixes by construction.

## Minimum quality bar

- Separate logic, state and rendering.
- One source of truth for component state.
- Guard async work against disconnected or stale UI.
- No duplicate listeners or DOM insertion; setup paths are idempotent.
- No theme or style flashes; protect the critical rendering path.
- Disciplined DOM reads and writes (no layout thrashing).
- CSP-safe and XSS-safe patterns.
- Semantic HTML, ARIA state and focus kept aligned.
- Always clean up listeners, timers, observers and async side effects.
