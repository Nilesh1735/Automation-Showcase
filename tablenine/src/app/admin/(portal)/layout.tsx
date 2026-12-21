import { Suspense } from "react";
import { Logo } from "@/components/Logo";
import { chainViewOn } from "@/lib/chain";
import { requireStaff } from "@/lib/staff";
import { AdminNav } from "./AdminNav";

/** The staff portal's frame. Everything under (portal) needs a staff sign-in; the sign-in page sits outside it. */
export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-soft">
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-2.5">
          <Logo />
          <Suspense fallback={<div className="h-9 flex-1" />}>
            <StaffNav />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}

async function StaffNav() {
  const staff = await requireStaff();
  return <AdminNav name={staff.name} role={staff.role} chain={staff.role === "owner" && chainViewOn()} />;
}
