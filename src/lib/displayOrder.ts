import type { Database } from "@/integrations/supabase/types";

type MenuRow = Database["public"]["Tables"]["menu_items"]["Row"];

export type OrderContext = {
  conflicts: MenuRow[];
  prevItem: MenuRow | null;
  nextItem: MenuRow | null;
  maxOrder: number;
  minOrder: number;
  endOrder: number;
};

export const getOrderContext = (
  rows: MenuRow[],
  targetOrder: number,
  excludeId?: string,
): OrderContext => {
  const others = rows
    .filter((r) => r.id !== excludeId)
    .sort((a, b) => (a.display_order ?? 999999) - (b.display_order ?? 999999));

  const numericOrders = others
    .map((r) => r.display_order)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));

  const maxOrder = numericOrders.length > 0 ? Math.max(...numericOrders) : 0;
  const minOrder = numericOrders.length > 0 ? Math.min(...numericOrders) : 1;

  const conflicts = others.filter((r) => r.display_order === targetOrder);

  let prevItem: MenuRow | null = null;
  let nextItem: MenuRow | null = null;

  for (const r of others) {
    if (typeof r.display_order !== "number") continue;
    if (r.display_order < targetOrder) {
      prevItem = r;
    } else if (r.display_order > targetOrder && !nextItem) {
      nextItem = r;
    }
  }

  return {
    conflicts,
    prevItem,
    nextItem,
    maxOrder,
    minOrder,
    endOrder: maxOrder + 1,
  };
};

export const getCategoryOrderSummary = (
  rows: MenuRow[],
  categoryEn: string,
): { count: number; min: number; max: number } | null => {
  const trimmed = categoryEn.trim().toLowerCase();
  if (!trimmed) return null;
  const matching = rows.filter(
    (r) =>
      r.category_en.trim().toLowerCase() === trimmed &&
      typeof r.display_order === "number" &&
      Number.isFinite(r.display_order),
  );
  if (matching.length === 0) return null;
  const orders = matching.map((r) => r.display_order as number);
  return {
    count: matching.length,
    min: Math.min(...orders),
    max: Math.max(...orders),
  };
};
