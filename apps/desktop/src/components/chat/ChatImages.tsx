import { ImageOff, MousePointer2, RotateCcw, X } from "lucide-react";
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
        Loading image…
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

export function AnnotationChip({
  label,
  details,
  source,
  onRemove,
}: {
  readonly label: string;
  readonly details: string;
  readonly source?: ChatImageSource;
  readonly onRemove?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const context = useContext(Context);
  return (
    <span className="composer-context-chip annotation-chip">
      <button
        type="button"
        className="annotation-open"
        aria-label={`View selection: ${label}`}
        title={label}
        onClick={() => setOpen(true)}
      >
        {source && context ? (
          <span className="annotation-thumb">
            <Preview source={source} name={label} />
          </span>
        ) : (
          <MousePointer2 size={14} aria-hidden="true" />
        )}
        <span className="annotation-label">{label}</span>
      </button>
      {onRemove ? (
        <button type="button" aria-label={`Remove selection: ${label}`} onClick={onRemove}>
          <X size={14} />
        </button>
      ) : null}
      {open ? (
        <Modal title={label} size="lg" className="chat-image-dialog" onClose={() => setOpen(false)}>
          {source ? <Preview source={source} name={label} full /> : null}
          <details className="g-fold" open={!source}>
            <summary>Details</summary>
            <pre className="g-fold-body annotation-description">{details}</pre>
          </details>
        </Modal>
      ) : null}
    </span>
  );
}

export function MessageImages({ context: message }: { readonly context: ChatImageContext }) {
  const context = useContext(Context);
  const [media, setMedia] = useState<MessageMedia | null>(null);
  const key = JSON.stringify(message);
  useEffect(() => {
    setMedia(null);
    if (!context) return;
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
  if (!media) return null;
  const attached = new Set(media.annotations.map((note) => note.image));
  const images = media.images.filter((_, index) => !attached.has(index));
  return (
    <>
      {media.annotations.length ? (
        <div className="chat-selections">
          {media.annotations.map((note, index) => (
            <AnnotationChip
              // biome-ignore lint/suspicious/noArrayIndexKey: labels can repeat and the list is immutable.
              key={index}
              label={note.label}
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
