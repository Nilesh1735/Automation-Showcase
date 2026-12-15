import { Brand } from "./Brand";

export const STAND_W = 90;
export const STAND_H = 125;

export type StandFaceProps = {
  placeLabel: string;
  pickup: boolean;
  restaurant: string;
  logoUrl: string | null;
  qrSvg: string;
  contactSvg: string;
};

/** One printed panel, 90 by 125 units. Everything inside is sized in container-width units, so print and the 3D model never drift. */
function Panel({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="relative aspect-[90/125] w-full overflow-hidden bg-white text-ink"
      style={{ containerType: "inline-size" }}
    >
      <div
        className="pointer-events-none absolute inset-[3cqw] rounded-[3cqw] border-[0.5cqw] border-ink"
        aria-hidden
      />
      <div className="absolute inset-0 flex flex-col items-center justify-between px-[9cqw] py-[9cqw] text-center">
        {children}
      </div>
    </div>
  );
}

function Qr({ svg, label, size }: { svg: string; label: string; size: string }) {
  return (
    <div
      role="img"
      aria-label={label}
      className={`shrink-0 bg-white [&>svg]:block [&>svg]:size-full ${size}`}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG is generated on the server from our own addresses
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function StandFront({ placeLabel, pickup, restaurant, logoUrl, qrSvg }: StandFaceProps) {
  return (
    <Panel>
      <div className="flex flex-col items-center gap-[1.5cqw]">
        <p
          className={`leading-none font-bold tracking-tight text-balance ${placeLabel.length > 10 ? "text-[9cqw]" : "text-[13cqw]"}`}
        >
          {placeLabel}
        </p>
        {pickup && <p className="text-[4.2cqw] leading-tight text-muted">Order here, collect at the counter</p>}
      </div>
      <div className="flex min-h-[15cqw] items-center justify-center">
        <Brand key={logoUrl ?? ""} name={restaurant} logoUrl={logoUrl} size="lg" />
      </div>
      <Qr svg={qrSvg} label={`QR code to order at ${placeLabel}`} size="size-[56cqw]" />
      <p className="text-[4.6cqw] leading-tight font-semibold">Scan to see the menu and order</p>
    </Panel>
  );
}

export function StandBack({ restaurant, logoUrl, contactSvg }: StandFaceProps) {
  return (
    <Panel>
      <div className="flex flex-col items-center gap-[3cqw]">
        <div className="flex items-center gap-[2.2cqw]">
          {/* biome-ignore lint/performance/noImgElement: a fixed local SVG, sized in container units */}
          <img src="/brand/agentnine-studio-mark.svg" alt="" className="block size-[11cqw]" />
          <span className="text-[5.2cqw] leading-none font-bold tracking-tight">AgentNine Studio</span>
        </div>
        <span className="text-[4.4cqw] leading-none text-muted" aria-hidden>
          x
        </span>
        <Brand key={logoUrl ?? ""} name={restaurant} logoUrl={logoUrl} size="sm" />
      </div>
      <div className="flex flex-col items-center gap-[3cqw]">
        <p className="text-[5.6cqw] leading-none font-bold tracking-tight">Contact us on</p>
        <Qr svg={contactSvg} label="QR code to open agentninestudio.com/contact" size="size-[38cqw]" />
        <p className="text-[4.2cqw] leading-none font-semibold">agentninestudio.com/contact</p>
      </div>
    </Panel>
  );
}
