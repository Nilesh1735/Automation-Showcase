import { QrCode } from "lucide-react";
import { Logo } from "@/components/Logo";

export default function TableNotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-6 py-12">
      <Logo />
      <div className="flex items-start gap-3">
        <QrCode className="mt-1 size-6 shrink-0 text-muted" aria-hidden />
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">This table's QR code isn't active</h1>
          <p className="text-base leading-relaxed text-muted">
            The restaurant may have printed a new code for this table. Please ask the staff, and they will help you
            order.
          </p>
        </div>
      </div>
    </main>
  );
}
