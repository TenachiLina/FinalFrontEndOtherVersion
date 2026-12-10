"use client";
import React, { useEffect, useId, useRef, useState } from "react";
import { t } from "@/lib/i18n";

// Every 30 minutes from 00:00 to 23:30
export const HALF_HOURS = Array.from({ length: 48 }, (_, i) =>
  `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`
);

/**
 * A typed time as "HH:MM", or null when it can't be read. Accepts "9",
 * "09", "930", "0930", "9:30", "9h30", "9.30" and "21:05"; "" stays "".
 */
export function normalizeTime(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "").replace(/[h.]/, ":");
  if (s === "") return "";
  let h: number;
  let m: number;
  let match: RegExpMatchArray | null;
  if ((match = s.match(/^(\d{1,2}):(\d{2})$/))) {
    h = Number(match[1]);
    m = Number(match[2]);
  } else if ((match = s.match(/^(\d{1,2}):?$/))) {
    h = Number(match[1]);
    m = 0;
  } else if ((match = s.match(/^(\d{1,2})(\d{2})$/))) {
    h = Number(match[1]);
    m = Number(match[2]);
  } else {
    return null;
  }
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

interface TimeComboProps {
  value: string; // "HH:MM", or "" when not set
  onChange: (value: string) => void;
  label: string;
  className?: string;
}

/**
 * A time the manager can type ("20:15") or pick from the half hours with
 * the arrow. A typed time is kept when the field is left or Enter is
 * pressed; one that can't be read goes back to the previous time.
 */
export default function TimeCombo({ value, onChange, label, className = "" }: TimeComboProps) {
  // What the manager is typing; null shows the value as it is
  const [draft, setDraft] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  // A click anywhere else closes the list
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  // Show the chosen time (or the nearest half hour) when the list opens
  useEffect(() => {
    if (!open || !listRef.current) return;
    const near = value ? HALF_HOURS.find((h) => h >= value) ?? HALF_HOURS[47] : "08:00";
    listRef.current
      .querySelector<HTMLElement>(`[data-time="${near}"]`)
      ?.scrollIntoView?.({ block: "center" });
  }, [open, value]);

  const commit = () => {
    if (draft === null) return;
    const time = normalizeTime(draft);
    setDraft(null); // unreadable: back to the previous time
    if (time !== null && time !== value) onChange(time);
  };

  const pick = (time: string) => {
    setDraft(null);
    setOpen(false);
    if (time !== value) onChange(time);
  };

  return (
    <div
      ref={boxRef}
      className={`relative ${className}`}
      dir="ltr"
      onBlur={(e) => {
        // Leaving the field and its list altogether
        if (!boxRef.current?.contains(e.relatedTarget as Node | null)) {
          setOpen(false);
          commit();
        }
      }}
    >
      <input
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="none"
        inputMode="numeric"
        autoComplete="off"
        maxLength={5}
        placeholder="--:--"
        value={draft ?? value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
            setOpen(false);
          } else if (e.key === "Escape") {
            setOpen(false);
          } else if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="h-9 w-full rounded-md border border-gray-300 bg-transparent ps-2 pe-6 text-xs text-gray-800 placeholder:text-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("Show times for {label}", { label })}
        onMouseDown={(e) => e.preventDefault()} // keep the typing focus
        onClick={() => setOpen((o) => !o)}
        className="absolute inset-y-0 end-0 flex w-6 items-center justify-center text-gray-500 dark:text-gray-400"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute start-0 top-full z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-md border border-gray-200 bg-white py-1 shadow-theme-lg dark:border-gray-700 dark:bg-gray-900"
        >
          {HALF_HOURS.map((h) => (
            <li
              key={h}
              role="option"
              aria-selected={h === value}
              data-time={h}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(h)}
              className={`cursor-pointer px-2 py-1 text-xs ${
                h === value
                  ? "bg-brand-500 text-white"
                  : "text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5"
              }`}
            >
              {h}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
