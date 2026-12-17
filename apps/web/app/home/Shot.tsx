import type { CSSProperties } from "react";
import pictures from "../product-images.json";

export type PictureName = keyof typeof pictures;

/** Every photograph comes from the product capture script. A phone may need a different
 * part of the same UI rather than a scaled-down desktop. Both sizes reserve their own space. */
export function Shot({
  name,
  alt,
  eager = false,
  className = "",
  detail,
}: {
  name: PictureName;
  alt: string;
  eager?: boolean;
  className?: string;
  detail?: PictureName;
}) {
  const { width, height } = pictures[name];
  return (
    <figure
      className={`shot ${className}`.trim()}
      style={{ "--shot-ratio": width / height } as CSSProperties}
    >
      <picture>
        {detail && (
          <source
            media="(max-width: 767px)"
            srcSet={`/product/${detail}.webp`}
            width={pictures[detail].width}
            height={pictures[detail].height}
          />
        )}
        <img
          src={`/product/${name}.webp`}
          width={width}
          height={height}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          fetchPriority={eager ? "high" : undefined}
        />
      </picture>
    </figure>
  );
}
