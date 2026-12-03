import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const shareImageSize = { width: 1200, height: 630 };

/**
 * Link previews (WhatsApp, LinkedIn, X) in the Studio style: the dark footer ground, the mark on its white tile,
 * Schibsted Grotesk 600 (SIL OFL, see assets/og). Rendered at build time, so every image is a static file.
 */
export async function renderShareImage({ headline, line }: { headline: string; line: string }) {
  const [mark, font] = await Promise.all([
    readFile(join(process.cwd(), "public/agentnine-studio-mark-tile.svg")),
    readFile(join(process.cwd(), "assets/og/schibsted-grotesk-latin-600-normal.woff"))
  ]);
  const markSrc = `data:image/svg+xml;base64,${mark.toString("base64")}`;
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 72,
        background: "#0f1012",
        color: "#fff",
        fontFamily: "Schibsted Grotesk"
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <img src={markSrc} width={72} height={72} alt="" />
        <div style={{ display: "flex", fontSize: 38 }}>
          <span>AgentNine Studio</span>
          <span style={{ marginLeft: 12, color: "#9ea3aa" }}>Automation Showcase</span>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <div style={{ fontSize: 84, lineHeight: 1.02, letterSpacing: -3 }}>{headline}</div>
        <div style={{ fontSize: 32, color: "#c9ccd1" }}>{line}</div>
      </div>
      <div style={{ display: "flex", height: 8, width: 160, background: "#d51520", borderRadius: 999 }} />
    </div>,
    { ...shareImageSize, fonts: [{ name: "Schibsted Grotesk", data: font, weight: 600, style: "normal" }] }
  );
}
