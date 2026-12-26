# js-didact

[![CI](https://github.com/tinkerverse-dev/js-didact/actions/workflows/ci.yml/badge.svg)](https://github.com/tinkerverse-dev/js-didact/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A React-compatible Fiber reconciler and Hooks runtime written in pure JavaScript ES modules with zero external dependencies.

Rendering decomposes UI trees into Fiber nodes linked by `child`, `sibling`, `parent`, and `alternate` pointers, schedules work cooperatively inside a time-sliced work loop, reconciles element trees into `PLACEMENT`, `UPDATE`, and `DELETION` effects, supports `useState`, `useEffect` (with subtree-scoped cleanups), and `useRef`, and commits DOM mutations atomically.

## Architecture

```text
createElement(type, props, ...children)  [filters null/undefined/boolean]
   |
   v
render(element, container)  --> queues wipRoot on cooperative scheduleWork()
   |
   v
workLoop(deadline)          --> performUnitOfWork() -> Function / Host Fibers
   |                             reconcileChildren() builds PLACEMENT / UPDATE / DELETION
   v
commitRoot()                --> atomic DOM mutations + subtree-scoped cleanups
   |                             -> post-commit runEffects()
   `--> Hooks (useState / useEffect / useRef) stored per fiber.hooks[]
```

```text
src/
`-- didact.js               # createElement, cooperative work loop, reconciler, hooks, commit phase
tests/
|-- didact.test.js          # Core VNode creation, mounting, and useState reconciliation tests
`-- didact_advanced.test.js # Effects, sibling-safe cleanups, refs, null components, hook guards
examples/
`-- index.html              # Standalone interactive browser example
```

## Quick Start

Run the Node.js test suite (zero npm packages required):

```bash
npm test
```

Sample output:

```text
# tests 11
# pass 11
# fail 0
```

## Programmatic Usage

```js
import Didact, { createElement, render, useState } from "./src/didact.js";

function Counter() {
  const [count, setCount] = useState(0);
  return createElement("button", { onClick: () => setCount((c) => c + 1) }, `Count: ${count}`);
}

render(createElement(Counter), document.getElementById("root"));
```

## Design Trade-Offs and Scope

- **Environment-agnostic DOM bridge**: Works in browsers via global `document` and in headless Node tests via `globalThis.__didact_document`, falling back from `requestIdleCallback` to `setImmediate`/`setTimeout`.
- **Subtree-scoped effect cleanup**: Deleting a fiber runs cleanups only across the deleted fiber and its descendants, preventing sibling effects from being torn down prematurely.
- **Direct DOM event listeners**: Event handlers (`onClick`, `onInput`) attach directly to DOM nodes rather than implementing React's delegated SyntheticEvent pool.
- **Positional child diffing**: `reconcileChildren` matches siblings by index and element `type`; `key`-based list reordering, portals, and error boundaries are outside scope.

## License

MIT License. See [LICENSE](LICENSE).
