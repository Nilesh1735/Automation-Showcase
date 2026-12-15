import QRCode from "qrcode";

let contact: Promise<string> | undefined;

/** The small QR code on the back of the stand. The address never changes, so it is made once. */
export function contactQrSvg() {
  contact ??= QRCode.toString("https://agentninestudio.com/contact", {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M"
  });
  return contact;
}
