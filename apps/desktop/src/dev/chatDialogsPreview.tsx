/**
 * `?preview=chat-dialogs`: the chat menu's Export this chat (`&dialog=export`) and Copy debug bundle
 * (`&dialog=debug`), over an empty page. `&case=cancel` closes the save dialog without a file,
 * `&case=fail` fails the save or the preview. Synthetic text only; nothing is written or copied.
 */
import { createRoot } from "react-dom/client";
import { ChatExportDialog } from "../components/chat/ChatExportDialog";
import { DebugBundleDialog } from "../components/chat/DebugBundleDialog";

const query = new URLSearchParams(location.search);
const scenario = query.get("case");
const calls: string[] = [];
const BUNDLE = [
  "Ghost 0.20.3 (windows x86_64)",
  "Chat: fixture-chat · Claude Code 2.1.310 · direct",
  "",
  '{"type":"system","subtype":"init","session_id":"fixture","model":"claude-sonnet"}',
  '{"type":"assistant","message":{"content":[{"type":"text","text":"Reading src/App.tsx"}]}}',
  '{"type":"user","message":{"content":[{"type":"tool_result","content":"[redacted token]"}]}}',
  '{"type":"result","subtype":"success","duration_ms":4210}',
].join("\n");

function Preview() {
  const close = () => calls.push("close");
  return (
    <main className="g-root" style={{ minHeight: "100vh" }}>
      <h1 className="sr-only">Chat dialogs fixture</h1>
      {query.get("dialog") === "debug" ? (
        <DebugBundleDialog
          chatId="fixture-chat"
          onClose={close}
          prepare={async () => {
            calls.push("prepare");
            if (scenario === "fail") throw new Error("This chat has no protocol log yet.");
            return BUNDLE;
          }}
          copy={async () => {
            calls.push("copy");
          }}
        />
      ) : (
        <ChatExportDialog
          chatId="fixture-chat"
          onClose={close}
          save={async () => {
            calls.push("save");
            if (scenario === "fail")
              throw new Error("Could not write the file: the folder is read-only.");
            if (scenario === "cancel") return null;
            return "C:\\Users\\you\\Documents\\Make the sidebar easier to scan.md";
          }}
        />
      )}
    </main>
  );
}

export function mountChatDialogsPreview(container: HTMLElement) {
  Object.assign(window, { chatDialogCalls: calls });
  createRoot(container).render(<Preview />);
}
