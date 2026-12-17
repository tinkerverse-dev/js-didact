/**
 * Didact - Build Your Own React from Scratch.
 * 
 * Features:
 * 1. JSX / createElement & text element normalization
 * 2. Fiber Architecture (parent, child, sibling, alternate)
 * 3. Concurrent Mode with cooperative workLoop scheduler
 * 4. Reconciliation with DOM diffing (PLACEMENT, UPDATE, DELETION)
 * 5. Atomic Commit Phase
 * 6. Functional Components & useState Hook
 */

// Global reconciliation & fiber state
let nextUnitOfWork = null;
let currentRoot = null;
let wipRoot = null;
let deletions = null;
let wipFiber = null;
let hookIndex = null;

// Environment-safe scheduler
const scheduleWork = (callback) => {
  if (typeof requestIdleCallback !== "undefined") {
    requestIdleCallback(callback);
  } else if (typeof setImmediate !== "undefined") {
    setImmediate(() => callback({ timeRemaining: () => 10, didTimeout: false }));
  } else {
    setTimeout(() => callback({ timeRemaining: () => 10, didTimeout: false }), 0);
  }
};

// Safe DOM document accessor (supports both browser window.document and Node test environments)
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
      children: children.flat().map((child) =>
        typeof child === "object" && child !== null ? child : createTextElement(child)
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
const isProperty = (key) => key !== "children" && !isEvent(key);
const isNew = (prev, next) => (key) => prev[key] !== next[key];
const isGone = (prev, next) => (key) => !(key in next);

function updateDom(dom, prevProps, nextProps) {
  // Remove old or changed event listeners
  Object.keys(prevProps)
    .filter(isEvent)
    .filter((key) => !(key in nextProps) || isNew(prevProps, nextProps)(key))
    .forEach((name) => {
      const eventType = name.toLowerCase().substring(2);
      if (dom.removeEventListener) {
        dom.removeEventListener(eventType, prevProps[name]);
      }
    });

  // Remove deleted properties
  Object.keys(prevProps)
    .filter(isProperty)
    .filter(isGone(prevProps, nextProps))
    .forEach((name) => {
      dom[name] = "";
    });

  // Set new or changed properties
  Object.keys(nextProps)
    .filter(isProperty)
    .filter(isNew(prevProps, nextProps))
    .forEach((name) => {
      dom[name] = nextProps[name];
    });

  // Add new event listeners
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
  
  // Run passive effects after DOM commit
  runEffects(wipRoot);

  wipRoot = null;
}

function runCleanups(fiber) {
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
  if (fiber.child) runCleanups(fiber.child);
  if (fiber.sibling) runCleanups(fiber.sibling);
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

  // Find parent with a real DOM node (stepping over functional components)
  let domParentFiber = fiber.parent;
  while (!domParentFiber.dom) {
    domParentFiber = domParentFiber.parent;
  }
  const domParent = domParentFiber.dom;

  if (fiber.effectTag === "PLACEMENT" && fiber.dom != null) {
    domParent.appendChild(fiber.dom);
  } else if (fiber.effectTag === "UPDATE" && fiber.dom != null) {
    updateDom(fiber.dom, fiber.alternate.props, fiber.props);
  } else if (fiber.effectTag === "DELETION") {
    commitDeletion(fiber, domParent);
    return;
  }

  commitWork(fiber.child);
  commitWork(fiber.sibling);
}

function commitDeletion(fiber, domParent) {
  runCleanups(fiber);
  if (fiber.dom) {
    domParent.removeChild(fiber.dom);
  } else {
    // Traverse down functional component until a DOM node is found
    commitDeletion(fiber.child, domParent);
  }
}

export function render(element, container) {
  wipRoot = {
    dom: container,
    props: {
      children: [element],
    },
    alternate: currentRoot,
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

  // Return next unit of work (Child -> Sibling -> Uncle)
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
  const children = [fiber.type(fiber.props)];
  reconcileChildren(fiber, children.flat());
}

export function useState(initial) {
  const oldHook =
    wipFiber.alternate &&
    wipFiber.alternate.hooks &&
    wipFiber.alternate.hooks[hookIndex];

  const hook = {
    state: oldHook ? oldHook.state : initial,
    queue: [],
  };

  const actions = oldHook ? oldHook.queue : [];
  actions.forEach((action) => {
    hook.state = typeof action === "function" ? action(hook.state) : action;
  });

  const setState = (action) => {
    hook.queue.push(action);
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
  const oldHook =
    wipFiber.alternate &&
    wipFiber.alternate.hooks &&
    wipFiber.alternate.hooks[hookIndex];

  const hasChanged = oldHook
    ? !deps || !oldHook.deps || deps.some((dep, i) => !Object.is(dep, oldHook.deps[i]))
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

function reconcileChildren(wipFiber, elements) {
  let index = 0;
  let oldFiber = wipFiber.alternate && wipFiber.alternate.child;
  let prevSibling = null;

  while (index < elements.length || oldFiber != null) {
    const element = elements[index];
    let newFiber = null;

    const sameType = oldFiber && element && element.type === oldFiber.type;

    if (sameType) {
      // Update the node with new props
      newFiber = {
        type: oldFiber.type,
        props: element.props,
        dom: oldFiber.dom,
        parent: wipFiber,
        alternate: oldFiber,
        effectTag: "UPDATE",
      };
    }
    if (element && !sameType) {
      // Add this new node
      newFiber = {
        type: element.type,
        props: element.props,
        dom: null,
        parent: wipFiber,
        alternate: null,
        effectTag: "PLACEMENT",
      };
    }
    if (oldFiber && !sameType) {
      // Delete the oldFiber's node
      oldFiber.effectTag = "DELETION";
      deletions.push(oldFiber);
    }

    if (oldFiber) {
      oldFiber = oldFiber.sibling;
    }

    if (index === 0) {
      wipFiber.child = newFiber;
    } else if (element && prevSibling) {
      prevSibling.sibling = newFiber;
    }

    prevSibling = newFiber;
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

