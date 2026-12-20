import { Suspense } from "react";
import { type Order, orderColumns } from "@/lib/data";
import { canFrontDesk, canManage, requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";
import { OrdersBoard } from "./OrdersBoard";
import { boardSounds } from "./sounds";
import { startOfTodayIST } from "./today";

export const metadata = { title: "Orders" };

export default function OrdersPage() {
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold tracking-tight">Orders</h1>
      <Suspense fallback={<BoardSkeleton />}>
        <LiveBoard />
      </Suspense>
    </div>
  );
}

async function LiveBoard() {
  const staff = await requireStaff();
  const sounds = boardSounds(staff.role);
  const supabase = await staffClient();
  const [orders, settings, rooms] = await Promise.all([
    supabase
      .from("orders")
      .select(orderColumns)
      .gte("created_at", startOfTodayIST())
      .order("created_at", { ascending: false }),
    // Every column, so the board still opens on a database without the room pause yet.
    supabase.from("settings").select("*").single(),
    supabase.from("dining_tables").select("id", { count: "exact", head: true }).eq("room", true)
  ]);
  if (orders.error) throw new Error("Couldn't load today's orders.");
  const accepting: boolean = settings.data?.accepting_orders ?? true;
  return (
    <OrdersBoard
      initialOrders={orders.data as unknown as Order[]}
      initialAccepting={accepting}
      initialRoomsAccepting={settings.data?.accepting_room_orders ?? accepting}
      hasRooms={(rooms.count ?? 0) > 0}
      canPause={canManage(staff.role)}
      canTakePayment={canFrontDesk(staff.role)}
      kitchen={staff.role === "kitchen"}
      soundLocked={sounds.locked}
      newOrderSound={sounds.newOrder}
      renderedAt={Date.now()}
    />
  );
}

function BoardSkeleton() {
  return (
    <div aria-hidden className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((n) => (
          <div key={n} className="h-20 animate-pulse rounded-2xl bg-white" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((n) => (
          <div key={n} className="h-48 animate-pulse rounded-2xl bg-white" />
        ))}
      </div>
    </div>
  );
}
