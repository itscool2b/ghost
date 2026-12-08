import assert from "node:assert/strict";
import { test } from "node:test";
import { checkEngines, engineList, engineNames } from "./engines.mjs";

const launchers = { chromium: "c", webkit: "w" };

test("both engines unless CHECK_ENGINES narrows them", () => {
  assert.deepEqual(engineNames({}), ["chromium", "webkit"]);
  assert.deepEqual(engineNames({ CHECK_ENGINES: "  " }), ["chromium", "webkit"]);
  assert.deepEqual(engineNames({ CHECK_ENGINES: "webkit" }), ["webkit"]);
  assert.deepEqual(engineNames({ CHECK_ENGINES: "webkit, chromium" }), ["chromium", "webkit"]);
  assert.equal(engineList({ CHECK_ENGINES: "chromium" }), "chromium");
  assert.equal(engineList({}), "chromium,webkit");
});

test("a name it does not know is refused instead of checking nothing", () => {
  assert.throws(() => engineNames({ CHECK_ENGINES: "webkti" }), /not "webkti"/);
  assert.throws(() => engineNames({ CHECK_ENGINES: "chromium,firefox" }), /not "firefox"/);
});

test("the launchers a check loops over follow the same choice", () => {
  assert.deepEqual(checkEngines(launchers, {}), [
    ["chromium", "c"],
    ["webkit", "w"],
  ]);
  assert.deepEqual(checkEngines(launchers, { CHECK_ENGINES: "webkit" }), [["webkit", "w"]]);
  // A Chromium-only check has nothing to run on a WebKit-only machine.
  assert.deepEqual(checkEngines({ chromium: "c" }, { CHECK_ENGINES: "webkit" }), []);
});
