import test from "node:test";
import assert from "node:assert/strict";
import {
  completionTokenAtEnd,
  contextBeforeInLines,
  getCompletionContextState,
  isCompletionContextAllowed,
} from "../src/editor/completion-context";

void test("completionTokenAtEnd detects words and arrows", () => {
  assert.equal(completionTokenAtEnd(""), null);
  assert.deepEqual(completionTokenAtEnd("flow"), {
    query: "flow",
    fromOffset: 0,
    kind: "word",
  });
  assert.deepEqual(completionTokenAtEnd("  A -->"), {
    query: "-->",
    fromOffset: 4,
    kind: "arrow",
  });
  assert.deepEqual(completionTokenAtEnd("A --o"), {
    query: "--o",
    fromOffset: 2,
    kind: "arrow",
  });
  assert.deepEqual(completionTokenAtEnd("A--o"), {
    query: "--o",
    fromOffset: 1,
    kind: "arrow",
  });
  assert.deepEqual(completionTokenAtEnd("o--"), {
    query: "o--",
    fromOffset: 0,
    kind: "arrow",
  });
  assert.deepEqual(completionTokenAtEnd("A-o"), {
    query: "A-o",
    fromOffset: 0,
    kind: "word",
  });
  assert.deepEqual(completionTokenAtEnd("my-node"), {
    query: "my-node",
    fromOffset: 0,
    kind: "word",
  });
  assert.deepEqual(completionTokenAtEnd("A <|"), {
    query: "<|",
    fromOffset: 2,
    kind: "arrow",
  });
});

void test("context allows plain code and blocks comments", () => {
  assert.equal(isCompletionContextAllowed("flowchart TD\n  A --> "), true);
  assert.equal(isCompletionContextAllowed("%% comment"), false);
  assert.equal(isCompletionContextAllowed("flowchart TD\n  %% comment"), false);
  assert.equal(isCompletionContextAllowed("flowchart TD\n  A --> B %% inline"), false);
  assert.equal(isCompletionContextAllowed("%% comment\nflowchart TD\n  A"), true);
});

void test("context tracks strings, including multiline and escaped quotes", () => {
  const quoted = getCompletionContextState('flowchart TD\n  A["unclosed');
  assert.equal(quoted.allowed, false);
  assert.equal(quoted.inQuote, true);
  assert.equal(isCompletionContextAllowed('flowchart TD\n  A["line1\nline2'), false);
  assert.equal(
    isCompletionContextAllowed('flowchart TD\n  A["say \\"hi\\""]'),
    true,
  );
  assert.equal(isCompletionContextAllowed('A["a"] --> '), true);
});

void test("context tracks bracket, paren and pipe labels", () => {
  assert.equal(isCompletionContextAllowed("A["), false);
  assert.equal(isCompletionContextAllowed("A(text"), false);
  assert.equal(isCompletionContextAllowed("A(text)"), true);
  assert.equal(isCompletionContextAllowed("A [label] --> "), true);
  assert.equal(isCompletionContextAllowed("A -->|Yes"), false);
  assert.equal(isCompletionContextAllowed("A -->|Yes| "), true);
});

void test("context ignores ER crow's-foot braces and class block braces on earlier lines", () => {
  assert.equal(
    isCompletionContextAllowed("CUSTOMER ||--o{ ORDER : places\n  O"),
    true,
  );
  assert.equal(
    isCompletionContextAllowed("CUSTOMER ||--|{ ORDER : places\n  O"),
    true,
  );
  assert.equal(
    isCompletionContextAllowed("CUSTOMER }o--|| ORDER : places\n  O"),
    true,
  );
  assert.equal(isCompletionContextAllowed("CUSTOMER }|--|{ ORDER"), true);
  assert.equal(isCompletionContextAllowed("A |o--|| B"), true);
  assert.equal(isCompletionContextAllowed("class A {\n  +String name"), true);
  assert.equal(isCompletionContextAllowed("  +String name"), true);
  assert.equal(isCompletionContextAllowed("class A {"), false);
});

void test("context ignores pipes inside class inheritance arrows", () => {
  assert.equal(isCompletionContextAllowed("  Base <|-- Der"), true);
  assert.equal(isCompletionContextAllowed("  Base --|> Der"), true);
  assert.equal(isCompletionContextAllowed("  Base <|.. Der"), true);
  assert.equal(isCompletionContextAllowed("  Base ..|> Der"), true);
  assert.equal(isCompletionContextAllowed("  Base <|--| Der"), false);
});

void test("contextBeforeInLines joins only preceding lines and current prefix", () => {
  assert.equal(contextBeforeInLines(["one", "two", "three"], 1, 2), "one\ntw");
  assert.equal(contextBeforeInLines(["one"], 0, 0), "");
  assert.equal(contextBeforeInLines([], 3, 0), "\n\n\n");
});
