import Link from "next/link";

export default function NotFound() {
  return (
    <main className="anc">
      <div className="anc-wrap anc-status-page">
        <h1>That page isn&apos;t here.</h1>
        <p>It may have moved, or the link was mistyped. For a payment link, ask for a new one.</p>
        <p>
          <Link href="/" className="anc-button anc-button-small">
            Go to the console
          </Link>
        </p>
      </div>
    </main>
  );
}
