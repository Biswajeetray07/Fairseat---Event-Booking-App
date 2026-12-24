import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { SelectField } from "../../components/ui/SelectField";
import { TextField } from "../../components/ui/TextField";
import { EVENT_CATEGORIES } from "./event-categories";
import { DAY_CHOICES, MAX_SEARCH_LENGTH, type EventFilters } from "./event-filters";
import type { EventCategory } from "./events.types";

const CATEGORIES = Object.entries(EVENT_CATEGORIES) as [EventCategory, { label: string }][];

interface EventSearchProps {
  filters: EventFilters;
  onChange: (filters: EventFilters) => void;
}

/** The lists apply at once. The text waits for Enter, so each letter does not cost a request. */
export function EventSearch({ filters, onChange }: EventSearchProps) {
  const [text, setText] = useState(filters.search);

  // The search also changes from outside, through the back button or "Clear search"
  const [appliedSearch, setAppliedSearch] = useState(filters.search);
  if (filters.search !== appliedSearch) {
    setAppliedSearch(filters.search);
    setText(filters.search);
  }

  /** Always includes the text, so choosing from a list does not forget what was typed. */
  function apply(changes: Partial<EventFilters> = {}) {
    onChange({ ...filters, search: text, ...changes });
  }

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
      className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      <div className="sm:col-span-2 lg:col-span-1">
        <TextField
          label="Search"
          type="search"
          enterKeyHint="search"
          placeholder="Event, venue or city"
          maxLength={MAX_SEARCH_LENGTH}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      <SelectField
        label="Category"
        value={filters.category ?? ""}
        onChange={(event) =>
          apply({ category: (event.target.value || null) as EventCategory | null })
        }
      >
        <option value="">All categories</option>
        {CATEGORIES.map(([value, { label }]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Date"
        value={filters.withinDays ?? ""}
        onChange={(event) => apply({ withinDays: Number(event.target.value) || null })}
      >
        <option value="">Any date</option>
        {DAY_CHOICES.map((days) => (
          <option key={days} value={days}>
            Next {days} days
          </option>
        ))}
      </SelectField>
      <Button type="submit" className="sm:col-span-2 lg:col-span-1 lg:justify-self-start">
        <MagnifyingGlassIcon size={20} aria-hidden="true" />
        Search
      </Button>
    </form>
  );
}
