# js-didact

A React-compatible Fiber reconciler and Hooks runtime written in pure ES modules with zero external dependencies.

Rendering breaks UI updates into small fiber units of work, reconciles elements against the previous fiber tree via `alternate` links, supports function components with stateful `useState` and cleanup `useEffect` hooks, and commits DOM mutations in one atomic phase.

## Architecture

```text
src/
`-- didact.js            # createElement, work loop, Fiber reconciliation, hooks, commit phase
tests/
|-- didact.test.js       # Core reconciliation, DOM diffing, and re-render tests
`-- didact_advanced.test.js # Error handling, useEffect cleanup, and nested function components
examples/
`-- index.html           # Standalone interactive browser example
```

## Quick Start

```bash
npm test
```

Running `npm test` executes `node --test tests/*.test.js` across both the core and advanced suites (7 test cases). To view `examples/index.html`, serve the directory over any static HTTP server in a browser.

## Scope Boundaries

Synthetic browser events and full CSS-in-JS systems are intentionally omitted; event handlers attach directly onto DOM properties during the commit phase.

## License

MIT License. See [LICENSE](LICENSE).
