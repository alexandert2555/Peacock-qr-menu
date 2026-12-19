import { useEffect, useMemo, useState, useCallback } from "react";
import { adminSupabase } from "@/integrations/supabase/adminClient";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import {
  Check,
  X,
  Loader2,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
  Trash2,
  Eye,
  EyeOff,
  AlertTriangle,
  Lock,
  LogOut,
  RefreshCw,
  ExternalLink,
} from "lucide-react";
import { AddMenuItemDialog, type CategoryOption } from "@/components/AddMenuItemDialog";
import { ImageUrlsCell } from "@/components/ImageUrlsEditor";
import { DisplayOrderDialog } from "@/components/DisplayOrderDialog";

type MenuRow = Database["public"]["Tables"]["menu_items"]["Row"];

type RowEditState = {
  name_en: string;
  name_cn: string;
  image_urls: string[];
  is_available: boolean;
  price: number;
};

const toEditState = (row: MenuRow): RowEditState => ({
  name_en: row.name_en,
  name_cn: row.name_cn,
  image_urls: [...(row.image_urls || [])],
  is_available: !!row.is_available,
  price: row.price,
});

const areUrlArraysEqual = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((url, idx) => url === b[idx]);

const formatRlsHint = (action: "DELETE" | "UPDATE", message: string): string => {
  if (/row-level security|permission denied|42501/i.test(message)) {
    return `${message} — Make sure Supabase RLS has a ${action} policy on public.menu_items for authenticated users.`;
  }
  return message;
};

