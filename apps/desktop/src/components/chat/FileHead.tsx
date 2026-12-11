import { CopyButton } from "@ghost/ui/graphite";
import type { ReactNode } from "react";
import { fileIcon, OpenFileButton } from "./FileLink";

/** Where a path's folder ends: after its last slash, either way round. */
function folderEnd(path: string): number {
  return Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1;
}

/**
 * A path as the transcript sets one, wherever it names a file: its folder quiet, its name in
 * full ink, and the line after it when there is one.
 */
export function PathText({
  path,
  line = null,
  fallback = "",
}: {
  readonly path: string;
  readonly line?: number | null;
  /** What shows when there is no name (a document, not a file). */
  readonly fallback?: string;
}) {
  const end = folderEnd(path);
  return (
    <span className="chat-diff-path" title={path || undefined}>
      <span className="chat-diff-directory">{path.slice(0, end)}</span>
      <strong>{path.slice(end) || fallback}</strong>
      {line === null ? null : (
        <span className="chat-diff-directory" data-line="">
          :{line}
        </span>
      )}
    </span>
  );
}

/**
 * The head of a file a call showed (a read, an edit's diff, a patch): the file type's mark, its
 * path, what the call says about it (`children`: lines, counts), then Open and Copy path. One
 * part for all of them, so a file reads the same wherever it appears.
 */
export function FileHead({
  path,
  line = null,
  showLine = true,
  actions = true,
  fallback = "",
  children,
}: {
  readonly path: string;
  /** The line Open goes to. */
  readonly line?: number | null;
  /** The line shows after the name too; off where it is only where Open lands (Changes). */
  readonly showLine?: boolean;
  /** Off when `path` names a document rather than a file, such as project memory. */
  readonly actions?: boolean;
  readonly fallback?: string;
  readonly children?: ReactNode;
}) {
  const Icon = fileIcon(path);
  return (
    <figcaption className="chat-diff-header">
      <Icon size={14} strokeWidth={1.5} aria-hidden="true" />
      <PathText path={path} line={showLine ? line : null} fallback={fallback} />
      {children}
      {actions ? (
        <>
          <OpenFileButton reference={path} line={line} />
          <CopyButton text={path} label="Copy path" caption="Copy path" />
        </>
      ) : null}
    </figcaption>
  );
}
