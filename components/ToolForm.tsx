"use client";

import { useState } from "react";
import type { Category, Condition } from "@/convex/lib/validators";
import { CATEGORIES, CATEGORY_LABEL, CONDITIONS, CONDITION_LABEL, errorMessage, LIMITS } from "./labels";
import { Button } from "./ui";

export type ToolInput = {
  name: string;
  category: Category;
  condition: Condition;
  description: string;
};

const field =
  "mt-1 block w-full min-h-11 rounded-xl border border-ink/20 bg-paper px-3 py-2 text-base text-ink focus:border-ink focus:outline-none";

/** Create or edit a listing. The same limits are checked again in Convex. */
export function ToolForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: ToolInput;
  submitLabel: string;
  onSubmit: (input: ToolInput) => Promise<unknown>;
  onCancel?: () => void;
}) {
  const [value, setValue] = useState<ToolInput>(
    initial ?? { name: "", category: "power_tools", condition: "good", description: "" },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof ToolInput>(key: K, v: ToolInput[K]) => setValue((s) => ({ ...s, [key]: v }));

  return (
    <form
      className="grid grid-cols-1 gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onSubmit(value);
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block sm:col-span-2">
        <span className="text-sm font-semibold">Tool name</span>
        <input
          className={field}
          required
          minLength={2}
          maxLength={LIMITS.nameMax}
          value={value.name}
          onChange={(e) => set("name", e.target.value)}
          placeholder="Cordless drill"
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold">Category</span>
        <select className={field} value={value.category} onChange={(e) => set("category", e.target.value as Category)}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-sm font-semibold">Condition</span>
        <select className={field} value={value.condition} onChange={(e) => set("condition", e.target.value as Condition)}>
          {CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {CONDITION_LABEL[c]}
            </option>
          ))}
        </select>
      </label>
      <label className="block sm:col-span-2">
        <span className="text-sm font-semibold">Short description</span>
        <textarea
          className={`${field} min-h-24`}
          maxLength={LIMITS.descriptionMax}
          value={value.description}
          onChange={(e) => set("description", e.target.value)}
          placeholder="What's included, anything a borrower should know."
        />
        <span className="mt-1 block text-right text-xs text-ink-soft">
          {value.description.length}/{LIMITS.descriptionMax}
        </span>
      </label>
      {error && (
        <p role="alert" className="text-sm text-stop sm:col-span-2">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
