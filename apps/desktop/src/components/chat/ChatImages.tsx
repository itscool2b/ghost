import { CodeXml, ImageOff, MousePointer2, Pencil, RotateCcw, X } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ChatImage, ChatImageContext, ChatImageSource, MessageMedia } from "../../bindings";
import { type ChatImagesApi, ImagePreviews } from "../../lib/chatImages";
import { errorMessage } from "../../lib/errors";
import { AnnotationDetails } from "../browser/AnnotationDetails";
import { Modal } from "./Modal";

const Context = createContext<{
  api: ChatImagesApi;
  chatId: string;
  previews: ImagePreviews;
} | null>(null);

export function ChatImagesProvider({
  chatId,
  api,
  children,
}: {
  readonly chatId: string;
  readonly api?: ChatImagesApi;
  readonly children: ReactNode;
}) {
  const value = useMemo(
    () => (api ? { api, chatId, previews: new ImagePreviews(api, chatId) } : null),
    [api, chatId],
  );
  useEffect(() => () => value?.previews.clear(), [value]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

function Preview({
  source,
  name,
  full = false,
  onUnavailable,
}: {
  readonly source: ChatImageSource;
  readonly name: string;
  readonly full?: boolean;
  readonly onUnavailable?: (unavailable: boolean) => void;
}) {
  const context = useContext(Context);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<{
    url?: string;
    width?: number;
    height?: number;
    error?: string;
  }>({});
  useEffect(() => onUnavailable?.(Boolean(state.error)), [onUnavailable, state.error]);
  const key = JSON.stringify(source);
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry explicitly invalidates a failed read.
  useEffect(() => {
    setState({});
    if (!context) {
      setState({ error: "Image previews are unavailable here." });
      return;
    }
    let active = true;
    const preview = context.previews.acquire(JSON.parse(key) as ChatImageSource, full);
    void preview.promise.then(
      (value) => {
        if (active) setState(value);
      },
      (error: unknown) => {
        if (active) setState({ error: errorMessage(error) });
      },
    );
    return () => {
      active = false;
      preview.release();
    };
  }, [context, key, full, retry]);
  if (state.error)
    return (
      <span
        className="chat-image-unavailable"
        title={state.error}
        role={full ? "status" : undefined}
        aria-hidden={full ? undefined : true}
      >
        <ImageOff size={20} />
        <span>Image unavailable</span>
        {full && context ? (
          <button type="button" onClick={() => setRetry(retry + 1)}>
            <RotateCcw size={14} />
            Retry
          </button>
        ) : null}
      </span>
    );
  if (!state.url)
    return (
      <span
        className="chat-image-loading"
        role={full ? "status" : undefined}
        aria-hidden={full ? undefined : true}
      >
        <span>Loading image…</span>
      </span>
    );
  return (
    <img
      src={state.url}
      alt={full ? name : ""}
      width={state.width}
      height={state.height}
      decoding="async"
      onError={() => setState({ error: "The image could not be displayed." })}
    />
  );
}

export function ChatImageTile({
  image,
  onRemove,
}: {
  readonly image: ChatImage;
  readonly onRemove?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (wasOpen.current && !open) trigger.current?.focus();
    wasOpen.current = open;
  }, [open]);
  return (
    <span className="chat-image" data-draft={Boolean(onRemove)}>
      <button
        type="button"
        className="chat-image-open"
        ref={trigger}
        aria-label={`View ${unavailable ? "Image unavailable " : ""}${image.name}`}
        onClick={() => setOpen(true)}
      >
        <Preview source={image.source} name={image.name} onUnavailable={setUnavailable} />{" "}
        <span className="chat-image-name" title={image.name}>
          {image.name}
        </span>
      </button>
      {onRemove ? (
        <button
          type="button"
          className="chat-image-remove"
          aria-label={`Remove ${image.name}`}
          onClick={onRemove}
        >
          <X size={14} />
        </button>
      ) : null}
      {open ? (
        <Modal
          title={image.name}
          size="lg"
          className="chat-image-dialog"
          onClose={() => setOpen(false)}
        >
          <Preview source={image.source} name={image.name} full />
        </Modal>
      ) : null}
    </span>
  );
}

/** The same selection travels from the draft to a sent or steered message. */
export function AnnotationCard({
  label,
  note = "",
  details,
  source,
  onEdit,
  onRemove,
}: {
  readonly label: string;
  readonly note?: string;
  readonly details: string;
  readonly source?: ChatImageSource;
  readonly onEdit?: (note: string) => void;
  readonly onRemove?: () => void;
}) {
  const [open, setOpen] = useState<"preview" | "edit" | "details" | null>(null);
  const [draft, setDraft] = useState(note);
  const context = useContext(Context);
  const save = () => {
    onEdit?.(draft.trim());
    setOpen(null);
  };
  const html = details.includes("\n   HTML: ");
  return (
    <div className="g-card annotation-card" data-testid="annotation-card">
      <div className="g-card-row annotation-row">
        <button
          type="button"
          className="annotation-open"
          aria-label={`View selection: ${label}`}
          aria-haspopup="dialog"
          title="View annotation"
          onClick={() => setOpen("preview")}
        >
          <span className="annotation-thumb">
            {source && context ? (
              <Preview source={source} name={label} />
            ) : (
              <MousePointer2 size={20} aria-hidden="true" />
            )}
          </span>
        </button>
        <span className="annotation-label" title={label}>
          {label}
        </span>
        {note ? <span className="annotation-note">{note}</span> : null}
        <div className="annotation-actions">
          <button
            type="button"
            className="g-button g-button-ghost g-button-24"
            aria-label={`${html ? "HTML and details" : "Details"} for ${label}`}
            title="View element details"
            aria-haspopup="dialog"
            onClick={() => setOpen("details")}
          >
            <CodeXml size={14} aria-hidden="true" />
            {html ? "HTML" : "Details"}
          </button>
          {onEdit ? (
            <button
              type="button"
              className={`g-button g-button-ghost g-button-24${note ? " g-button-icon" : ""}`}
              aria-label={`${note ? "Edit" : "Add"} note for ${label}`}
              title={note ? "Edit note" : "Add note"}
              aria-haspopup="dialog"
              onClick={() => {
                setDraft(note);
                setOpen("edit");
              }}
            >
              <Pencil size={14} aria-hidden="true" />
              {note ? null : "Add note"}
            </button>
          ) : null}
          {onRemove ? (
            <button
              type="button"
              className="g-button g-button-ghost g-button-icon g-button-24"
              aria-label={`Remove selection: ${label}`}
              title="Remove annotation"
              onClick={onRemove}
            >
              <X size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
      {open ? (
        <Modal
          title={label}
          size="md"
          className="chat-image-dialog annotation-dialog"
          onClose={() => setOpen(null)}
        >
          {open === "edit" ? (
            <textarea
              className="g-textarea"
              aria-label="Annotation note"
              data-autofocus=""
              rows={3}
              value={draft}
              placeholder="What should change here?"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (
                  (event.metaKey || event.ctrlKey) &&
                  event.key === "Enter" &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  save();
                }
              }}
            />
          ) : note ? (
            <p className="annotation-full-note">{note}</p>
          ) : null}
          {source ? <Preview source={source} name={label} full /> : null}
          <details className="g-fold" open={open === "details" || !source}>
            <summary>Details</summary>
            <div className="g-fold-body">
              <AnnotationDetails details={details} />
            </div>
          </details>
          {open === "edit" ? (
            <footer className="g-dialog-actions">
              <button
                type="button"
                className="g-button g-button-ghost"
                onClick={() => setOpen(null)}
              >
                Cancel
              </button>
              <button type="button" className="g-button g-button-primary" onClick={save}>
                Save note
              </button>
            </footer>
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
}

export function useMessageMedia(message?: ChatImageContext) {
  const context = useContext(Context);
  const [media, setMedia] = useState<MessageMedia | null>(null);
  const key = JSON.stringify(message);
  useEffect(() => {
    setMedia(null);
    if (!context || !key) return;
    let active = true;
    void context.api.list(context.chatId, JSON.parse(key) as ChatImageContext).then(
      (value) => {
        if (active) setMedia(value);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [context, key]);
  return media;
}

export function MessageImages({ media }: { readonly media: MessageMedia }) {
  const attached = new Set(media.annotations.map((note) => note.image));
  const images = media.images.filter((_, index) => !attached.has(index));
  return (
    <>
      {media.annotations.length ? (
        <div className="chat-selections">
          {media.annotations.map((note, index) => (
            <AnnotationCard
              // biome-ignore lint/suspicious/noArrayIndexKey: labels can repeat and the list is immutable.
              key={index}
              label={note.label}
              note={note.note}
              details={note.details}
              source={note.image === null ? undefined : media.images[note.image]?.source}
            />
          ))}
        </div>
      ) : null}
      {images.length ? (
        <ul className="chat-image-gallery" aria-label="Attached images">
          {images.map((image) => (
            <li key={JSON.stringify(image.source)}>
              <ChatImageTile image={image} />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
