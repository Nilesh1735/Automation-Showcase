"use client";

import { useEffect, useRef, useState } from "react";

const sizes = {
  lg: { img: "max-h-[15cqw] max-w-[62cqw]", text: "text-[8.5cqw] max-w-[70cqw]" },
  sm: { img: "max-h-[10cqw] max-w-[44cqw]", text: "text-[6cqw] max-w-[44cqw]" },
  xs: { img: "max-h-[4.6cqw] max-w-[24cqw]", text: "text-[3.4cqw] max-w-[30cqw]" }
};

/** The client's logo, or their name as a strong wordmark when there is no logo or it will not load. */
export function Brand({ name, logoUrl, size }: { name: string; logoUrl: string | null; size: keyof typeof sizes }) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth === 0) setFailed(true);
  }, []);
  if (logoUrl && !failed) {
    return (
      // biome-ignore lint/performance/noImgElement: a client logo of unknown shape, sized by its container
      <img
        ref={ref}
        src={logoUrl}
        alt={name}
        onError={() => setFailed(true)}
        decoding="async"
        referrerPolicy="no-referrer"
        className={`block h-auto w-auto object-contain ${sizes[size].img}`}
      />
    );
  }
  if (!name) return null;
  return (
    <span className={`block text-center leading-[1.05] font-bold tracking-tight text-balance ${sizes[size].text}`}>
      {name}
    </span>
  );
}
