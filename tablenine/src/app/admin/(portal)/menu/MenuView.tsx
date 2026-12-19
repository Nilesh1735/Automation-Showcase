"use client";

import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import { DishImage } from "@/components/DishImage";
import { VegMark } from "@/components/VegMark";
import type { RecipeLine, StockItem } from "@/lib/admin-data";
import { choicesToText, formatPaise } from "@/lib/core";
import type { Category, MenuItem } from "@/lib/data";
import { unitNames } from "@/lib/stock";
import {
  deleteCategoryAction,
  deleteItemAction,
  saveCategoryAction,
  saveItemAction,
  setAvailableAction
} from "../../actions";
import { saveRecipeAction } from "../../stock-actions";
import { ConfirmDialog } from "./ConfirmDialog";
import { Dialog } from "./Dialog";

type DialogState =
  | { kind: "item"; item?: MenuItem; categoryId?: string }
  | { kind: "category"; category?: Category }
  | { kind: "delete-item"; item: MenuItem }
  | { kind: "delete-category"; category: Category };

export function MenuView({
  categories,
  items,
  manage,
  stock,
  recipes
}: {
  categories: Category[];
  items: MenuItem[];
  manage: boolean;
  stock: StockItem[];
  recipes: Record<string, RecipeLine[]>;
}) {
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [, startTransition] = useTransition();
  const [shown, setAvailability] = useOptimistic(items, (current, change: { id: string; available: boolean }) =>
    current.map((item) => (item.id === change.id ? { ...item, available: change.available } : item))
  );

  const search = query.trim().toLowerCase();
  const sections = useMemo(
    () =>
      categories
        .map((category) => ({
          category,
          items: shown.filter(
            (item) => item.category_id === category.id && (!search || item.name.toLowerCase().includes(search))
          )
        }))
        .filter((section) => !search || section.items.length > 0),
    [categories, shown, search]
  );

  function toggle(item: MenuItem) {
    const available = !item.available;
    setNotice("");
    startTransition(async () => {
      setAvailability({ id: item.id, available });
      const result = await setAvailableAction(item.id, available);
      if (result.error) setNotice(result.error);
    });
  }

  const close = () => setDialog(null);
  const done = (message: string) => {
    setNotice(message);
    close();
  };

  if (categories.length === 0) {
    return (
      <div className="mt-4">
        <div className="card p-6 text-center">
          <p className="font-medium">No menu yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
            {manage
              ? "Add a section first, like Starters, Mains or Coffee. Then you can add items to it."
              : "A manager needs to add sections and items before they show here."}
          </p>
          {manage && (
            <button type="button" className="btn btn-ink mt-4" onClick={() => setDialog({ kind: "category" })}>
              <Plus className="size-4" aria-hidden="true" />
              Add a section
            </button>
          )}
        </div>
        {dialog?.kind === "category" && <CategoryDialog category={dialog.category} onClose={close} onDone={done} />}
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="relative flex-1">
          <label htmlFor="menu-search" className="label">
            Search the menu
          </label>
          <Search className="pointer-events-none absolute bottom-3.5 left-3.5 size-4 text-muted" aria-hidden="true" />
          <input
            id="menu-search"
            type="search"
            className="field pl-10"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Type an item name"
            autoComplete="off"
          />
        </div>
        {manage && (
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-ghost flex-1 sm:flex-none"
              onClick={() => setDialog({ kind: "category" })}
            >
              Add section
            </button>
            <button
              type="button"
              className="btn btn-ink flex-1 sm:flex-none"
              onClick={() => setDialog({ kind: "item" })}
            >
              <Plus className="size-4" aria-hidden="true" />
              Add item
            </button>
          </div>
        )}
      </div>

      <p className="min-h-5 text-sm text-muted" role="status">
        {notice}
      </p>

      {sections.length === 0 && (
        <p className="card p-6 text-center text-sm text-muted">No item matches &quot;{query.trim()}&quot;.</p>
      )}

      {sections.map(({ category, items: dishes }) => (
        <section key={category.id} aria-labelledby={`section-${category.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id={`section-${category.id}`} className="text-lg font-semibold">
              {category.name}
            </h2>
            {manage && (
              <div className="flex gap-1">
                <button
                  type="button"
                  className="btn btn-ghost btn-small min-h-11"
                  onClick={() => setDialog({ kind: "category", category })}
                  aria-label={`Rename section ${category.name}`}
                >
                  <Pencil className="size-4" aria-hidden="true" />
                  Rename
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-small min-h-11"
                  onClick={() => setDialog({ kind: "delete-category", category })}
                  aria-label={`Delete section ${category.name}`}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  Delete
                </button>
              </div>
            )}
          </div>
          <ul className="card mt-2 divide-y divide-line">
            {dishes.length === 0 && (
              <li className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm text-muted">
                No items in this section yet.
                {manage && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small min-h-11"
                    onClick={() => setDialog({ kind: "item", categoryId: category.id })}
                  >
                    Add an item
                  </button>
                )}
              </li>
            )}
            {dishes.map((item) => (
              <li key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    {item.image_url && (
                      <DishImage
                        src={item.image_url}
                        size={56}
                        className={`size-14 shrink-0 rounded-xl object-cover ring-1 ring-line ${item.available ? "" : "opacity-55"}`}
                      />
                    )}
                    <VegMark veg={item.veg} className="mt-1" />
                    <div className="min-w-0">
                      <p className={`font-medium ${item.available ? "" : "text-muted"}`}>{item.name}</p>
                      {item.description && <p className="mt-0.5 text-sm text-muted">{item.description}</p>}
                      <p className="mt-1 text-sm font-semibold">
                        {formatPaise(item.price_paise)}
                        {!item.available && <span className="chip ml-2 align-middle">Sold out</span>}
                      </p>
                      {item.choices.length > 0 && (
                        <p className="mt-1 text-sm text-muted">
                          Choices: {item.choices.map((group) => group.name).join(", ")}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.available}
                    aria-label={`${item.name} is available`}
                    onClick={() => toggle(item)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full pr-1 text-sm font-medium"
                  >
                    <span
                      aria-hidden="true"
                      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${item.available ? "bg-veg" : "bg-muted/50"}`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${item.available ? "translate-x-5" : ""}`}
                      />
                    </span>
                    {item.available ? "Available" : "Sold out"}
                  </button>
                  {manage && (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost btn-small min-h-11"
                        onClick={() => setDialog({ kind: "item", item })}
                        aria-label={`Edit ${item.name}`}
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-small min-h-11"
                        onClick={() => setDialog({ kind: "delete-item", item })}
                        aria-label={`Delete ${item.name}`}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {dialog?.kind === "item" && (
        <ItemDialog
          item={dialog.item}
          categories={categories}
          categoryId={dialog.categoryId}
          stock={stock}
          recipe={dialog.item ? recipes[dialog.item.id] : undefined}
          onClose={close}
          onDone={done}
        />
      )}
      {dialog?.kind === "category" && <CategoryDialog category={dialog.category} onClose={close} onDone={done} />}
      {dialog?.kind === "delete-item" && (
        <ConfirmDialog
          title={`Delete ${dialog.item.name}?`}
          confirmLabel="Delete item"
          onClose={close}
          onConfirm={async () => {
            const result = await deleteItemAction(dialog.item.id);
            if (!result.error) setNotice(`${dialog.item.name} deleted.`);
            return result;
          }}
        >
          It will be removed from the menu. Past orders keep their record of it. To hide it for now, mark it sold out
          instead.
        </ConfirmDialog>
      )}
      {dialog?.kind === "delete-category" && (
        <ConfirmDialog
          title={`Delete the ${dialog.category.name} section?`}
          confirmLabel="Delete section"
          onClose={close}
          onConfirm={async () => {
            const result = await deleteCategoryAction(dialog.category.id);
            if (!result.error) setNotice(`${dialog.category.name} deleted.`);
            return result;
          }}
        >
          A section can only be deleted when it has no items. Move or delete its items first.
        </ConfirmDialog>
      )}
    </div>
  );
}

function CategoryDialog({
  category,
  onClose,
  onDone
}: {
  category?: Category;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  return (
    <Dialog title={category ? "Rename section" : "Add a section"} onClose={onClose}>
      <CategoryForm category={category} onClose={onClose} onDone={onDone} />
    </Dialog>
  );
}

function CategoryForm({
  category,
  onClose,
  onDone
}: {
  category?: Category;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [state, action, pending] = useActionState(saveCategoryAction, {
    error: ""
  });
  useEffect(() => {
    if (state.done) onDone(state.done);
  }, [state, onDone]);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      className="mt-4 space-y-4"
    >
      <input type="hidden" name="id" value={category?.id ?? ""} />
      <div>
        <label htmlFor="category-name" className="label">
          Section name
        </label>
        <input
          id="category-name"
          name="name"
          className="field"
          defaultValue={category?.name ?? ""}
          maxLength={60}
          required
          placeholder="For example, Starters"
        />
      </div>
      {state.error && (
        <p className="text-sm text-nonveg" role="alert">
          {state.error}
        </p>
      )}
      <FormButtons pending={pending} onClose={onClose} label={category ? "Save name" : "Add section"} />
    </form>
  );
}

function ItemDialog({
  item,
  categories,
  categoryId,
  stock,
  recipe,
  onClose,
  onDone
}: {
  item?: MenuItem;
  categories: Category[];
  categoryId?: string;
  stock: StockItem[];
  recipe?: RecipeLine[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  return (
    <Dialog title={item ? `Edit ${item.name}` : "Add an item"} onClose={onClose}>
      <ItemForm item={item} categories={categories} categoryId={categoryId} onClose={onClose} onDone={onDone} />
      {item && <RecipeEditor itemId={item.id} stock={stock} recipe={recipe ?? []} />}
    </Dialog>
  );
}

function ItemForm({
  item,
  categories,
  categoryId,
  onClose,
  onDone
}: {
  item?: MenuItem;
  categories: Category[];
  categoryId?: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [state, action, pending] = useActionState(saveItemAction, {
    error: ""
  });
  useEffect(() => {
    if (state.done) onDone(state.done);
  }, [state, onDone]);
  const isVeg = item ? item.veg : true;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      className="mt-4 space-y-4"
    >
      <input type="hidden" name="id" value={item?.id ?? ""} />
      <div>
        <label htmlFor="item-name" className="label">
          Item name
        </label>
        <input id="item-name" name="name" className="field" defaultValue={item?.name ?? ""} maxLength={80} required />
      </div>
      <div>
        <label htmlFor="item-description" className="label">
          Description (optional)
        </label>
        <textarea
          id="item-description"
          name="description"
          className="field min-h-20 py-2.5"
          defaultValue={item?.description ?? ""}
          maxLength={240}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="item-category" className="label">
            Section
          </label>
          <select
            id="item-category"
            name="category_id"
            className="field"
            defaultValue={item?.category_id ?? categoryId ?? categories[0]?.id}
            required
          >
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="item-price" className="label">
            Price in rupees
          </label>
          <input
            id="item-price"
            name="price"
            className="field"
            inputMode="decimal"
            defaultValue={item ? String(item.price_paise / 100) : ""}
            placeholder="250"
            required
          />
        </div>
      </div>
      <div>
        <label htmlFor="item-image" className="label">
          Picture link (optional)
        </label>
        <input
          id="item-image"
          name="image_url"
          className="field"
          type="url"
          inputMode="url"
          defaultValue={item?.image_url ?? ""}
          maxLength={500}
          placeholder="https://"
          aria-describedby="item-image-hint"
        />
        <p id="item-image-hint" className="mt-1 text-sm text-muted">
          A square photo works best. Paste a link that starts with https://.
        </p>
      </div>
      <div>
        <label htmlFor="item-choices" className="label">
          Choices (optional)
        </label>
        <textarea
          id="item-choices"
          name="choices"
          className="field min-h-24 py-2.5"
          defaultValue={item ? choicesToText(item.choices) : ""}
          maxLength={2500}
          placeholder={"Size: Regular, Large +40\nMilk: Regular, Oat milk +50\nExtras (any): Extra shot +40"}
          aria-describedby="item-choices-hint"
        />
        <div id="item-choices-hint" className="mt-1 space-y-1 text-sm text-muted">
          <p>
            One choice per line: its name, a colon, then the options separated by commas. Add +40 after an option that
            costs ₹40 more. Guests must pick one option from each line.
          </p>
          <p>
            Write (optional) after the name to let guests skip it: &quot;Sauce (optional): Mint, Tamarind&quot;. Write
            (any) to let them pick as many as they like: &quot;Extras (any): Extra shot +40, Cheese +30&quot;.
          </p>
        </div>
      </div>
      <fieldset>
        <legend className="label">Type</legend>
        <div className="flex gap-2">
          <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-xl border border-line px-3.5 has-[:checked]:border-ink">
            <input type="radio" name="veg" value="veg" defaultChecked={isVeg} className="accent-ink" />
            <VegMark veg />
            Veg
          </label>
          <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-xl border border-line px-3.5 has-[:checked]:border-ink">
            <input type="radio" name="veg" value="nonveg" defaultChecked={!isVeg} className="accent-ink" />
            <VegMark veg={false} />
            Non-veg
          </label>
        </div>
      </fieldset>
      {state.error && (
        <p className="text-sm text-nonveg" role="alert">
          {state.error}
        </p>
      )}
      <FormButtons pending={pending} onClose={onClose} label={item ? "Save item" : "Add item"} />
    </form>
  );
}

type RecipeRow = { key: number; stockItemId: string; quantity: string };

function RecipeEditor({ itemId, stock, recipe }: { itemId: string; stock: StockItem[]; recipe: RecipeLine[] }) {
  const router = useRouter();
  const [nextKey, setNextKey] = useState(recipe.length);
  const [rows, setRows] = useState<RecipeRow[]>(() =>
    recipe.map((line, index) => ({ key: index, stockItemId: line.stock_item_id, quantity: String(line.quantity) }))
  );
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const units = new Map(stock.map((entry) => [entry.id, entry.unit]));

  function change(key: number, values: Partial<RecipeRow>) {
    setMessage("");
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...values } : row)));
  }

  function add() {
    const first = stock[0];
    if (!first) return;
    setMessage("");
    setRows((current) => [...current, { key: nextKey, stockItemId: first.id, quantity: "" }]);
    setNextKey(nextKey + 1);
  }

  function save() {
    setError("");
    setMessage("");
    start(async () => {
      const result = await saveRecipeAction(
        itemId,
        rows.map((row) => ({ stockItemId: row.stockItemId, quantity: row.quantity }))
      );
      if (result.error) setError(result.error);
      else {
        setMessage("Recipe saved.");
        router.refresh();
      }
    });
  }

  return (
    <section className="mt-6 border-t border-line pt-4" aria-labelledby="recipe-heading">
      <h3 id="recipe-heading" className="font-semibold">
        Stock used per portion
      </h3>
      <p className="mt-1 text-sm text-muted">
        Each portion sold takes this from stock. Leave empty if you don&apos;t track this dish.
      </p>
      {stock.length === 0 ? (
        <p className="mt-3 text-sm">
          You have no stock items yet.{" "}
          <Link href="/admin/inventory" className="font-medium underline">
            Add them on the Stock page
          </Link>
          .
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {rows.map((row, index) => {
            const unit = units.get(row.stockItemId);
            return (
              <div key={row.key} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <label htmlFor={`recipe-item-${row.key}`} className="label">
                    Stock item {index + 1}
                  </label>
                  <select
                    id={`recipe-item-${row.key}`}
                    className="field"
                    value={row.stockItemId}
                    onChange={(event) => change(row.key, { stockItemId: event.target.value })}
                  >
                    {stock.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                      </option>
                    ))}
                    {!unit && <option value={row.stockItemId}>Item no longer tracked</option>}
                  </select>
                </div>
                <div className="w-24 shrink-0">
                  <label htmlFor={`recipe-qty-${row.key}`} className="label">
                    Quantity
                  </label>
                  <input
                    id={`recipe-qty-${row.key}`}
                    className="field"
                    inputMode="decimal"
                    value={row.quantity}
                    onChange={(event) => change(row.key, { quantity: event.target.value })}
                    autoComplete="off"
                  />
                </div>
                <span className="flex min-h-11 w-12 shrink-0 items-center text-sm text-muted">
                  {unit ? unitNames[unit] : ""}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-small min-h-11"
                  onClick={() => {
                    setMessage("");
                    setRows((current) => current.filter((entry) => entry.key !== row.key));
                  }}
                  aria-label={`Remove stock item ${index + 1}`}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-ghost btn-small min-h-11" onClick={add}>
              <Plus className="size-4" aria-hidden="true" />
              Add a stock item
            </button>
            <button type="button" className="btn btn-ink btn-small min-h-11" onClick={save} disabled={pending}>
              {pending ? "Saving…" : "Save recipe"}
            </button>
          </div>
          <p className="text-sm text-muted empty:hidden" aria-live="polite">
            {message}
          </p>
          <p className="text-sm text-nonveg empty:hidden" role="alert">
            {error}
          </p>
        </div>
      )}
    </section>
  );
}

function FormButtons({ pending, onClose, label }: { pending: boolean; onClose: () => void; label: string }) {
  return (
    <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
      <button type="button" className="btn btn-ghost" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" className="btn btn-ink" disabled={pending}>
        {pending ? "Saving…" : label}
      </button>
    </div>
  );
}
