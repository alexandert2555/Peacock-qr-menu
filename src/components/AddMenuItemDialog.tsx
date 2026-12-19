import { useMemo, useRef, useState } from "react";
import { adminSupabase } from "@/integrations/supabase/adminClient";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, Download, Loader2, Plus, Upload } from "lucide-react";
import { ImageUrlsEditor } from "@/components/ImageUrlsEditor";
import { OrderNeighborPreview } from "@/components/DisplayOrderDialog";
import { getCategoryOrderSummary } from "@/lib/displayOrder";

type MenuRow = Database["public"]["Tables"]["menu_items"]["Row"];
type MenuInsert = Database["public"]["Tables"]["menu_items"]["Insert"];

export type CategoryOption = {
  en: string;
  cn: string;
};

interface AddMenuItemDialogProps {
  existingRows: MenuRow[];
  existingCategories: CategoryOption[];
  nextDisplayOrder: number;
  onItemsAdded: (items: MenuRow[]) => void;
}

const REQUIRED_COLUMNS = ["category_en", "category_cn", "name_en", "name_cn", "price"] as const;

const CSV_TEMPLATE = [
  "category_en,category_cn,name_en,name_cn,price,ingredients_en,ingredients_cn,image_urls,display_order,is_available",
  'Meat,肉,Kung Pao Chicken,宫保鸡丁,13.50,"Chicken, peanuts, dried chili","鸡肉、花生、干辣椒",https://example.com/img1.jpg|https://example.com/img2.jpg,,true',
  'Vegetables,蔬菜,Stir-Fried Bok Choy,清炒小白菜,8.50,"Baby bok choy, garlic","小白菜、大蒜",,,true',
].join("\n");

const parseImageUrls = (raw: string): string[] => {
  if (!raw.trim()) return [];
  // Split on newlines, pipes, semicolons, or comma followed by whitespace
  // so URLs containing bare commas (e.g. wixstatic w_1960,h_1150) stay intact.
  return raw
    .split(/\r?\n|\||;|,\s+/)
    .map((url) => url.trim())
    .filter(Boolean);
};

const parseDelimitedRows = (text: string, delimiter: string): string[][] => {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i++;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell.trim() !== ""));
};

type BulkParseResult = {
  validItems: MenuInsert[];
  errors: string[];
  hasHeader: boolean;
  delimiter: "," | "\t" | null;
};

const parseBulkInput = (rawText: string, startingOrder: number): BulkParseResult => {
  const cleaned = rawText.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    return { validItems: [], errors: [], hasHeader: false, delimiter: null };
  }

  const firstLine = cleaned.split(/\r?\n/, 1)[0] || "";
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter: "," | "\t" = tabCount > commaCount ? "\t" : ",";

  const matrix = parseDelimitedRows(cleaned, delimiter);
  if (matrix.length === 0) {
    return { validItems: [], errors: [], hasHeader: false, delimiter };
  }

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const missingColumns = REQUIRED_COLUMNS.filter((col) => !headers.includes(col));
  if (missingColumns.length > 0) {
    return {
      validItems: [],
      errors: [
        `Missing required header column${missingColumns.length > 1 ? "s" : ""}: ${missingColumns.join(", ")}.`,
      ],
      hasHeader: false,
      delimiter,
    };
  }

  const colIndex = new Map<string, number>();
  headers.forEach((h, idx) => {
    colIndex.set(h, idx);
  });

  const getCell = (row: string[], key: string): string => {
    const idx = colIndex.get(key);
    if (idx === undefined || idx >= row.length) return "";
    return row[idx].trim();
  };

  const validItems: MenuInsert[] = [];
  const errors: string[] = [];
  let nextOrder = startingOrder;

  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    const lineNum = i + 1;

    const category_en = getCell(row, "category_en");
    const category_cn = getCell(row, "category_cn");
    const name_en = getCell(row, "name_en");
    const name_cn = getCell(row, "name_cn");
    const rawPrice = getCell(row, "price").replace(/^[£$]/, "").trim();
    const ingredients_en = getCell(row, "ingredients_en");
    const ingredients_cn = getCell(row, "ingredients_cn");
    const image_urls = parseImageUrls(getCell(row, "image_urls"));
    const final_image_urls = image_urls.length > 0 ? image_urls : ["/placeholder.svg"];
    const rawOrder = getCell(row, "display_order");
    const rawAvailable = getCell(row, "is_available").toLowerCase();

    const rowErrors: string[] = [];
    if (!category_en) rowErrors.push("missing category_en");
    if (!category_cn) rowErrors.push("missing category_cn");
    if (!name_en) rowErrors.push("missing name_en");
    if (!name_cn) rowErrors.push("missing name_cn");

    const price = Number(rawPrice);
    if (rawPrice === "" || !Number.isFinite(price) || price < 0) {
      rowErrors.push(`invalid price "${rawPrice}"`);
    }

    let display_order: number;
    if (rawOrder === "") {
      display_order = nextOrder++;
    } else {
      const parsedOrder = Number(rawOrder);
      if (!Number.isInteger(parsedOrder)) {
        rowErrors.push(`invalid display_order "${rawOrder}"`);
        display_order = nextOrder++;
      } else {
        display_order = parsedOrder;
        if (parsedOrder >= nextOrder) {
          nextOrder = parsedOrder + 1;
        }
      }
    }

    let is_available = true;
    if (rawAvailable !== "") {
      if (["true", "yes", "y", "1"].includes(rawAvailable)) {
        is_available = true;
      } else if (["false", "no", "n", "0"].includes(rawAvailable)) {
        is_available = false;
      } else {
        rowErrors.push(`invalid is_available "${rawAvailable}"`);
      }
    }

    if (rowErrors.length > 0) {
      errors.push(`Row ${lineNum}: ${rowErrors.join(", ")}`);
      continue;
    }

    validItems.push({
      category_en,
      category_cn,
      name_en,
      name_cn,
      price,
      ingredients_en: ingredients_en || null,
      ingredients_cn: ingredients_cn || null,
      image_urls: final_image_urls,
      display_order,
      is_available,
    });
  }

  return { validItems, errors, hasHeader: true, delimiter };
};