const Admin = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [adminEmail, setAdminEmail] = useState<string>("");
  const [adminName, setAdminName] = useState<string>("");
  const [rows, setRows] = useState<MenuRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, RowEditState>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [saveStatus, setSaveStatus] = useState<Record<string, "success" | "error" | null>>({});
  const [sortField, setSortField] = useState<"name" | "display_order" | "is_available">("display_order");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [searchQuery, setSearchQuery] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState<"all" | "shown" | "hidden">("all");

  // Safe delete modal state
  const [deleteTarget, setDeleteTarget] = useState<MenuRow | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Locked display order modal state
  const [orderTarget, setOrderTarget] = useState<MenuRow | null>(null);

  useEffect(() => {
    const syncUser = (user: { email?: string | null; user_metadata?: Record<string, unknown> } | null | undefined) => {
      const emailAddr = user?.email ?? "";
      setAdminEmail(emailAddr);
      const metaName =
        (typeof user?.user_metadata?.full_name === "string" && user.user_metadata.full_name.trim()) ||
        (typeof user?.user_metadata?.name === "string" && user.user_metadata.name.trim()) ||
        "";
      if (metaName) {
        setAdminName(metaName);
      } else if (emailAddr) {
        const localPart = emailAddr.split("@")[0] ?? "";
        const formatted = localPart
          .split(/[._-]+/)
          .filter(Boolean)
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(" ");
        setAdminName(formatted || "Admin");
      } else {
        setAdminName("");
      }
    };

    adminSupabase.auth.getSession().then(({ data }) => {
      setIsLoggedIn(!!data.session);
      syncUser(data.session?.user);
      setSessionReady(true);
    });
    const { data: sub } = adminSupabase.auth.onAuthStateChange((_event, session) => {
      setIsLoggedIn(!!session);
      syncUser(session?.user);
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!isLoggedIn) return;
    void fetchRows();
  }, [isLoggedIn]);

  const fetchRows = async () => {
    setLoading(true);
    const { data, error } = await adminSupabase
      .from("menu_items")
      .select("*")
      .order("display_order", { ascending: true });
    if (error) {
      console.error(error);
      toast.error(`Failed to load menu items: ${error.message}`);
    } else if (data) {
      setRows(data);
      const initialEdits: Record<string, RowEditState> = {};
      data.forEach((row) => {
        initialEdits[row.id] = toEditState(row);
      });
      setEdits(initialEdits);
    }
    setLoading(false);
  };

  const onLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setLoggingIn(true);
    const { error } = await adminSupabase.auth.signInWithPassword({ email: email.trim(), password });
    setLoggingIn(false);
    if (error) setAuthError(error.message);
  };

  const onLogout = async () => {
    setLoggingOut(true);
    try {
      const { error } = await adminSupabase.auth.signOut();
      if (error) {
        console.warn("Global signOut failed, clearing local session:", error.message);
        await adminSupabase.auth.signOut({ scope: "local" });
      }
    } catch (err) {
      console.warn("SignOut error, clearing local session:", err);
      await adminSupabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    } finally {
      setIsLoggedIn(false);
      setAdminEmail("");
      setAdminName("");
      setRows([]);
      setEdits({});
      setSearchQuery("");
      setPassword("");
      setAuthError(null);
      setLoggingOut(false);
      toast.success("Logged out.");
    }
  };

  const updateRowEdit = useCallback((row: MenuRow, patch: Partial<RowEditState>) => {
    setEdits((prev) => ({
      ...prev,
      [row.id]: {
        ...(prev[row.id] ?? toEditState(row)),
        ...patch,
      },
    }));
  }, []);

  const saveRow = useCallback(async (id: string) => {
    const edit = edits[id];
    if (!edit) return;

    const trimmedNameEn = edit.name_en.trim();
    const trimmedNameCn = edit.name_cn.trim();
    if (!trimmedNameEn || !trimmedNameCn) {
      toast.error("Both English and Chinese names are required.");
      setSaveStatus((prev) => ({ ...prev, [id]: "error" }));
      return;
    }

    if (!Number.isFinite(edit.price) || edit.price < 0) {
      toast.error("Price must be a valid non-negative number.");
      setSaveStatus((prev) => ({ ...prev, [id]: "error" }));
      return;
    }

    setSaving((prev) => ({ ...prev, [id]: true }));
    setSaveStatus((prev) => ({ ...prev, [id]: null }));

    const cleanedUrls = edit.image_urls.map((s) => s.trim()).filter(Boolean);
    const imageUrlsArray = cleanedUrls.length > 0 ? cleanedUrls : ["/placeholder.svg"];

    const { data, error } = await adminSupabase
      .from("menu_items")
      .update({
        name_en: trimmedNameEn,
        name_cn: trimmedNameCn,
        image_urls: imageUrlsArray,
        is_available: edit.is_available,
        price: edit.price,
      })
      .eq("id", id)
      .select()
      .single();

    setSaving((prev) => ({ ...prev, [id]: false }));

    if (error) {
      console.error("Error updating row:", error);
      toast.error(formatRlsHint("UPDATE", error.message));
      setSaveStatus((prev) => ({ ...prev, [id]: "error" }));
      setTimeout(() => {
        setSaveStatus((prev) => ({ ...prev, [id]: null }));
      }, 3000);
    } else if (data) {
      setSaveStatus((prev) => ({ ...prev, [id]: "success" }));
      setRows((prev) => prev.map((r) => (r.id === id ? data : r)));
      setEdits((prev) => ({ ...prev, [id]: toEditState(data) }));
      setTimeout(() => {
        setSaveStatus((prev) => ({ ...prev, [id]: null }));
      }, 2000);
    }
  }, [edits]);

  const existingCategories = useMemo<CategoryOption[]>(() => {
    const map = new Map<string, CategoryOption>();
    for (const row of rows) {
      const key = `${row.category_en}::${row.category_cn}`;
      if (!map.has(key)) {
        map.set(key, { en: row.category_en, cn: row.category_cn });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.en.localeCompare(b.en));
  }, [rows]);

  const nextDisplayOrder = useMemo(() => {
    if (rows.length === 0) return 1;
    const maxOrder = rows.reduce(
      (max, row) => (typeof row.display_order === "number" && row.display_order > max ? row.display_order : max),
      0,
    );
    return maxOrder + 1;
  }, [rows]);

  const handleItemsAdded = useCallback((newItems: MenuRow[]) => {
    if (newItems.length === 0) return;
    setRows((prev) => [...prev, ...newItems]);
    setEdits((prev) => {
      const next = { ...prev };
      for (const item of newItems) {
        next[item.id] = toEditState(item);
      }
      return next;
    });
  }, []);

  const handleOrdersUpdated = useCallback((updatedRows: MenuRow[]) => {
    if (updatedRows.length === 0) return;
    const byId = new Map(updatedRows.map((row) => [row.id, row]));
    setRows((prev) => prev.map((row) => byId.get(row.id) ?? row));
  }, []);

  const adminInitials = useMemo(() => {
    const source = adminName || adminEmail || "A";
    const parts = source.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }, [adminName, adminEmail]);

  const availabilityCounts = useMemo(() => {
    let shown = 0;
    let hidden = 0;
    for (const row of rows) {
      if (row.is_available) {
        shown++;
      } else {
        hidden++;
      }
    }
    return { all: rows.length, shown, hidden };
  }, [rows]);

  const filteredAndSortedRows = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = rows.filter((row) => {
      if (availabilityFilter === "shown" && !row.is_available) return false;
      if (availabilityFilter === "hidden" && row.is_available) return false;
      if (!query) return true;
      const edit = edits[row.id];
      const haystack = [
        row.name_en,
        row.name_cn,
        edit?.name_en ?? "",
        edit?.name_cn ?? "",
        row.category_en,
        row.category_cn,
        row.ingredients_en ?? "",
        row.ingredients_cn ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });

    filtered.sort((a, b) => {
      let comparison = 0;

      if (sortField === "name") {
        comparison = a.name_en.localeCompare(b.name_en);
      } else if (sortField === "display_order") {
        const orderA = a.display_order ?? 999999;
        const orderB = b.display_order ?? 999999;
        comparison = orderA - orderB;
      } else if (sortField === "is_available") {
        const availableA = a.is_available ? 1 : 0;
        const availableB = b.is_available ? 1 : 0;
        comparison = availableB - availableA; // true first
      }

      return sortDirection === "asc" ? comparison : -comparison;
    });
    return filtered;
  }, [rows, edits, searchQuery, availabilityFilter, sortField, sortDirection]);

  const handleSort = useCallback((field: "name" | "display_order" | "is_available") => {
    if (sortField === field) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  }, [sortField, sortDirection]);

  const updateAvailability = useCallback(async (row: MenuRow, isAvailable: boolean) => {
    const id = row.id;
    updateRowEdit(row, { is_available: isAvailable });

    setSaving((prev) => ({ ...prev, [id]: true }));
    setSaveStatus((prev) => ({ ...prev, [id]: null }));

    const { data, error } = await adminSupabase
      .from("menu_items")
      .update({ is_available: isAvailable })
      .eq("id", id)
      .select()
      .single();

    setSaving((prev) => ({ ...prev, [id]: false }));

    if (error) {
      console.error("Error updating availability:", error);
      toast.error(formatRlsHint("UPDATE", error.message));
      setSaveStatus((prev) => ({ ...prev, [id]: "error" }));
      updateRowEdit(row, { is_available: !isAvailable });
      setTimeout(() => {
        setSaveStatus((prev) => ({ ...prev, [id]: null }));
      }, 3000);
    } else if (data) {
      setSaveStatus((prev) => ({ ...prev, [id]: "success" }));
      setRows((prev) => prev.map((r) => (r.id === id ? data : r)));
      setTimeout(() => {
        setSaveStatus((prev) => ({ ...prev, [id]: null }));
      }, 2000);
    }
  }, [updateRowEdit]);

  const openDeleteDialog = useCallback((row: MenuRow) => {
    setDeleteTarget(row);
    setDeleteConfirmText("");
    setDeleteError(null);
  }, []);

  const closeDeleteDialog = useCallback(() => {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteConfirmText("");
    setDeleteError(null);
  }, [deleting]);

  const handleHideInstead = useCallback(async () => {
    if (!deleteTarget) return;
    await updateAvailability(deleteTarget, false);
    toast.success(`Hidden "${deleteTarget.name_en}" instead of deleting it.`);
    setDeleteTarget(null);
    setDeleteConfirmText("");
    setDeleteError(null);
  }, [deleteTarget, updateAvailability]);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    if (deleteConfirmText.trim() !== deleteTarget.name_en.trim()) {
      setDeleteError(`Please type "${deleteTarget.name_en}" exactly to confirm deletion.`);
      return;
    }

    setDeleting(true);
    setDeleteError(null);

    const { error } = await adminSupabase
      .from("menu_items")
      .delete()
      .eq("id", deleteTarget.id);

    setDeleting(false);

    if (error) {
      const msg = formatRlsHint("DELETE", error.message);
      setDeleteError(msg);
      toast.error(msg);
      return;
    }

    const deletedId = deleteTarget.id;
    const deletedName = deleteTarget.name_en;
    setRows((prev) => prev.filter((r) => r.id !== deletedId));
    setEdits((prev) => {
      const next = { ...prev };
      delete next[deletedId];
      return next;
    });
    setDeleteTarget(null);
    setDeleteConfirmText("");
    toast.success(`Deleted "${deletedName}".`);
  }, [deleteTarget, deleteConfirmText]);

  const table = useMemo(() => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b">
            <th className="text-left py-3 px-2 w-24">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleSort("display_order")}
                className="h-auto p-0 font-semibold hover:bg-transparent"
              >
                Order
                {sortField === "display_order" ? (
                  sortDirection === "asc" ? (
                    <ArrowUp className="ml-1 h-3 w-3" />
                  ) : (
                    <ArrowDown className="ml-1 h-3 w-3" />
                  )
                ) : (
                  <ArrowUpDown className="ml-1 h-3 w-3 opacity-50" />
                )}
              </Button>
            </th>
            <th className="text-left py-3 px-2 w-16">Preview</th>
            <th className="text-left py-3 px-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleSort("name")}
                className="h-auto p-0 font-semibold hover:bg-transparent"
              >
                Name (EN / CN)
                {sortField === "name" ? (
                  sortDirection === "asc" ? (
                    <ArrowUp className="ml-1 h-3 w-3" />
                  ) : (
                    <ArrowDown className="ml-1 h-3 w-3" />
                  )
                ) : (
                  <ArrowUpDown className="ml-1 h-3 w-3 opacity-50" />
                )}
              </Button>
            </th>
            <th className="text-left py-3 px-2">Images</th>
            <th className="text-left py-3 px-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleSort("is_available")}
                className="h-auto p-0 font-semibold hover:bg-transparent"
              >
                Show/Hide
                {sortField === "is_available" ? (
                  sortDirection === "asc" ? (
                    <ArrowUp className="ml-1 h-3 w-3" />
                  ) : (
                    <ArrowDown className="ml-1 h-3 w-3" />
                  )
                ) : (
                  <ArrowUpDown className="ml-1 h-3 w-3 opacity-50" />
                )}
              </Button>
            </th>
            <th className="text-left py-3 px-2">Price (£)</th>
            <th className="text-left py-3 px-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {filteredAndSortedRows.length === 0 ? (
            <tr>
              <td colSpan={7} className="py-10 text-center text-muted-foreground">
                {searchQuery.trim()
                  ? `No menu items match "${searchQuery.trim()}".`
                  : "No menu items found."}
              </td>
            </tr>
          ) : (
            filteredAndSortedRows.map((row) => {
              const edit = edits[row.id] ?? toEditState(row);
              const isSaving = saving[row.id];
              const status = saveStatus[row.id];
              const hasChanges =
                edit.name_en !== row.name_en ||
                edit.name_cn !== row.name_cn ||
                !areUrlArraysEqual(edit.image_urls, row.image_urls || []) ||
                edit.is_available !== !!row.is_available ||
                edit.price !== row.price;

              const previewUrls = edit.image_urls;
              const firstImage = previewUrls.length > 0 ? previewUrls[0] : "/placeholder.svg";

              return (
                <tr key={row.id} className="border-b align-top">
                  <td className="py-3 px-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 px-2 font-mono text-xs gap-1 whitespace-nowrap"
                      onClick={() => setOrderTarget(row)}
                      disabled={isSaving}
                      title="Order is locked to prevent accidental changes. Click to edit."
                    >
                      <Lock className="h-3 w-3 text-muted-foreground" />
                      #{row.display_order ?? 0}
                    </Button>
                  </td>
                  <td className="py-3 px-2">
                    <div className="w-12 h-12 rounded overflow-hidden bg-muted flex-shrink-0">
                      <img
                        src={firstImage}
                        alt={row.name_en}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = "/placeholder.svg";
                        }}
                      />
                    </div>
                  </td>
                  <td className="py-3 px-2 min-w-[240px] space-y-1.5">
                    <Input
                      value={edit.name_en}
                      onChange={(e) => updateRowEdit(row, { name_en: e.target.value })}
                      placeholder="English name"
                      aria-label={`English name for ${row.name_en}`}
                      className="h-8 text-sm font-medium"
                      disabled={isSaving}
                    />
                    <Input
                      value={edit.name_cn}
                      onChange={(e) => updateRowEdit(row, { name_cn: e.target.value })}
                      placeholder="中文名称"
                      aria-label={`Chinese name for ${row.name_en}`}
                      className="h-8 text-xs"
                      disabled={isSaving}
                    />
                    <div className="text-[11px] text-muted-foreground">
                      {row.category_en} / {row.category_cn}
                    </div>
                  </td>
                  <td className="py-3 px-2 min-w-[240px]">
                    <ImageUrlsCell
                      value={edit.image_urls}
                      onChange={(urls) => updateRowEdit(row, { image_urls: urls })}
                      itemName={edit.name_en || row.name_en}
                      disabled={isSaving}
                    />
                  </td>
                  <td className="py-3 px-2">
                    <input
                      type="checkbox"
                      checked={edit.is_available}
                      onChange={(e) => void updateAvailability(row, e.target.checked)}
                      disabled={isSaving}
                      aria-label={`Toggle availability for ${row.name_en}`}
                    />
                  </td>
                  <td className="py-3 px-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={edit.price}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateRowEdit(row, { price: isNaN(val) ? row.price : val });
                      }}
                      disabled={isSaving}
                      className="w-20 h-8 text-sm border rounded px-2 bg-background"
                    />
                  </td>
                  <td className="py-3 px-2">
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        onClick={() => void saveRow(row.id)}
                        disabled={isSaving || !hasChanges}
                        className="min-w-[72px]"
                      >
                        {isSaving ? (
                          <>
                            <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                            Saving...
                          </>
                        ) : (
                          "Save"
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => openDeleteDialog(row)}
                        disabled={isSaving}
                        className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        title={`Delete "${row.name_en}"`}
                        aria-label={`Delete ${row.name_en}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                      {status === "success" && (
                        <Check className="h-4 w-4 text-green-500 flex-shrink-0" />
                      )}
                      {status === "error" && (
                        <X className="h-4 w-4 text-red-500 flex-shrink-0" />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  ), [
    filteredAndSortedRows,
    searchQuery,
    edits,
    saving,
    saveStatus,
    saveRow,
    updateRowEdit,
    updateAvailability,
    openDeleteDialog,
    sortField,
    sortDirection,
    handleSort,
  ]);

  if (!sessionReady) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-background via-background to-muted/40 p-4">
        <Card className="w-full max-w-md p-6 sm:p-8 space-y-6 shadow-sm">
          <div className="text-center space-y-3">
            <img
              src="https://static.wixstatic.com/media/0f97bf_7a606b6e0a27475c8a3e4af0d40c70fb~mv2.png"
              alt="Peacock London"
              className="h-12 mx-auto object-contain"
            />
            <div className="space-y-1">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                Menu Management
              </h1>
              <p className="text-sm text-muted-foreground">
                Sign in to manage Peacock London menu items
              </p>
            </div>
          </div>

          <form className="space-y-4" onSubmit={onLogin}>
            <div className="space-y-1.5">
              <Label htmlFor="admin-email">Email</Label>
              <Input
                id="admin-email"
                type="email"
                autoComplete="email"
                placeholder="admin@peacocklondon.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loggingIn}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-password">Password</Label>
              <div className="relative">
                <Input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loggingIn}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  tabIndex={-1}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
            {authError && (
              <p className="text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-md px-3 py-2">
                {authError}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={loggingIn}>
              {loggingIn ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Signing in...
                </>
              ) : (
                "Sign In"
              )}
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  const deleteMatch = deleteTarget
    ? deleteConfirmText.trim() === deleteTarget.name_en.trim()
    : false;

  return (
    <div className="min-h-screen bg-background">
      {/* Sticky Professional Admin Header */}
      <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur-md shadow-sm">
        <div className="container mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="https://static.wixstatic.com/media/0f97bf_7a606b6e0a27475c8a3e4af0d40c70fb~mv2.png"
              alt="Peacock London"
              className="h-9 md:h-10 object-contain flex-shrink-0"
            />
            <div className="h-7 w-px bg-border hidden sm:block" />
            <div className="min-w-0">
              <h1 className="text-base md:text-lg font-semibold leading-tight tracking-tight text-foreground">
                Menu Management
              </h1>
              <p className="text-xs text-muted-foreground leading-tight">
                Peacock London Admin
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2 pr-2 sm:pr-3 border-r border-border">
              <div className="w-8 h-8 rounded-full bg-primary/10 text-primary border border-primary/20 flex items-center justify-center text-xs font-semibold flex-shrink-0">
                {adminInitials}
              </div>
              <div className="leading-tight text-left sm:text-right">
                <div className="text-xs sm:text-sm font-medium text-foreground max-w-[120px] sm:max-w-none truncate">
                  {adminName || "Admin"}
                </div>
                {adminEmail && (
                  <div className="hidden sm:block text-[11px] text-muted-foreground max-w-[180px] truncate">
                    {adminEmail}
                  </div>
                )}
              </div>
            </div>

            <Button
              variant="ghost"
              size="sm"
              className="h-10 text-muted-foreground hover:text-foreground"
              asChild
              title="Open live menu in a new tab"
            >
              <a href="/menu" target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4 mr-1.5" />
                Live Menu
              </a>
            </Button>

            <AddMenuItemDialog
              existingRows={rows}
              existingCategories={existingCategories}
              nextDisplayOrder={nextDisplayOrder}
              onItemsAdded={handleItemsAdded}
            />
            <Button
              variant="outline"
              size="sm"
              className="h-10"
              onClick={() => void fetchRows()}
              disabled={loading}
              title="Refresh menu items"
            >
              <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-10 border-destructive/30 text-destructive hover:bg-destructive hover:text-destructive-foreground hover:border-destructive"
              onClick={() => void onLogout()}
              disabled={loggingOut}
              title="Sign out"
            >
              {loggingOut ? (
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
              ) : (
                <LogOut className="h-4 w-4 mr-1.5" />
              )}
              {loggingOut ? "Logging out..." : "Logout"}
            </Button>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6">

      {/* Search Bar & Show/Hide Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1">
          <div className="relative w-full sm:max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by name (EN/CN), category, or ingredients..."
              className="pl-9 pr-9 bg-background"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="inline-flex items-center rounded-md border bg-muted/40 p-1 gap-1 self-start sm:self-auto">
            {(
              [
                { value: "all", label: "All", count: availabilityCounts.all },
                { value: "shown", label: "Shown", count: availabilityCounts.shown },
                { value: "hidden", label: "Hidden", count: availabilityCounts.hidden },
              ] as const
            ).map((option) => (
              <Button
                key={option.value}
                type="button"
                size="sm"
                variant={availabilityFilter === option.value ? "default" : "ghost"}
                onClick={() => setAvailabilityFilter(option.value)}
                className="h-7 px-2.5 text-xs"
              >
                {option.label} ({option.count})
              </Button>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Showing {filteredAndSortedRows.length} of {rows.length} item{rows.length === 1 ? "" : "s"}
        </p>
      </div>

      <Card className="p-4">
        {loading ? (
          <p className="text-muted-foreground">Loading...</p>
        ) : (
          table
        )}
      </Card>
      <p className="text-xs text-muted-foreground mt-3">
        Note: Use "Add Items" to create single or bulk items (new items default to the end of the menu automatically). Display order is locked behind the "#N" button so it cannot change by accident. For existing items, edit names, images (click "Manage"), or price and click "Save". Availability checkboxes save automatically.
      </p>

      {/* Locked Display Order Modal */}
      <DisplayOrderDialog
        target={orderTarget}
        allRows={rows}
        onClose={() => setOrderTarget(null)}
        onUpdated={handleOrdersUpdated}
      />

      {/* Safeguarded Delete Confirmation Dialog */}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) closeDeleteDialog();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              Permanently Delete Menu Item?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  This will <strong className="text-foreground">permanently delete</strong> the item from Supabase. This cannot be undone.
                </p>
                {deleteTarget && (
                  <div className="flex items-center gap-3 rounded-md border bg-muted/40 p-3">
                    <img
                      src={deleteTarget.image_urls?.[0] || "/placeholder.svg"}
                      alt={deleteTarget.name_en}
                      className="w-12 h-12 rounded object-cover flex-shrink-0 bg-muted"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = "/placeholder.svg";
                      }}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground truncate">
                        {deleteTarget.name_en}
                      </div>
                      <div className="text-xs truncate">{deleteTarget.name_cn}</div>
                      <div className="text-xs">
                        {deleteTarget.category_en} / {deleteTarget.category_cn} · £{Number(deleteTarget.price).toFixed(2)}
                      </div>
                    </div>
                  </div>
                )}
                {deleteTarget && (
                  <div className="space-y-1.5">
                    <Label htmlFor="confirm-delete-name" className="text-foreground">
                      Type <strong>{deleteTarget.name_en}</strong> to confirm:
                    </Label>
                    <Input
                      id="confirm-delete-name"
                      value={deleteConfirmText}
                      onChange={(e) => {
                        setDeleteConfirmText(e.target.value);
                        setDeleteError(null);
                      }}
                      placeholder={deleteTarget.name_en}
                      autoComplete="off"
                      disabled={deleting}
                    />
                  </div>
                )}
                {deleteError && (
                  <p className="text-xs text-destructive font-medium">{deleteError}</p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2 sm:gap-0">
            <AlertDialogCancel onClick={closeDeleteDialog} disabled={deleting}>
              Cancel
            </AlertDialogCancel>
            {deleteTarget?.is_available && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleHideInstead()}
                disabled={deleting}
              >
                <EyeOff className="h-4 w-4 mr-1" />
                Hide Instead
              </Button>
            )}
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
              disabled={deleting || !deleteMatch}
            >
              {deleting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                  Deleting...
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4 mr-1" />
                  Permanently Delete
                </>
              )}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </main>
    </div>
  );
};

export default Admin;
