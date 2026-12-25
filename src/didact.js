/**
 * Didact - Minimal React-Compatible Fiber Reconciler and Hooks Engine.
 *
 * Features:
 * 1. JSX / createElement & text element normalization
 * 2. Fiber Architecture (parent, child, sibling, alternate)
 * 3. Concurrent Mode with cooperative workLoop scheduler
 * 4. Reconciliation with DOM diffing (PLACEMENT, UPDATE, DELETION)
 * 5. Atomic Commit Phase with subtree-scoped useEffect cleanups
 * 6. Functional Components & useState / useEffect / useRef Hooks
 */

let nextUnitOfWork = null;
let currentRoot = null;
let wipRoot = null;
let deletions = null;
let wipFiber = null;
let hookIndex = null;

const FORBIDDEN_DOM_PROPS = new Set(["__proto__", "constructor", "prototype"]);

const scheduleWork = (callback) => {
  if (typeof requestIdleCallback !== "undefined") {
    requestIdleCallback(callback);
  } else if (typeof setImmediate !== "undefined") {
    setImmediate(() => callback({ timeRemaining: () => 10, didTimeout: false }));
  } else {
    setTimeout(() => callback({ timeRemaining: () => 10, didTimeout: false }), 0);
  }
};

function getDocument() {
  if (typeof document !== "undefined") {
    return document;
  }
  if (typeof globalThis !== "undefined" && globalThis.__didact_document) {
    return globalThis.__didact_document;
  }
  throw new Error("No DOM document found. Set globalThis.__didact_document in headless test environments.");
}

export function createElement(type, props, ...children) {
  return {
    type,
    props: {
      ...(props || {}),
      children: children
        .flat(Infinity)
        .filter((child) => child !== null && child !== undefined && typeof child !== "boolean")
        .map((child) =>
          typeof child === "object" ? child : createTextElement(child)
        ),
    },
  };
}

function createTextElement(text) {
  return {
    type: "TEXT_ELEMENT",
    props: {
      nodeValue: text ?? "",
      children: [],
    },
  };
}

function createDom(fiber) {
  const doc = getDocument();
  const dom =
    fiber.type === "TEXT_ELEMENT"
      ? doc.createTextNode("")
      : doc.createElement(fiber.type);

  updateDom(dom, {}, fiber.props);
  return dom;
}

const isEvent = (key) => key.startsWith("on");
const isProperty = (key) => key !== "children" && !isEvent(key) && !FORBIDDEN_DOM_PROPS.has(key);
const isNew = (prev, next) => (key) => prev[key] !== next[key];
const isGone = (prev, next) => (key) => !(key in next);

function updateDom(dom, prevProps, nextProps) {
  Object.keys(prevProps)
    .filter(isEvent)
    .filter((key) => !(key in nextProps) || isNew(prevProps, nextProps)(key))
    .forEach((name) => {
      const eventType = name.toLowerCase().substring(2);
      if (dom.removeEventListener) {
        dom.removeEventListener(eventType, prevProps[name]);
      }
    });

  Object.keys(prevProps)
    .filter(isProperty)
    .filter(isGone(prevProps, nextProps))
    .forEach((name) => {
      dom[name] = "";
    });

  Object.keys(nextProps)
    .filter(isProperty)
    .filter(isNew(prevProps, nextProps))
    .forEach((name) => {
      dom[name] = nextProps[name];
    });

  Object.keys(nextProps)
    .filter(isEvent)
    .filter(isNew(prevProps, nextProps))
    .forEach((name) => {
      const eventType = name.toLowerCase().substring(2);
      if (dom.addEventListener) {
        dom.addEventListener(eventType, nextProps[name]);
      }
    });
}

function commitRoot() {
  deletions.forEach(commitWork);
  commitWork(wipRoot.child);
  currentRoot = wipRoot;

  runEffects(wipRoot);

  wipRoot = null;
}

