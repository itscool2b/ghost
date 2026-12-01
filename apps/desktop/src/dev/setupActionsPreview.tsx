/** Synthetic setup actions. No native command or network request is made. */
import "../styles.css";
import "../ui-tokens.css";
import "../shell.css";
import "../components/setup/setup.css";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Availability, TerminalChunk } from "../bindings";
import { CloneProject } from "../components/setup/CloneProject";
import { InstallAgent } from "../components/setup/InstallAgent";
import type { CloneApi, InstallApi } from "../lib/setup-actions/api";
import { cloneFixture } from "./cloneFixture";

if (import.meta.env.DEV) {
  const calls: string[] = [];
  let read: ((chunk: TerminalChunk) => void) | null = null;
  // ?ends=ready|undetected|failed|unchecked: the installer finishes by itself, and what detection
  // then finds. Without it the installer keeps running until the sheet closes.
  const ends = new URLSearchParams(location.search).get("ends");
  let reads = 0;
  const NPM_FAILED =
    "npm error code EACCES\r\nnpm error syscall mkdir\r\nnpm error path C:\\Program Files\\nodejs\\node_modules\\@earendil-works\r\n";
  const api: InstallApi = {
    review: async () => {
      calls.push("review");
      return {
        agent_id: "pi",
        package: "@earendil-works/pi-coding-agent",
        version: "1.0.2",
        program: "C:/Program Files/nodejs/node.exe",
        arguments: [
          "C:/Program Files/nodejs/node_modules/npm/bin/npm-cli.js",
          "install",
          "--global",
          "--ignore-scripts",
          "@earendil-works/pi-coding-agent@1.0.2",
        ],
        working_directory: "C:/Users/fixture",
        revision: "synthetic",
        timeout_seconds: 600,
        notices: [
          "Installs a verified version into npm's existing global prefix.",
          "Closing this sheet stops the installer. The installation is bounded to ten minutes.",
          "Sign-in is a separate action. <script>window.injected = true</script>",
        ],
      };
    },
    terminal: () => ({
      reserve: async () => {
        calls.push("reserve");
        return "fixture-terminal";
      },
      start: async () => {
        calls.push("start");
        if (new URLSearchParams(location.search).has("stale"))
          throw new Error("The installer changed. Review the installation again.");
        return "fixture-terminal";
      },
      read: async () => {
        if (ends === null)
          return new Promise((resolve) => {
            read = resolve;
          });
        reads += 1;
        const text = ends === "failed" ? NPM_FAILED : "added 1 package in 4s\r\n";
        return reads === 1
          ? {
              bytes: [...new TextEncoder().encode(text)],
              done: false,
              exit_code: null,
              truncated: false,
            }
          : { bytes: [], done: true, exit_code: ends === "failed" ? 243 : 0, truncated: false };
      },
      write: async () => {
        calls.push("write");
      },
      resize: async () => {},
      close: async () => {
        calls.push("close");
        read?.({ bytes: [], done: true, exit_code: null, truncated: false });
        read = null;
      },
    }),
  };
  const params = new URLSearchParams(location.search);
  const cloneApi: CloneApi = cloneFixture(
    params.has("ready") ? "ready" : params.has("error") ? "error" : "running",
    calls,
  );
  try {
    localStorage.removeItem("auracode.clone.parent");
  } catch {
    /* The fixture starts without a remembered folder either way. */
  }
  Object.assign(window, { setupActionsFixture: { calls: () => [...calls] } });
  const MISSING: Availability = { state: "missing", reason: "pi was not found on your PATH." };
  function Preview() {
    const [mounted, setMounted] = useState(true);
    const [availability, setAvailability] = useState<Availability>(MISSING);
    // Detection after the installer, as the agents list would report it.
    const refresh = () => {
      calls.push("refresh");
      reads = 0;
      if (ends === "unchecked") return Promise.resolve(false);
      if (ends === "ready")
        setAvailability({ state: "ready", version: "Pi 1.0.2", path: "C:/Users/fixture/pi.cmd" });
      if (ends === "undetected")
        setAvailability({
          state: "broken",
          reason: "The shell shim has no supported package bin.",
        });
      return Promise.resolve(true);
    };
    return (
      <main className="g-root setup-shell" style={{ display: "block", padding: 40 }}>
        <h1>Install Pi</h1>
        {mounted ? (
          <InstallAgent
            agentId="pi"
            agentName="Pi"
            api={api}
            onRefresh={refresh}
            availability={ends === null ? undefined : availability}
          />
        ) : null}
        <button type="button" onClick={() => setMounted(false)}>
          Leave setup
        </button>
        <CloneProject
          api={cloneApi}
          pickParent={async () => "C:\\Users\\fixture\\code"}
          onFolder={() => calls.push("clone-use-folder")}
        />
      </main>
    );
  }
  const element = document.getElementById("root");
  if (element)
    createRoot(element).render(
      <StrictMode>
        <Preview />
      </StrictMode>,
    );
}
