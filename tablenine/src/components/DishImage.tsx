import Image from "next/image";

/**
 * A dish picture. Served as-is: the demo pictures are SVGs, and a restaurant's own photo can sit on any https host,
 * which the optimiser would need listed in next.config first. The box is fixed, so a huge picture can't stretch the
 * page, and it loads only when near the screen.
 */
export function DishImage({ src, size, className }: { src: string; size: number; className?: string }) {
  return (
    <Image
      src={src}
      alt=""
      width={size}
      height={size}
      unoptimized
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      style={{ width: size, height: size, maxWidth: size, objectFit: "cover" }}
      className={className}
    />
  );
}
