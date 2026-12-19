import { Suspense } from "react";
import { allRecipes, stockList } from "@/lib/admin-data";
import { readChoices } from "@/lib/core";
import type { Category, MenuItem } from "@/lib/data";
import { canManage, requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";
import { MenuView } from "./MenuView";

export default function MenuPage() {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Menu</h1>
      <Suspense fallback={<MenuSkeleton />}>
        <MenuContent />
      </Suspense>
    </div>
  );
}

async function MenuContent() {
  const staff = await requireStaff();
  const manage = canManage(staff.role);
  const supabase = await staffClient();
  const [categories, items, stock, recipes] = await Promise.all([
    supabase.from("categories").select("id, name, position").order("position"),
    supabase
      .from("menu_items")
      .select("id, category_id, name, description, price_paise, veg, available, position, image_url, choices")
      .order("position"),
    manage ? stockList() : Promise.resolve([]),
    manage ? allRecipes() : Promise.resolve({})
  ]);
  if (categories.error || items.error) {
    return (
      <p className="mt-4 text-sm text-nonveg" role="alert">
        The menu couldn't be loaded. Please refresh the page.
      </p>
    );
  }
  return (
    <MenuView
      categories={(categories.data ?? []) as Category[]}
      items={(items.data ?? []).map((item): MenuItem => ({ ...item, choices: readChoices(item.choices) }))}
      manage={manage}
      stock={stock.filter((item) => item.active)}
      recipes={recipes}
    />
  );
}

function MenuSkeleton() {
  return (
    <div className="mt-4 space-y-3" aria-hidden="true">
      <div className="h-11 animate-pulse rounded-xl bg-line" />
      <div className="h-28 animate-pulse rounded-2xl bg-line" />
      <div className="h-28 animate-pulse rounded-2xl bg-line" />
    </div>
  );
}
