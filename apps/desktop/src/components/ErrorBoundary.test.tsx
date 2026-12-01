import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { errorReport } from "./ErrorBoundary";
import { ErrorScreen } from "./ErrorScreen";

it("makes a report of an error with where it was thrown, once, and not without end", () => {
  const error = new Error("Cannot read properties of undefined");
  error.stack = "Error: Cannot read properties of undefined\n    at Row (Row.tsx:12:4)";
  expect(errorReport(error)).toBe(
    "Error: Cannot read properties of undefined\n    at Row (Row.tsx:12:4)",
  );
  // A stack that does not repeat the message gets it in front.
  const bare = new TypeError("broken");
  bare.stack = "    at Row (Row.tsx:12:4)";
  expect(errorReport(bare)).toBe("TypeError: broken\n    at Row (Row.tsx:12:4)");
  const long = new Error("x");
  long.stack = `Error: x\n${"    at deep (deep.tsx:1:1)\n".repeat(2000)}`;
  expect(errorReport(long).length).toBe(8000);
});

it("a startup failure keeps its own advice; a window failure offers what can be done here", () => {
  const startup = renderToStaticMarkup(
    <ErrorScreen
      title="Ghost could not start"
      message="The database is locked."
      dataDir={null}
      os=""
    />,
  );
  expect(startup).toContain("Fix the problem above, then quit and reopen Ghost.");
  expect(startup).not.toContain("error-actions");
  const window = renderToStaticMarkup(
    <ErrorScreen
      title="Ghost's window ran into a problem"
      message="broken"
      dataDir={null}
      os=""
      note="Reloading the window usually clears this."
      actions={<button type="button">Reload window</button>}
    />,
  );
  expect(window).toContain(
    '<div class="error-actions"><button type="button">Reload window</button></div>',
  );
  expect(window).toContain("Reloading the window usually clears this.");
  expect(window).not.toContain("Fix the problem above");
});
