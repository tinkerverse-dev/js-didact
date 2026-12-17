/**
 * Automated tests for Didact frontend framework using native Node.js test runner.
 */

import test from "node:test";
import assert from "node:assert/strict";
import Didact, { createElement, render, useState } from "../src/didact.js";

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

test("createElement creates standard VNode objects", () => {
  const vnode = createElement(
    "div",
    { id: "app", className: "container" },
    createElement("h1", null, "Hello Didact"),
    createElement("p", null, "Subtext")
  );

  assert.equal(vnode.type, "div");
  assert.equal(vnode.props.id, "app");
  assert.equal(vnode.props.className, "container");
  assert.equal(vnode.props.children.length, 2);

  const h1 = vnode.props.children[0];
  assert.equal(h1.type, "h1");
  assert.equal(h1.props.children[0].type, "TEXT_ELEMENT");
  assert.equal(h1.props.children[0].props.nodeValue, "Hello Didact");
});

test("render mounts DOM nodes and attributes", async () => {
  const container = new MockElement("div");
  const element = createElement(
    "section",
    { id: "hero", title: "Hero Section" },
    createElement("span", null, "Welcome")
  );

  render(element, container);

  // Wait for cooperative workLoop commit
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert.equal(container.childNodes.length, 1);
  const section = container.childNodes[0];
  assert.equal(section.tagName, "SECTION");
  assert.equal(section.id, "hero");
  assert.equal(section.title, "Hero Section");
  assert.equal(section.childNodes.length, 1);
  const span = section.childNodes[0];
  assert.equal(span.tagName, "SPAN");
  assert.equal(span.childNodes[0].nodeValue, "Welcome");
});

test("functional components and useState hook trigger reconciliation", async () => {
  const container = new MockElement("div");
  let externalSetCount = null;

  function Counter() {
    const [count, setCount] = useState(0);
    externalSetCount = setCount;
    return createElement(
      "div",
      { className: "counter" },
      createElement("span", null, `Count: ${count}`)
    );
  }

  render(createElement(Counter), container);
  await new Promise((resolve) => setTimeout(resolve, 50));

  const countSpan = container.childNodes[0].childNodes[0];
  assert.equal(countSpan.childNodes[0].nodeValue, "Count: 0");

  // Trigger state update
  externalSetCount((c) => c + 1);
  await new Promise((resolve) => setTimeout(resolve, 50));

  const updatedSpan = container.childNodes[0].childNodes[0];
  assert.equal(updatedSpan.childNodes[0].nodeValue, "Count: 1");
});

