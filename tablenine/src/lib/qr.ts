import "server-only";
import QRCode from "qrcode";
import { siteUrl } from "@/lib/env";

const made = new Map<string, Promise<string>>();

/** The QR code SVG for a table's ordering page, as printed on the table. Kept once made, since a code's link never changes. */
export function tableQrSvg(code: string) {
  const url = `${siteUrl()}/t/${code}`;
  let svg = made.get(url);
  if (!svg) {
    svg = QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
    made.set(url, svg);
    if (made.size > 200) made.delete(made.keys().next().value ?? "");
  }
  return svg;
}

/** The QR code SVG for a UPI payment link, made fresh for each order's amount. */
export function upiQrSvg(link: string) {
  return QRCode.toString(link, { type: "svg", margin: 2, errorCorrectionLevel: "M" });
}
