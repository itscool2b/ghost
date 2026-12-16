import type { CSSProperties } from "react";
import pictures from "../product-images.json";

export type PictureName = keyof typeof pictures;
export interface Crop {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
  readonly phone?: { zoom?: number; y?: number };
}

/** Every photograph comes from the product capture script. A phone may need a different
 * part of the same UI rather than a scaled-down desktop. Both sizes reserve their own space. */
export function Shot({
  name,
  alt,
  eager = false,
  className = "",
  crop,
  detail,
  fade,
}: {
  name: PictureName;
  alt: string;
  eager?: boolean;
  className?: string;
  crop?: Crop;
  detail?: PictureName;
  fade?: "left" | "right";
}) {
  const { width, height } = pictures[name];
  return (
    <figure className={`${crop ? "feat-shot" : "shot"} ${className}`.trim()} data-fade={fade}>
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
          style={
            crop
              ? ({
                  "--zoom": crop.zoom,
                  "--sx": crop.x,
                  "--top": crop.y,
                  "--phone-zoom": crop.phone?.zoom,
                  "--phone-top": crop.phone?.y,
                  "--ar": (width / height).toFixed(4),
                } as CSSProperties)
              : undefined
          }
        />
      </picture>
    </figure>
  );
}
