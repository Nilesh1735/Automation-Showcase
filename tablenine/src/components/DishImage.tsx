import Image from "next/image";

/**
 * A dish picture. Served as-is: the demo pictures are SVGs, and a restaurant's own photo can sit on any https host,
 * which the optimiser would need listed in next.config first.
 */
export function DishImage({ src, size, className }: { src: string; size: number; className?: string }) {
  return <Image src={src} alt="" width={size} height={size} unoptimized className={className} />;
}
