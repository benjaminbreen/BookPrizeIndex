"use client";

import { ChevronDown, Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

export type SearchableSelectOption = {
  value: string;
  label: string;
};

/**
 * Editorial searchable combobox for long facet lists (e.g. hundreds of publishers
 * or dozens of awards) where a native `<select>` becomes unwieldy. Follows the
 * Swiss-minimalist 2px surface language and CSS variables in DESIGN.md.
 */
export function SearchableSelect({
  label,
  allLabel,
  value,
  onChange,
  options,
  placeholder,
  maxVisible = 80,
}: {
  label: string;
  allLabel: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  maxVisible?: number;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const selectedLabel = useMemo(
    () => options.find((option) => option.value === value)?.label ?? allLabel,
    [allLabel, options, value],
  );

  const filteredOptions = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return options.slice(0, maxVisible);
    return options.filter((option) => option.label.toLowerCase().includes(needle)).slice(0, maxVisible);
  }, [maxVisible, options, search]);

  const totalMatches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return options.length;
    return options.filter((option) => option.label.toLowerCase().includes(needle)).length;
  }, [options, search]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function choose(nextValue: string) {
    onChange(nextValue);
    setOpen(false);
    setSearch("");
  }

  return (
    <div className="relative grid gap-1.5" ref={containerRef}>
      <span className="uppercase tracking-[0.16em] muted">{label}</span>
      <button
        aria-controls={listboxId}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="filter-select focus-ring flex w-full items-center justify-between gap-2 text-left font-sans normal-case tracking-normal"
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <span className="min-w-0 truncate">{selectedLabel}</span>
        <span className="flex shrink-0 items-center gap-1 muted">
          {value ? (
            <span
              aria-label={`Clear ${label.toLowerCase()}`}
              className="grid h-4 w-4 place-items-center rounded-[2px] hover:bg-[var(--panel)] hover:text-[var(--ink)]"
              onClick={(event) => {
                event.stopPropagation();
                choose("");
              }}
              role="button"
              tabIndex={-1}
            >
              <X size={11} />
            </span>
          ) : null}
          <ChevronDown className={`transition ${open ? "rotate-180" : ""}`} size={13} />
        </span>
      </button>

      {open ? (
        <div
          className="absolute left-0 right-0 top-full z-30 mt-1 rounded-[2px] border hairline bg-[var(--paper)] shadow-[0_14px_32px_color-mix(in_srgb,var(--ink)_10%,transparent)]"
          id={listboxId}
          role="listbox"
        >
          <div className="flex items-center gap-2 border-b hairline px-2.5 py-2">
            <Search className="shrink-0 muted" size={13} />
            <input
              aria-label={`Filter ${label.toLowerCase()} options`}
              className="min-w-0 flex-1 bg-transparent font-sans text-xs normal-case tracking-normal text-[var(--ink)] outline-none placeholder:text-[var(--muted)]"
              onChange={(event) => setSearch(event.target.value)}
              placeholder={placeholder ?? `Filter ${options.length.toLocaleString()} ${label.toLowerCase()}s…`}
              ref={inputRef}
              value={search}
            />
            {search ? (
              <button
                aria-label="Clear filter text"
                className="muted hover:text-[var(--ink)]"
                onClick={() => setSearch("")}
                type="button"
              >
                <X size={12} />
              </button>
            ) : null}
          </div>

          <div className="max-h-64 overflow-y-auto py-1 font-sans text-xs normal-case tracking-normal">
            <button
              aria-selected={value === ""}
              className={`flex w-full items-center justify-between px-3 py-1.5 text-left transition hover:bg-[var(--panel)] ${value === "" ? "bg-[var(--panel)] font-medium text-[var(--ink)]" : "text-[var(--muted)]"}`}
              onClick={() => choose("")}
              role="option"
              type="button"
            >
              <span>{allLabel}</span>
            </button>
            {filteredOptions.map((option) => (
              <button
                aria-selected={value === option.value}
                className={`flex w-full items-center justify-between px-3 py-1.5 text-left transition hover:bg-[var(--panel)] ${value === option.value ? "bg-[var(--panel)] font-medium text-[var(--ink)]" : "text-[var(--ink)]"}`}
                key={option.value}
                onClick={() => choose(option.value)}
                role="option"
                type="button"
              >
                <span className="truncate">{option.label}</span>
              </button>
            ))}
            {filteredOptions.length === 0 ? (
              <p className="px-3 py-2 text-xs muted">No matching {label.toLowerCase()}s.</p>
            ) : totalMatches > filteredOptions.length ? (
              <p className="border-t hairline px-3 py-1.5 font-[var(--font-mono)] text-[0.68rem] muted">
                Showing {filteredOptions.length} of {totalMatches.toLocaleString()} — type to narrow
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