function runCleanupsSubtree(fiber, includeSiblings) {
  if (!fiber) return;
  if (fiber.hooks) {
    fiber.hooks.forEach((hook) => {
      if (hook.tag === "effect" && typeof hook.cleanup === "function") {
        try {
          hook.cleanup();
        } catch (e) {
          console.error("Error in useEffect cleanup:", e);
        }
        hook.cleanup = undefined;
      }
    });
  }
  if (fiber.child) {
    runCleanupsSubtree(fiber.child, true);
  }
  if (includeSiblings && fiber.sibling) {
    runCleanupsSubtree(fiber.sibling, true);
  }
}

function runEffects(fiber) {
  if (!fiber) return;

  if (fiber.hooks) {
    fiber.hooks.forEach((hook) => {
      if (hook.tag === "effect" && hook.hasChanged) {
        if (typeof hook.cleanup === "function") {
          try {
            hook.cleanup();
          } catch (e) {
            console.error("Error in useEffect cleanup:", e);
          }
          hook.cleanup = undefined;
        }
        if (typeof hook.callback === "function") {
          const cleanup = hook.callback();
          if (typeof cleanup === "function") {
            hook.cleanup = cleanup;
          }
        }
      }
    });
  }

  runEffects(fiber.child);
  runEffects(fiber.sibling);
}

function commitWork(fiber) {
  if (!fiber) {
    return;
  }

  let domParentFiber = fiber.parent;
  while (domParentFiber && !domParentFiber.dom) {
    domParentFiber = domParentFiber.parent;
  }
  const domParent = domParentFiber ? domParentFiber.dom : null;

  if (fiber.effectTag === "PLACEMENT" && fiber.dom != null && domParent) {
    domParent.appendChild(fiber.dom);
  } else if (fiber.effectTag === "UPDATE" && fiber.dom != null) {
    updateDom(fiber.dom, fiber.alternate.props, fiber.props);
  } else if (fiber.effectTag === "DELETION") {
    runCleanupsSubtree(fiber, false);
    if (domParent) {
      commitDeletionDom(fiber, domParent);
    }
    return;
  }

  commitWork(fiber.child);
  commitWork(fiber.sibling);
}

function commitDeletionDom(fiber, domParent) {
  if (!fiber) return;
  if (fiber.dom) {
    domParent.removeChild(fiber.dom);
  } else {
    let child = fiber.child;
    while (child) {
      commitDeletionDom(child, domParent);
      child = child.sibling;
    }
  }
}

export function render(element, container) {
  if (!container) {
    throw new TypeError("render requires a valid container node");
  }
  wipRoot = {
    dom: container,
    props: {
      children: element == null || typeof element === "boolean" ? [] : [element],
    },
    alternate: currentRoot && currentRoot.dom === container ? currentRoot : null,
  };
  deletions = [];
  nextUnitOfWork = wipRoot;
  scheduleWork(workLoop);
}

function workLoop(deadline) {
  let shouldYield = false;
  while (nextUnitOfWork && !shouldYield) {
    nextUnitOfWork = performUnitOfWork(nextUnitOfWork);
    shouldYield = deadline.timeRemaining() < 1;
  }

  if (!nextUnitOfWork && wipRoot) {
    commitRoot();
  }

  if (nextUnitOfWork) {
    scheduleWork(workLoop);
  }
}

function performUnitOfWork(fiber) {
  const isFunctionComponent = fiber.type instanceof Function;
  if (isFunctionComponent) {
    updateFunctionComponent(fiber);
  } else {
    updateHostComponent(fiber);
  }

  if (fiber.child) {
    return fiber.child;
  }
  let nextFiber = fiber;
  while (nextFiber) {
    if (nextFiber.sibling) {
      return nextFiber.sibling;
    }
    nextFiber = nextFiber.parent;
  }
  return null;
}

function updateFunctionComponent(fiber) {
  wipFiber = fiber;
  hookIndex = 0;
  wipFiber.hooks = [];
  try {
    const rendered = fiber.type(fiber.props);
    const children = (Array.isArray(rendered) ? rendered : [rendered])
      .flat(Infinity)
      .filter((child) => child !== null && child !== undefined && typeof child !== "boolean")
      .map((child) => (typeof child === "object" ? child : createTextElement(child)));
    reconcileChildren(fiber, children);
  } finally {
    wipFiber = null;
  }
}

