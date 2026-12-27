"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

/** A lead link's QR code, with a PNG to download for a post, poster or table card. */
export function LinkQr({ name, url }: { name: string; url: string }) {
  const [image, setImage] = useState("");
  useEffect(() => {
    let current = true;
    void QRCode.toDataURL(url, { width: 1024, margin: 2, errorCorrectionLevel: "M" }).then(
      (data) => {
        if (current) setImage(data);
      },
      () => {
        if (current) setImage("");
      }
    );
    return () => {
      current = false;
    };
  }, [url]);
  if (!image) return null;
  const file = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return (
    <>
      {/* biome-ignore lint/performance/noImgElement: the picture is made in the browser */}
      <img className="anc-qr" src={image} alt={`QR code for ${name}`} width={224} height={224} />
      <a
        className="anc-button anc-button-small anc-button-ghost"
        href={image}
        download={`${file || "lead-link"}-qr.png`}
      >
        Download QR code
        <span className="visually-hidden"> for {name}</span>
      </a>
    </>
  );
}
