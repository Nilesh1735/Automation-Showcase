import Link from "next/link";

export default function NotFound() {
  return (
    <main className="anc">
      <div className="anc-wrap anc-status-page">
        <h1>That page isn&apos;t here.</h1>
        <p>It may have moved, or the link was mistyped.</p>
        <p>
          <Link href="/whatsapp/chat" className="anc-button anc-button-small">
            Go to Live chat
          </Link>
        </p>
      </div>
    </main>
  );
}
