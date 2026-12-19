import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  ArrowDown,
  ArrowUp,
  ImagePlus,
  Images,
  Plus,
  Trash2,
} from "lucide-react";

const isValidImageUrl = (url: string): boolean => {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

interface ImageUrlsEditorProps {
  value: string[];
  onChange: (urls: string[]) => void;
  disabled?: boolean;
}

export const ImageUrlsEditor = ({
  value,
  onChange,
  disabled = false,
}: ImageUrlsEditorProps) => {
  const [newUrl, setNewUrl] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [brokenIndexes, setBrokenIndexes] = useState<Record<string, boolean>>({});

  const handleAdd = () => {
    const trimmed = newUrl.trim();
    if (!trimmed) {
      setAddError("Paste an image URL first.");
      return;
    }
    if (!isValidImageUrl(trimmed)) {
      setAddError("Enter a valid URL starting with https://, http://, or /.");
      return;
    }
    onChange([...value, trimmed]);
    setNewUrl("");
    setAddError(null);
  };

  const handleUpdateAt = (index: number, nextUrl: string) => {
    const next = [...value];
    next[index] = nextUrl;
    onChange(next);
  };

  const handleRemoveAt = (index: number) => {
    onChange(value.filter((_, idx) => idx !== index));
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div className="space-y-3">
      {value.length === 0 ? (
        <div className="rounded-md border border-dashed bg-muted/30 p-4 text-center text-xs text-muted-foreground">
          No images added yet. Leaving this empty will use the default placeholder image (<code>/placeholder.svg</code>).
        </div>
      ) : (
        <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
          {value.map((url, idx) => {
            const isCover = idx === 0;
            const trimmed = url.trim();
            const isBroken = !!trimmed && !!brokenIndexes[trimmed];

            return (
              <div
                key={`img-${idx}`}
                className="flex items-start gap-2.5 rounded-md border bg-card p-2"
              >
                <div className="relative w-14 h-14 rounded overflow-hidden border bg-muted flex-shrink-0">
                  <img
                    src={trimmed || "/placeholder.svg"}
                    alt={`Image ${idx + 1}`}
                    className="w-full h-full object-cover"
                    onLoad={() => {
                      if (trimmed && brokenIndexes[trimmed]) {
                        setBrokenIndexes((prev) => ({ ...prev, [trimmed]: false }));
                      }
                    }}
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = "/placeholder.svg";
                      if (trimmed) {
                        setBrokenIndexes((prev) => ({ ...prev, [trimmed]: true }));
                      }
                    }}
                  />
                  {isCover && (
                    <span className="absolute bottom-0 inset-x-0 bg-primary/90 text-primary-foreground text-[9px] font-medium text-center leading-tight py-0.5">
                      Cover
                    </span>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Image {idx + 1}
                      {isCover ? " (shown on menu card)" : ""}
                    </span>
                    {isBroken && (
                      <span className="text-[11px] text-destructive">
                        Preview failed
                      </span>
                    )}
                  </div>
                  <Input
                    value={url}
                    onChange={(e) => handleUpdateAt(idx, e.target.value)}
                    placeholder="https://example.com/photo.jpg"
                    className="h-8 text-xs"
                    disabled={disabled}
                    aria-label={`Image URL ${idx + 1}`}
                  />
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-0.5 pt-4 flex-shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => handleMove(idx, -1)}
                    disabled={disabled || idx === 0}
                    title="Move up"
                    aria-label={`Move image ${idx + 1} up`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => handleMove(idx, 1)}
                    disabled={disabled || idx === value.length - 1}
                    title="Move down"
                    aria-label={`Move image ${idx + 1} down`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                    onClick={() => handleRemoveAt(idx)}
                    disabled={disabled}
                    title="Remove image"
                    aria-label={`Remove image ${idx + 1}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex gap-2">
          <Input
            value={newUrl}
            onChange={(e) => {
              setNewUrl(e.target.value);
              if (addError) setAddError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAdd();
              }
            }}
            placeholder="Paste image URL (https://...)"
            className="h-9 text-sm"
            disabled={disabled}
            aria-label="New image URL"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleAdd}
            disabled={disabled || !newUrl.trim()}
            className="h-9 px-3 flex-shrink-0"
          >
            <Plus className="h-4 w-4 mr-1" />
            Add URL
          </Button>
        </div>
        {addError && <p className="text-xs text-destructive">{addError}</p>}
      </div>
    </div>
  );
};

interface ImageUrlsCellProps {
  value: string[];
  onChange: (urls: string[]) => void;
  itemName: string;
  disabled?: boolean;
}

export const ImageUrlsCell = ({
  value,
  onChange,
  itemName,
  disabled = false,
}: ImageUrlsCellProps) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(value);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraft(value);
    }
    setOpen(nextOpen);
  };

  const handleApply = () => {
    const cleaned = draft.map((u) => u.trim()).filter(Boolean);
    onChange(cleaned);
    setOpen(false);
  };

  const visibleThumbs = value.slice(0, 3);
  const extraCount = value.length - visibleThumbs.length;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <div className="flex items-center gap-2.5">
        {value.length > 0 ? (
          <div className="flex items-center -space-x-2">
            {visibleThumbs.map((url, idx) => (
              <div
                key={`${url}-${idx}`}
                className="w-8 h-8 rounded border-2 border-background bg-muted overflow-hidden flex-shrink-0"
                title={`Image ${idx + 1}`}
              >
                <img
                  src={url}
                  alt={`${itemName} ${idx + 1}`}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = "/placeholder.svg";
                  }}
                />
              </div>
            ))}
            {extraCount > 0 && (
              <div className="w-8 h-8 rounded border-2 border-background bg-muted flex items-center justify-center text-[10px] font-medium text-muted-foreground">
                +{extraCount}
              </div>
            )}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">No images</span>
        )}

        <DialogTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs whitespace-nowrap"
            disabled={disabled}
          >
            {value.length === 0 ? (
              <>
                <ImagePlus className="h-3.5 w-3.5 mr-1" />
                Add Images
              </>
            ) : (
              <>
                <Images className="h-3.5 w-3.5 mr-1" />
                Manage ({value.length})
              </>
            )}
          </Button>
        </DialogTrigger>
      </div>

      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Manage Images</DialogTitle>
          <DialogDescription>
            {itemName} — add, reorder, or remove image URLs. The first image is used as the cover photo on the menu card.
          </DialogDescription>
        </DialogHeader>

        <ImageUrlsEditor value={draft} onChange={setDraft} disabled={disabled} />

        <p className="text-xs text-muted-foreground">
          After clicking <strong>Apply</strong>, click <strong>Save</strong> on the table row to persist changes to Supabase.
        </p>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={handleApply}>
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
