/** The familiar Indian food mark: a green square with a dot for veg, a red square with a triangle for non-veg. */
export function VegMark({ veg, className = "" }: { veg: boolean; className?: string }) {
  return (
    <span
      role="img"
      aria-label={veg ? "Veg" : "Non-veg"}
      className={`inline-grid size-4 shrink-0 place-items-center rounded-[3px] border-[1.5px] ${veg ? "border-veg" : "border-nonveg"} ${className}`}
    >
      {veg ? (
        <span className="size-2 rounded-full bg-veg" />
      ) : (
        <span className="size-0 border-x-[4px] border-b-[7px] border-x-transparent border-b-nonveg" />
      )}
    </span>
  );
}
