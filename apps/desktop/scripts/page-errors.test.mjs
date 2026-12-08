import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { collectPageErrors } from "./page-errors.mjs";

/** A stand-in for a Playwright page: its events, its main frame and navigation requests. */
function fakePage() {
  const page = new EventEmitter();
  const main = { name: "main" };
  page.mainFrame = () => main;
  page.navigate = (frame = main) =>
    page.emit("request", { isNavigationRequest: () => true, frame: () => frame });
  page.commit = (frame = main) => page.emit("framenavigated", frame);
  page.fail = (message) => page.emit("pageerror", new Error(message));
  return page;
}

const CANCELLED = "TypeError: Importing a module script failed.";

test("an import cancelled by the check's own navigation is left out", () => {
  const page = fakePage();
  const errors = [];
  collectPageErrors(page, errors);
  page.navigate();
  page.fail(CANCELLED);
  page.fail("Importing a module script failed.");
  page.commit();
  assert.deepEqual(errors, []);
});

test("a failed import on a page in use still counts", () => {
  const page = fakePage();
  const errors = [];
  collectPageErrors(page, errors);
  page.fail(CANCELLED);
  page.navigate();
  page.commit();
  page.fail(CANCELLED);
  // A frame inside the page navigating is not the page being left.
  page.navigate({ name: "frame" });
  page.fail(CANCELLED);
  assert.deepEqual(errors, [CANCELLED, CANCELLED, CANCELLED]);
});

test("other errors count while leaving, and a check's own exclusions apply", () => {
  const page = fakePage();
  const errors = [];
  collectPageErrors(page, errors, (message) => message.startsWith("ResizeObserver loop"));
  page.navigate();
  page.fail("TypeError: x is undefined");
  page.fail("ResizeObserver loop completed with undelivered notifications.");
  assert.deepEqual(errors, ["TypeError: x is undefined"]);
});
