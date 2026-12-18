/** The Studio mark with the product name, as in the AgentNine Studio header. */
export function Brand() {
  return (
    <span className="anc-brand">
      {/* biome-ignore lint/performance/noImgElement: a small static SVG needs no image optimisation. */}
      <img className="anc-mark" src="/agentnine-studio-mark.svg" alt="" width={36} height={36} />
      <span className="anc-brand-text">
        <strong>SyncNine</strong>
        <span>From the team behind AgentNine</span>
      </span>
    </span>
  );
}
