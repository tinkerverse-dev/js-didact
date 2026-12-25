/**
 * Advanced tests for Didact: useEffect (lifecycle, dependencies, cleanups) and useRef.
 */

import test from "node:test";
import assert from "node:assert/strict";
import Didact, { createElement, render, useState, useEffect, useRef } from "../src/didact.js";

// Mock minimal DOM tree for headless Node test environment
class MockNode {
  constructor(type = "element") {
    this.nodeType = type;
    this.childNodes = [];
    this.attributes = {};
    this.listeners = {};
  }

  appendChild(child) {
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  removeChild(child) {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
  }

  addEventListener(type, handler) {
    this.listeners[type] = handler;
  }

  removeEventListener(type) {
    delete this.listeners[type];
  }
}

class MockElement extends MockNode {
  constructor(tagName) {
    super("element");
    this.tagName = tagName.toUpperCase();
  }
}

class MockTextNode extends MockNode {
  constructor(text) {
    super("text");
    this.nodeValue = text;
  }
}

const mockDocument = {
  createElement(tag) {
    return new MockElement(tag);
  },
  createTextNode(text) {
    return new MockTextNode(text);
  },
};

globalThis.__didact_document = mockDocument;

test("useEffect runs after initial mount", async () => {
  const container = new MockElement("div");
  let effectRan = 0;

  function MyComponent() {
    useEffect(() => {
      effectRan++;
    }, []);

    return createElement("div", null, "Hello");
  }

  render(createElement(MyComponent), container);
  await new Promise((r) => setTimeout(r, 50));

  assert.equal(effectRan, 1);
});

test("useEffect dependency check: skips when deps unchanged, runs when deps change", async () => {
  const container = new MockElement("div");
  let effectRunCount = 0;
  let updateStateTrigger = null;

  function Counter() {
    const [count, setCount] = useState(0);
    const [other, setOther] = useState("a");
    updateStateTrigger = { setCount, setOther };

    // Effect only depends on [count]
    useEffect(() => {
      effectRunCount++;
    }, [count]);

    return createElement("div", null, `Count: ${count}`);
  }

  render(createElement(Counter), container);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(effectRunCount, 1);

  // Updating unrelated state 'other' should NOT trigger effect
  updateStateTrigger.setOther("b");
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(effectRunCount, 1);

  // Updating 'count' SHOULD trigger effect
  updateStateTrigger.setCount(1);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(effectRunCount, 2);
});

test("useEffect cleanup runs before re-execution and on component unmount", async () => {
  const container = new MockElement("div");
  let cleanupCount = 0;
  let effectCount = 0;
  let toggleVisibility = null;
  let updateVal = null;

  function Child({ val }) {
    useEffect(() => {
      effectCount++;
      return () => {
        cleanupCount++;
      };
    }, [val]);

    return createElement("span", null, `val: ${val}`);
  }

  function App() {
    const [visible, setVisible] = useState(true);
    const [val, setVal] = useState(1);
    toggleVisibility = setVisible;
    updateVal = setVal;

    return createElement(
      "div",
      null,
      visible ? createElement(Child, { val }) : createElement("p", null, "Hidden")
    );
  }

  render(createElement(App), container);
  await new Promise((r) => setTimeout(r, 50));

  assert.equal(effectCount, 1);
  assert.equal(cleanupCount, 0);

  // Change dependency 'val'
  updateVal(2);
  await new Promise((r) => setTimeout(r, 50));

  assert.equal(effectCount, 2);
  assert.equal(cleanupCount, 1); // Cleaned up first effect

  // Unmount Child component
  toggleVisibility(false);
  await new Promise((r) => setTimeout(r, 50));

  assert.equal(cleanupCount, 2); // Cleaned up second effect on unmount
});

test("useRef persists reference across re-renders and allows mutable current", async () => {
  const container = new MockElement("div");
  let refInstance1 = null;
  let refInstance2 = null;
  let triggerRender = null;

  function RefComponent() {
    const [count, setCount] = useState(0);
    triggerRender = setCount;
    const myRef = useRef(100);

    if (count === 0) {
      refInstance1 = myRef;
      myRef.current = 200;
    } else {
      refInstance2 = myRef;
    }

    return createElement("div", null, `Count: ${count}`);
  }

  render(createElement(RefComponent), container);
  await new Promise((r) => setTimeout(r, 50));

  assert.equal(refInstance1.current, 200);

  // Re-render
  triggerRender(1);
  await new Promise((r) => setTimeout(r, 50));

  assert.strictEqual(refInstance1, refInstance2);
  assert.equal(refInstance2.current, 200);
});


test("deleting a child fiber does not run cleanup of surviving siblings", async () => {
  const container = globalThis.__didact_document.createElement("div");
  let removedCleaned = 0;
  let keptCleaned = 0;

  function Kept() {
    Didact.useEffect(() => () => {
      keptCleaned += 1;
    }, []);
    return Didact.createElement("span", null, "kept");
  }

  function Ephemeral() {
    Didact.useEffect(() => () => {
      removedCleaned += 1;
    }, []);
    return Didact.createElement("em", null, "temp");
  }

  function NullComp() {
    return null;
  }

  Didact.render(
    Didact.createElement("div", null, Didact.createElement(Ephemeral), Didact.createElement(Kept)),
    container
  );
  await new Promise((r) => setTimeout(r, 40));

  Didact.render(
    Didact.createElement("div", null, Didact.createElement(NullComp), Didact.createElement(Kept)),
    container
  );
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(removedCleaned, 1);
  assert.equal(keptCleaned, 0);

  // Also ensure deleting a null-returning function component does not crash
  Didact.render(Didact.createElement("div", null, Didact.createElement(Kept)), container);
  await new Promise((r) => setTimeout(r, 40));
});

test("hooks called outside function component throw clear error and conditional false children omitted", () => {
  assert.throws(() => Didact.useState(0), /only be called inside a function component/);
  assert.throws(() => Didact.useEffect(() => {}, []), /only be called inside a function component/);
  assert.throws(() => Didact.useRef(null), /only be called inside a function component/);
  assert.throws(() => Didact.render(Didact.createElement("div"), null), /valid container/);

  const vnode = Didact.createElement("div", null, false, null, undefined, "visible");
  assert.equal(vnode.props.children.length, 1);
  assert.equal(vnode.props.children[0].props.nodeValue, "visible");
});

test("unmounting an array-returning function component removes all sibling DOM nodes", async () => {
  const container = globalThis.__didact_document.createElement("div");

  function Pair() {
    return [
      Didact.createElement("span", null, "first"),
      Didact.createElement("span", null, "second"),
    ];
  }

  Didact.render(Didact.createElement("div", null, Didact.createElement(Pair)), container);
  await new Promise((r) => setTimeout(r, 40));
  const wrapper = container.childNodes[0];
  assert.equal(wrapper.childNodes.length, 2);

  Didact.render(Didact.createElement("div", null), container);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(wrapper.childNodes.length, 0);
});

test("function component returning primitive string or number renders text node", async () => {
  const container = globalThis.__didact_document.createElement("div");

  function Label() {
    return "plain-text-return";
  }

  Didact.render(Didact.createElement(Label), container);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(container.childNodes.length, 1);
  assert.equal(container.childNodes[0].nodeValue, "plain-text-return");
});
