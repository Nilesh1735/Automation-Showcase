import Link from "next/link";
import { Suspense } from "react";
import { listRooms } from "@/lib/admin-data";
import { getSettings } from "@/lib/data";
import { canManage } from "@/lib/roles";
import { requireFrontDesk } from "@/lib/staff";
import { RoomsBoard } from "./RoomsBoard";

export const metadata = { title: "Rooms" };

export default function RoomsPage() {
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold tracking-tight">Rooms</h1>
      <Suspense fallback={<RoomsSkeleton />}>
        <Rooms />
      </Suspense>
    </div>
  );
}

async function Rooms() {
  const staff = await requireFrontDesk();
  const [rooms, settings] = await Promise.all([listRooms(), getSettings()]);
  if (rooms.length === 0) {
    return (
      <div className="card p-5">
        <p className="font-semibold">No rooms yet.</p>
        {canManage(staff.role) && (
          <p className="mt-1 text-sm text-muted">
            Add rooms on the Tables page and choose Hotel room.{" "}
            <Link href="/admin/tables" className="font-semibold underline">
              Go to Tables
            </Link>
          </p>
        )}
      </div>
    );
  }
  return <RoomsBoard rooms={rooms} defaultRatePaise={settings.room_rate_paise} />;
}

function RoomsSkeleton() {
  return (
    <div aria-hidden className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {[0, 1, 2].map((n) => (
        <div key={n} className="h-44 animate-pulse rounded-2xl bg-white" />
      ))}
    </div>
  );
}
