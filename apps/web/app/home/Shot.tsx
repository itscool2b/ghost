import pictures from "../product-images.json";

export type PictureName = keyof typeof pictures;

/**
 * A real picture of the app (public/product, made by scripts/product-images.mjs from the desktop
 * app's own previews, in Ghost and dark, at twice the size it is shown). Its size comes from the
 * file the script wrote with it, so the page keeps its room before the picture arrives. Pictures
 * under the opening load as they near the window.
 */
export function Shot({
  name,
  alt,
  eager = false,
  className,
}: {
  name: PictureName;
  alt: string;
  eager?: boolean;
  className?: string;
}) {
  const { width, height } = pictures[name];
  return (
    <figure className={className ? `shot ${className}` : "shot"}>
      <img
        src={`/product/${name}.webp`}
        width={width}
        height={height}
        alt={alt}
        loading={eager ? undefined : "lazy"}
        decoding="async"
        fetchPriority={eager ? "high" : undefined}
      />
    </figure>
  );
}