function assertHookContext(hookName) {
  if (!wipFiber) {
    throw new Error(`${hookName} can only be called inside a function component during render`);
  }
}

export function useState(initial) {
  assertHookContext("useState");
  const oldHook =
    wipFiber.alternate &&
    wipFiber.alternate.hooks &&
    wipFiber.alternate.hooks[hookIndex];

  const hook = {
    state: oldHook ? oldHook.state : (typeof initial === "function" ? initial() : initial),
    queue: [],
  };

  const actions = oldHook ? oldHook.queue : [];
  actions.forEach((action) => {
    hook.state = typeof action === "function" ? action(hook.state) : action;
  });

  const setState = (action) => {
    hook.queue.push(action);
    if (!currentRoot) {
      return;
    }
    wipRoot = {
      dom: currentRoot.dom,
      props: currentRoot.props,
      alternate: currentRoot,
    };
    nextUnitOfWork = wipRoot;
    deletions = [];
    scheduleWork(workLoop);
  };

  wipFiber.hooks.push(hook);
  hookIndex++;
  return [hook.state, setState];
}

export function useEffect(callback, deps) {
  assertHookContext("useEffect");
  const oldHook =
    wipFiber.alternate &&
    wipFiber.alternate.hooks &&
    wipFiber.alternate.hooks[hookIndex];

  const hasChanged = oldHook
    ? !deps ||
      !oldHook.deps ||
      deps.length !== oldHook.deps.length ||
      deps.some((dep, i) => !Object.is(dep, oldHook.deps[i]))
    : true;

  const hook = {
    tag: "effect",
    callback,
    deps,
    cleanup: oldHook ? oldHook.cleanup : undefined,
    hasChanged,
  };

  wipFiber.hooks.push(hook);
  hookIndex++;
}

export function useRef(initialValue) {
  assertHookContext("useRef");
  const oldHook =
    wipFiber.alternate &&
    wipFiber.alternate.hooks &&
    wipFiber.alternate.hooks[hookIndex];

  const hook = {
    tag: "ref",
    ref: oldHook ? oldHook.ref : { current: initialValue },
  };

  wipFiber.hooks.push(hook);
  hookIndex++;
  return hook.ref;
}

function updateHostComponent(fiber) {
  if (!fiber.dom) {
    fiber.dom = createDom(fiber);
  }
  reconcileChildren(fiber, fiber.props.children);
}

function reconcileChildren(parentFiber, elements) {
  let index = 0;
  let oldFiber = parentFiber.alternate && parentFiber.alternate.child;
  let prevSibling = null;

  while (index < elements.length || oldFiber != null) {
    const element = elements[index];
    let newFiber = null;

    const sameType = oldFiber && element && element.type === oldFiber.type;

    if (sameType) {
      newFiber = {
        type: oldFiber.type,
        props: element.props,
        dom: oldFiber.dom,
        parent: parentFiber,
        alternate: oldFiber,
        effectTag: "UPDATE",
      };
    }
    if (element && !sameType) {
      newFiber = {
        type: element.type,
        props: element.props,
        dom: null,
        parent: parentFiber,
        alternate: null,
        effectTag: "PLACEMENT",
      };
    }
    if (oldFiber && !sameType) {
      oldFiber.effectTag = "DELETION";
      deletions.push(oldFiber);
    }

    if (oldFiber) {
      oldFiber = oldFiber.sibling;
    }

    if (newFiber) {
      if (!parentFiber.child) {
        parentFiber.child = newFiber;
      } else if (prevSibling) {
        prevSibling.sibling = newFiber;
      }
      prevSibling = newFiber;
    }

    index++;
  }
}

export default {
  createElement,
  render,
  useState,
  useEffect,
  useRef,
};
