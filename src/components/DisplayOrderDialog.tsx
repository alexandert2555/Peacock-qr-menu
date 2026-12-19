import { useMemo, useState } from "react";
import { adminSupabase } from "@/integrations/supabase/adminClient";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpToLine,
  Loader2,
  Lock,
} from "lucide-react";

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

interface OrderNeighborPreviewProps {
  rows: MenuRow[];
  targetOrder: number;
  itemName: string;
  excludeId?: string;
}

export const OrderNeighborPreview = ({
  rows,
  targetOrder,
  itemName,
  excludeId,
}: OrderNeighborPreviewProps) => {
  const context = useMemo(
    () => getOrderContext(rows, targetOrder, excludeId),
    [rows, targetOrder, excludeId],
  );

  return (
    <div className="space-y-2">
      <div className="rounded-md border bg-muted/30 p-2.5 text-xs space-y-1.5">
        <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
          Position preview
        </div>
        <div className="flex items-center justify-between gap-2 text-muted-foreground">
          <span className="truncate">
            Before:{" "}
            {context.prevItem
              ? `${context.prevItem.name_en} (${context.prevItem.name_cn})`
              : "None (first item)"}
          </span>
          {context.prevItem && (
            <span className="font-mono flex-shrink-0">#{context.prevItem.display_order}</span>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 rounded bg-primary/10 text-primary px-2 py-1 font-medium">
          <span className="truncate">This item: {itemName || "New item"}</span>
          <span className="font-mono flex-shrink-0">#{targetOrder}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-muted-foreground">
          <span className="truncate">
            After:{" "}
            {context.nextItem
              ? `${context.nextItem.name_en} (${context.nextItem.name_cn})`
              : "None (last item)"}
          </span>
          {context.nextItem && (
            <span className="font-mono flex-shrink-0">#{context.nextItem.display_order}</span>
          )}
        </div>
      </div>

      {context.conflicts.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            Order <strong>#{targetOrder}</strong> is already used by{" "}
            <strong>
              {context.conflicts.map((c) => `"${c.name_en}"`).join(", ")}
            </strong>
            . Items sharing the same number can appear in an unpredictable order.
          </span>
        </div>
      )}
    </div>
  );
};

interface DisplayOrderDialogProps {
  target: MenuRow | null;
  allRows: MenuRow[];
  onClose: () => void;
  onUpdated: (updatedRows: MenuRow[]) => void;
}

export const DisplayOrderDialog = ({
  target,
  allRows,
  onClose,
  onUpdated,
}: DisplayOrderDialogProps) => {
  const currentOrder = target?.display_order ?? 0;
  const [orderInput, setOrderInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initializedForId, setInitializedForId] = useState<string | null>(null);

  if (target && initializedForId !== target.id) {
    setInitializedForId(target.id);
    setOrderInput(String(target.display_order ?? 0));
    setError(null);
  } else if (!target && initializedForId !== null) {
    setInitializedForId(null);
  }

  const parsedOrder = useMemo(() => {
    const trimmed = orderInput.trim();
    if (trimmed === "") return null;
    const num = Number(trimmed);
    return Number.isInteger(num) ? num : null;
  }, [orderInput]);

  const context = useMemo(() => {
    if (!target || parsedOrder === null) return null;
    return getOrderContext(allRows, parsedOrder, target.id);
  }, [allRows, target, parsedOrder]);

  const menuBounds = useMemo(() => {
    if (!target) return { min: 1, end: 1 };
    const base = getOrderContext(allRows, currentOrder, target.id);
    return {
      min: Math.max(0, base.minOrder - 1),
      end: base.endOrder,
    };
  }, [allRows, target, currentOrder]);

  const categorySummary = useMemo(
    () => (target ? getCategoryOrderSummary(allRows, target.category_en) : null),
    [allRows, target],
  );

  const singleConflict =
    context && context.conflicts.length === 1 ? context.conflicts[0] : null;

  const hasChange = parsedOrder !== null && parsedOrder !== currentOrder;

  const handleClose = () => {
    if (saving) return;
    setError(null);
    onClose();
  };

  const formatUpdateError = (msg: string): string => {
    if (/row-level security|permission denied|42501/i.test(msg)) {
      return `${msg} — Make sure Supabase RLS has an UPDATE policy on public.menu_items for authenticated users.`;
    }
    return msg;
  };

  const handleSaveOrder = async () => {
    if (!target) return;
    if (parsedOrder === null) {
      setError("Please enter a whole number.");
      return;
    }
    if (parsedOrder === currentOrder) {
      onClose();
      return;
    }

    setSaving(true);
    setError(null);

    const { data, error: updateError } = await adminSupabase
      .from("menu_items")
      .update({ display_order: parsedOrder })
      .eq("id", target.id)
      .select()
      .single();

    setSaving(false);

    if (updateError) {
      const msg = formatUpdateError(updateError.message);
      setError(msg);
      toast.error(msg);
      return;
    }

    if (data) {
      onUpdated([data]);
      toast.success(`Updated order for "${data.name_en}" to #${parsedOrder}.`);
      onClose();
    }
  };

  const handleSwapOrder = async () => {
    if (!target || !singleConflict || parsedOrder === null) return;

    setSaving(true);
    setError(null);

    const { data: updatedTarget, error: err1 } = await adminSupabase
      .from("menu_items")
      .update({ display_order: parsedOrder })
      .eq("id", target.id)
      .select()
      .single();

    if (err1 || !updatedTarget) {
      setSaving(false);
      const msg = formatUpdateError(err1?.message || "Failed to update item order.");
      setError(msg);
      toast.error(msg);
      return;
    }

    const { data: updatedOther, error: err2 } = await adminSupabase
      .from("menu_items")
      .update({ display_order: currentOrder })
      .eq("id", singleConflict.id)
      .select()
      .single();

    if (err2 || !updatedOther) {
      // Revert the first row so we don't leave a duplicate order
      await adminSupabase
        .from("menu_items")
        .update({ display_order: currentOrder })
        .eq("id", target.id);
      setSaving(false);
      const msg = formatUpdateError(
        err2?.message || "Swap failed and the first item was reverted.",
      );
      setError(msg);
      toast.error(msg);
      return;
    }

    setSaving(false);
    onUpdated([updatedTarget, updatedOther]);
    toast.success(
      `Swapped "${target.name_en}" (#${parsedOrder}) and "${singleConflict.name_en}" (#${currentOrder}).`,
    );
    onClose();
  };

  return (
    <Dialog
      open={!!target}
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-muted-foreground" />
            Change Display Order
          </DialogTitle>
          <DialogDescription>
            Lower numbers appear first on the menu. Order is locked in the table so it cannot change by accident.
          </DialogDescription>
        </DialogHeader>

        {target && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-md border bg-muted/40 p-3">
              <img
                src={target.image_urls?.[0] || "/placeholder.svg"}
                alt={target.name_en}
                className="w-11 h-11 rounded object-cover flex-shrink-0 bg-muted"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = "/placeholder.svg";
                }}
              />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-sm truncate">{target.name_en}</div>
                <div className="text-xs text-muted-foreground truncate">{target.name_cn}</div>
                <div className="text-xs text-muted-foreground">
                  {target.category_en}
                  {categorySummary
                    ? ` (items #${categorySummary.min}–#${categorySummary.max})`
                    : ""}
                </div>
              </div>
              <div className="text-right flex-shrink-0">
                <div className="text-[10px] uppercase text-muted-foreground">Current</div>
                <div className="font-mono font-bold text-base">#{currentOrder}</div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="change-display-order">New Display Order</Label>
                <div className="flex gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    disabled={saving}
                    onClick={() => {
                      setOrderInput(String(menuBounds.min));
                      setError(null);
                    }}
                  >
                    <ArrowUpToLine className="h-3 w-3 mr-1" />
                    First (#{menuBounds.min})
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    disabled={saving}
                    onClick={() => {
                      setOrderInput(String(menuBounds.end));
                      setError(null);
                    }}
                  >
                    <ArrowDownToLine className="h-3 w-3 mr-1" />
                    End (#{menuBounds.end})
                  </Button>
                </div>
              </div>
              <Input
                id="change-display-order"
                type="number"
                step="1"
                value={orderInput}
                onChange={(e) => {
                  setOrderInput(e.target.value);
                  setError(null);
                }}
                disabled={saving}
                className="font-mono"
              />
            </div>

            {parsedOrder !== null && (
              <OrderNeighborPreview
                rows={allRows}
                targetOrder={parsedOrder}
                itemName={target.name_en}
                excludeId={target.id}
              />
            )}

            {singleConflict && hasChange && (
              <div className="rounded-md border border-primary/30 bg-primary/5 p-3 space-y-2">
                <p className="text-xs text-foreground">
                  <strong>Recommended:</strong> Swap positions so no two items share #{parsedOrder}:
                </p>
                <ul className="text-xs text-muted-foreground space-y-0.5 font-mono">
                  <li>
                    {target.name_en}: #{currentOrder} → #{parsedOrder}
                  </li>
                  <li>
                    {singleConflict.name_en}: #{parsedOrder} → #{currentOrder}
                  </li>
                </ul>
                <Button
                  type="button"
                  size="sm"
                  className="w-full"
                  onClick={() => void handleSwapOrder()}
                  disabled={saving}
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                      Swapping...
                    </>
                  ) : (
                    <>
                      <ArrowLeftRight className="h-4 w-4 mr-1" />
                      Swap with "{singleConflict.name_en}"
                    </>
                  )}
                </Button>
              </div>
            )}

            {error && <p className="text-xs text-destructive font-medium">{error}</p>}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={handleClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={singleConflict && hasChange ? "outline" : "default"}
            onClick={() => void handleSaveOrder()}
            disabled={saving || !hasChange}
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                Saving...
              </>
            ) : singleConflict && hasChange ? (
              `Set #${parsedOrder} Anyway`
            ) : (
              "Confirm & Save"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
