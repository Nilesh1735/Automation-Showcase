import { Brand } from "./Brand";

export const STAND_W = 90;
export const STAND_H = 125;

export type StandFaceProps = {
  placeLabel: string;
  pickup: boolean;
  room?: boolean;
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

/**
 * Both sides of the stand are the same, so guests on either side of the table can order: the table, the client's
 * brand and the order QR, with "AgentNine Studio x client" and our small contact QR along the bottom.
 */
function StandFace({ placeLabel, pickup, room = false, restaurant, logoUrl, qrSvg, contactSvg }: StandFaceProps) {
  return (
    <Panel>
      <div className="flex flex-col items-center gap-[1.5cqw]">
        <p
          className={`leading-none font-bold tracking-tight text-balance ${placeLabel.length > 10 ? "text-[9cqw]" : "text-[13cqw]"}`}
        >
          {placeLabel}
        </p>
        {room ? (
          <p className="text-[4.2cqw] leading-tight text-muted">Room service</p>
        ) : (
          pickup && <p className="text-[4.2cqw] leading-tight text-muted">Order here, collect at the counter</p>
        )}
      </div>
      <div className="flex min-h-[13cqw] items-center justify-center">
        <Brand key={logoUrl ?? ""} name={restaurant} logoUrl={logoUrl} size="lg" />
      </div>
      <div className="flex flex-col items-center gap-[2.5cqw]">
        <Qr svg={qrSvg} label={`QR code to order at ${placeLabel}`} size="size-[50cqw]" />
        <p className="text-[4.6cqw] leading-tight font-semibold">
          {room ? "Scan to order room service" : "Scan to see the menu and order"}
        </p>
      </div>
      <div className="flex w-full items-center gap-[3cqw] border-t-[0.3cqw] border-line pt-[3cqw] text-left">
        <div className="min-w-0 flex-1 space-y-[1.4cqw]">
          <div className="flex flex-wrap items-center gap-x-[1.4cqw] gap-y-[0.8cqw]">
            {/* biome-ignore lint/performance/noImgElement: a fixed local SVG, sized in container units */}
            <img src="/brand/agentnine-studio-mark.svg" alt="" className="block size-[4.6cqw]" />
            <span className="text-[3.4cqw] leading-none font-bold tracking-tight">AgentNine Studio</span>
            <span className="text-[3cqw] leading-none text-muted" aria-hidden>
              x
            </span>
            <Brand key={`xs${logoUrl ?? ""}`} name={restaurant} logoUrl={logoUrl} size="xs" />
          </div>
          <p className="text-[3cqw] leading-tight text-muted">Contact us on agentninestudio.com/contact</p>
        </div>
        <Qr svg={contactSvg} label="QR code to open agentninestudio.com/contact" size="size-[17cqw]" />
      </div>
    </Panel>
  );
}

export function StandFront(props: StandFaceProps) {
  return <StandFace {...props} />;
}

export function StandBack(props: StandFaceProps) {
  return <StandFace {...props} />;
}