const formatInsertError = (message: string): string => {
  if (/row-level security|permission denied|42501/i.test(message)) {
    return `${message} — Make sure Supabase RLS has an INSERT policy on public.menu_items for authenticated users.`;
  }
  return message;
};

export const AddMenuItemDialog = ({
  existingRows,
  existingCategories,
  nextDisplayOrder,
  onItemsAdded,
}: AddMenuItemDialogProps) => {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"single" | "bulk">("single");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Single item state
  const [categoryEn, setCategoryEn] = useState("");
  const [categoryCn, setCategoryCn] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [nameCn, setNameCn] = useState("");
  const [price, setPrice] = useState("");
  const [ingredientsEn, setIngredientsEn] = useState("");
  const [ingredientsCn, setIngredientsCn] = useState("");
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [orderMode, setOrderMode] = useState<"end" | "custom">("end");
  const [displayOrder, setDisplayOrder] = useState("");
  const [isAvailable, setIsAvailable] = useState(true);
  const [singleSubmitting, setSingleSubmitting] = useState(false);
  const [singleError, setSingleError] = useState<string | null>(null);

  // Bulk item state
  const [bulkText, setBulkText] = useState("");
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const categoryOrderSummary = useMemo(
    () => getCategoryOrderSummary(existingRows, categoryEn),
    [existingRows, categoryEn],
  );

  const parsedCustomOrder = useMemo(() => {
    const trimmed = displayOrder.trim();
    if (trimmed === "") return null;
    const num = Number(trimmed);
    return Number.isInteger(num) ? num : null;
  }, [displayOrder]);

  const bulkParsed = useMemo(
    () => parseBulkInput(bulkText, nextDisplayOrder),
    [bulkText, nextDisplayOrder],
  );

  const resetSingleForm = () => {
    setCategoryEn("");
    setCategoryCn("");
    setNameEn("");
    setNameCn("");
    setPrice("");
    setIngredientsEn("");
    setIngredientsCn("");
    setImageUrls([]);
    setOrderMode("end");
    setDisplayOrder("");
    setIsAvailable(true);
    setSingleError(null);
  };

  const resetBulkForm = () => {
    setBulkText("");
    setBulkError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleCategoryEnChange = (value: string) => {
    setCategoryEn(value);
    const match = existingCategories.find((cat) => cat.en.toLowerCase() === value.trim().toLowerCase());
    if (match && !categoryCn.trim()) {
      setCategoryCn(match.cn);
    }
  };

  const handleCategoryCnChange = (value: string) => {
    setCategoryCn(value);
    const match = existingCategories.find((cat) => cat.cn === value.trim());
    if (match && !categoryEn.trim()) {
      setCategoryEn(match.en);
    }
  };

  const applyQuickCategory = (cat: CategoryOption) => {
    setCategoryEn(cat.en);
    setCategoryCn(cat.cn);
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSingleError(null);

    const trimmedCatEn = categoryEn.trim();
    const trimmedCatCn = categoryCn.trim();
    const trimmedNameEn = nameEn.trim();
    const trimmedNameCn = nameCn.trim();
    const parsedPrice = Number(price.trim().replace(/^[£$]/, ""));

    if (!trimmedCatEn || !trimmedCatCn || !trimmedNameEn || !trimmedNameCn) {
      setSingleError("Please fill in English and Chinese names and categories.");
      return;
    }

    if (price.trim() === "" || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setSingleError("Please enter a valid non-negative price.");
      return;
    }

    let parsedOrder = nextDisplayOrder;
    if (orderMode === "custom") {
      if (displayOrder.trim() === "") {
        setSingleError("Enter a custom display order number or switch back to 'End of menu'.");
        return;
      }
      const candidate = Number(displayOrder.trim());
      if (!Number.isInteger(candidate)) {
        setSingleError("Display order must be a whole number.");
        return;
      }
      parsedOrder = candidate;
    }

    setSingleSubmitting(true);
    const cleanedImages = imageUrls.map((url) => url.trim()).filter(Boolean);
    const payload: MenuInsert = {
      category_en: trimmedCatEn,
      category_cn: trimmedCatCn,
      name_en: trimmedNameEn,
      name_cn: trimmedNameCn,
      price: parsedPrice,
      ingredients_en: ingredientsEn.trim() || null,
      ingredients_cn: ingredientsCn.trim() || null,
      image_urls: cleanedImages.length > 0 ? cleanedImages : ["/placeholder.svg"],
      display_order: parsedOrder,
      is_available: isAvailable,
    };

    const { data, error } = await adminSupabase
      .from("menu_items")
      .insert(payload)
      .select()
      .single();

    setSingleSubmitting(false);

    if (error) {
      setSingleError(formatInsertError(error.message));
      return;
    }

    if (data) {
      onItemsAdded([data]);
      toast.success(`Added "${data.name_en}"`);
      resetSingleForm();
      setOpen(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setBulkText(reader.result);
      }
    };
    reader.onerror = () => {
      setBulkError("Failed to read the selected file.");
    };
    reader.readAsText(file, "UTF-8");
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob(["\uFEFF" + CSV_TEMPLATE], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "peacock-menu-template.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleBulkSubmit = async () => {
    setBulkError(null);
    if (bulkParsed.validItems.length === 0) {
      setBulkError("No valid items to add.");
      return;
    }

    setBulkSubmitting(true);
    const { data, error } = await adminSupabase
      .from("menu_items")
      .insert(bulkParsed.validItems)
      .select();

    setBulkSubmitting(false);

    if (error) {
      setBulkError(formatInsertError(error.message));
      return;
    }

    const added = data || [];
    onItemsAdded(added);
    toast.success(`Added ${added.length} menu item${added.length === 1 ? "" : "s"}`);
    resetBulkForm();
    setOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setSingleError(null);
          setBulkError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus className="h-4 w-4 mr-1" />
          Add Items
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add Menu Items</DialogTitle>
          <DialogDescription>
            Add a single dish or import multiple dishes at once from CSV or pasted Excel / Google Sheets rows.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as "single" | "bulk")}
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="single">Single Item</TabsTrigger>
            <TabsTrigger value="bulk">Bulk Add (CSV / Paste)</TabsTrigger>
          </TabsList>

          <TabsContent value="single" className="mt-4">
            <form onSubmit={handleSingleSubmit} className="space-y-4">
              {existingCategories.length > 0 && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Quick-pick existing category</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {existingCategories.map((cat) => (
                      <Button
                        key={`${cat.en}-${cat.cn}`}
                        type="button"
                        variant={
                          categoryEn.trim() === cat.en && categoryCn.trim() === cat.cn
                            ? "default"
                            : "outline"
                        }
                        size="sm"
                        className="h-7 text-xs rounded-full"
                        onClick={() => applyQuickCategory(cat)}
                      >
                        {cat.en} / {cat.cn}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="add-category-en">Category (English) *</Label>
                  <Input
                    id="add-category-en"
                    list="category-en-options"
                    value={categoryEn}
                    onChange={(e) => handleCategoryEnChange(e.target.value)}
                    placeholder="e.g. Meat"
                    required
                    disabled={singleSubmitting}
                  />
                  <datalist id="category-en-options">
                    {existingCategories.map((cat) => (
                      <option key={cat.en} value={cat.en} />
                    ))}
                  </datalist>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="add-category-cn">Category (Chinese) *</Label>
                  <Input
                    id="add-category-cn"
                    list="category-cn-options"
                    value={categoryCn}
                    onChange={(e) => handleCategoryCnChange(e.target.value)}
                    placeholder="e.g. 肉"
                    required
                    disabled={singleSubmitting}
                  />
                  <datalist id="category-cn-options">
                    {existingCategories.map((cat) => (
                      <option key={cat.cn} value={cat.cn} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="add-name-en">Name (English) *</Label>
                  <Input
                    id="add-name-en"
                    value={nameEn}
                    onChange={(e) => setNameEn(e.target.value)}
                    placeholder="e.g. Kung Pao Chicken"
                    required
                    disabled={singleSubmitting}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="add-name-cn">Name (Chinese) *</Label>
                  <Input
                    id="add-name-cn"
                    value={nameCn}
                    onChange={(e) => setNameCn(e.target.value)}
                    placeholder="e.g. 宫保鸡丁"
                    required
                    disabled={singleSubmitting}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div className="space-y-1.5">
                  <Label htmlFor="add-price">Price (£) *</Label>
                  <Input
                    id="add-price"
                    type="number"
                    step="0.01"
                    min="0"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="13.50"
                    required
                    disabled={singleSubmitting}
                  />
                </div>
                <label className="flex items-center gap-2 h-10 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isAvailable}
                    onChange={(e) => setIsAvailable(e.target.checked)}
                    disabled={singleSubmitting}
                  />
                  <span className="text-sm font-medium">Available on menu</span>
                </label>
              </div>

              <div className="rounded-md border bg-muted/30 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="text-sm font-medium">Display Order (menu position)</Label>
                  {categoryOrderSummary && (
                    <span className="text-xs text-muted-foreground">
                      {categoryEn.trim()} currently uses #{categoryOrderSummary.min}–#{categoryOrderSummary.max} ({categoryOrderSummary.count} item{categoryOrderSummary.count === 1 ? "" : "s"})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={orderMode === "end" ? "default" : "outline"}
                    onClick={() => setOrderMode("end")}
                    disabled={singleSubmitting}
                    className="h-8 text-xs"
                  >
                    End of menu (#{nextDisplayOrder}) — Recommended
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={orderMode === "custom" ? "default" : "outline"}
                    onClick={() => {
                      setOrderMode("custom");
                      if (!displayOrder.trim()) {
                        setDisplayOrder(String(nextDisplayOrder));
                      }
                    }}
                    disabled={singleSubmitting}
                    className="h-8 text-xs"
                  >
                    Custom number
                  </Button>
                </div>

                {orderMode === "end" ? (
                  <p className="text-xs text-muted-foreground">
                    Automatically placed at the end of the menu as <strong>#{nextDisplayOrder}</strong> — no need to remember past order numbers. You can always move it later from the admin table.
                  </p>
                ) : (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center gap-2">
                      <Input
                        id="add-order"
                        type="number"
                        step="1"
                        value={displayOrder}
                        onChange={(e) => setDisplayOrder(e.target.value)}
                        placeholder={String(nextDisplayOrder)}
                        disabled={singleSubmitting}
                        className="w-32 font-mono h-8 text-sm"
                      />
                      <span className="text-xs text-muted-foreground">
                        Lower numbers appear first.
                      </span>
                    </div>
                    {parsedCustomOrder !== null && (
                      <OrderNeighborPreview
                        rows={existingRows}
                        targetOrder={parsedCustomOrder}
                        itemName={nameEn.trim() || "New item"}
                      />
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="add-ingredients-en">Ingredients / Description (EN)</Label>
                  <Textarea
                    id="add-ingredients-en"
                    value={ingredientsEn}
                    onChange={(e) => setIngredientsEn(e.target.value)}
                    placeholder="Optional description in English"
                    rows={2}
                    disabled={singleSubmitting}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="add-ingredients-cn">Ingredients / Description (CN)</Label>
                  <Textarea
                    id="add-ingredients-cn"
                    value={ingredientsCn}
                    onChange={(e) => setIngredientsCn(e.target.value)}
                    placeholder="Optional description in Chinese"
                    rows={2}
                    disabled={singleSubmitting}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Images (optional — defaults to placeholder)</Label>
                <ImageUrlsEditor
                  value={imageUrls}
                  onChange={setImageUrls}
                  disabled={singleSubmitting}
                />
              </div>

              {singleError && (
                <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                  <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <span>{singleError}</span>
                </div>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={resetSingleForm} disabled={singleSubmitting}>
                  Clear
                </Button>
                <Button type="submit" disabled={singleSubmitting}>
                  {singleSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                      Adding...
                    </>
                  ) : (
                    "Add Item"
                  )}
                </Button>
              </DialogFooter>
            </form>
          </TabsContent>

          <TabsContent value="bulk" className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,text/csv,text/tab-separated-values"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={bulkSubmitting}
                >
                  <Upload className="h-4 w-4 mr-1" />
                  Upload CSV / TSV
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadTemplate}
                  disabled={bulkSubmitting}
                >
                  <Download className="h-4 w-4 mr-1" />
                  Download Template
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setBulkError(null);
                    setBulkText(CSV_TEMPLATE);
                  }}
                  disabled={bulkSubmitting}
                >
                  Load Example
                </Button>
              </div>
              {bulkText.trim() && (
                <Button type="button" variant="ghost" size="sm" onClick={resetBulkForm} disabled={bulkSubmitting}>
                  Clear
                </Button>
              )}
            </div>

            <div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground space-y-1">
              <p>
                <strong>Required columns:</strong>{" "}
                <code>category_en</code>, <code>category_cn</code>, <code>name_en</code>,{" "}
                <code>name_cn</code>, <code>price</code>
              </p>
              <p>
                <strong>Optional columns:</strong>{" "}
                <code>ingredients_en</code>, <code>ingredients_cn</code>, <code>image_urls</code> (separate multiple URLs with <code>|</code> or <code>;</code>),{" "}
                <code>display_order</code> (auto-assigned from {nextDisplayOrder} if blank),{" "}
                <code>is_available</code> (defaults to <code>true</code>)
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bulk-csv-input">Paste CSV or spreadsheet rows (with header row)</Label>
              <Textarea
                id="bulk-csv-input"
                value={bulkText}
                onChange={(e) => {
                  setBulkText(e.target.value);
                  setBulkError(null);
                }}
                placeholder={CSV_TEMPLATE}
                rows={7}
                className="font-mono text-xs"
                disabled={bulkSubmitting}
              />
            </div>

            {bulkText.trim() && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="inline-flex items-center gap-1 text-green-700">
                    <CheckCircle2 className="h-4 w-4" />
                    {bulkParsed.validItems.length} valid row{bulkParsed.validItems.length === 1 ? "" : "s"}
                  </span>
                  {bulkParsed.errors.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-destructive">
                      <AlertCircle className="h-4 w-4" />
                      {bulkParsed.errors.length} issue{bulkParsed.errors.length === 1 ? "" : "s"}
                    </span>
                  )}
                  {bulkParsed.delimiter && (
                    <span className="text-xs text-muted-foreground">
                      Detected format: {bulkParsed.delimiter === "\t" ? "TSV (tab-separated)" : "CSV (comma-separated)"}
                    </span>
                  )}
                </div>

                {bulkParsed.errors.length > 0 && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive space-y-1 max-h-32 overflow-y-auto">
                    {bulkParsed.errors.map((err, idx) => (
                      <div key={idx}>{err}</div>
                    ))}
                  </div>
                )}

                {bulkParsed.validItems.length > 0 && (
                  <div className="border rounded-md overflow-auto max-h-56">
                    <table className="w-full text-xs">
                      <thead className="bg-muted sticky top-0">
                        <tr className="border-b">
                          <th className="text-left py-2 px-2">Category</th>
                          <th className="text-left py-2 px-2">Name</th>
                          <th className="text-left py-2 px-2">Price</th>
                          <th className="text-left py-2 px-2">Images</th>
                          <th className="text-left py-2 px-2">Order</th>
                          <th className="text-left py-2 px-2">Show</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bulkParsed.validItems.map((item, idx) => (
                          <tr key={`${item.name_en}-${idx}`} className="border-b last:border-b-0">
                            <td className="py-1.5 px-2 whitespace-nowrap">
                              {item.category_en} / {item.category_cn}
                            </td>
                            <td className="py-1.5 px-2">
                              <div className="font-medium">{item.name_en}</div>
                              <div className="text-muted-foreground">{item.name_cn}</div>
                            </td>
                            <td className="py-1.5 px-2 whitespace-nowrap">
                              £{Number(item.price).toFixed(2)}
                            </td>
                            <td className="py-1.5 px-2">{item.image_urls?.length ?? 0}</td>
                            <td className="py-1.5 px-2">{item.display_order}</td>
                            <td className="py-1.5 px-2">{item.is_available ? "Yes" : "No"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {bulkError && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <span>{bulkError}</span>
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                onClick={() => void handleBulkSubmit()}
                disabled={bulkSubmitting || bulkParsed.validItems.length === 0}
              >
                {bulkSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                    Adding...
                  </>
                ) : (
                  `Add ${bulkParsed.validItems.length} Item${bulkParsed.validItems.length === 1 ? "" : "s"}`
                )}
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};
