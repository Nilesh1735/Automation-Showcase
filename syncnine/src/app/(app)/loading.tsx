/** Shown in the frame while a page's lists are read from the database. */
export default function Loading() {
  return (
    <div className="anc-social-view" role="status">
      <span className="visually-hidden">Loading</span>
      <div className="anc-social-head">
        <div>
          <span className="anc-skeleton is-title" />
          <span className="anc-skeleton is-line" />
        </div>
      </div>
      <span className="anc-skeleton is-row" />
      <span className="anc-skeleton is-row" />
      <span className="anc-skeleton is-row" />
      <span className="anc-skeleton is-row" />
    </div>
  );
}
