import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { SelectField } from "../../components/ui/SelectField";
import { TextAreaField } from "../../components/ui/TextAreaField";
import { TextField } from "../../components/ui/TextField";
import { errorMessage } from "../../lib/api-errors";
import { timeZoneNames } from "../../lib/time-zone";
import { EVENT_CATEGORIES } from "../events/event-categories";
import type { EventCategory } from "../events/events.types";
import {
  draftErrorsFromServer,
  toEventInput,
  validateDetails,
  validateLayout,
  type DraftErrors,
  type EventDraft,
  type TierDraft,
} from "./event-form";
import { LayoutEditor } from "./LayoutEditor";
import type { EventInput } from "./organizer.types";

const CATEGORIES = Object.entries(EVENT_CATEGORIES) as [EventCategory, { label: string }][];

interface EventFormProps {
  initial: EventDraft;
  /**
   * Set when a draft is being changed: a few words about the layout it has now. The layout is
   * then only replaced if the organizer asks for that.
   */
  currentLayout?: string;
  submitLabel: string;
  savingLabel: string;
  isSaving: boolean;
  /** Why the last attempt to save failed, if it did. */
  error: unknown;
  /** Called with everything that is in the form after each change. It has to stay the same function. */
  onChange?: (draft: EventDraft) => void;
  onSubmit: (input: EventInput) => void;
}

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 md:p-6"
    >
      <h2 id={titleId} className="heading-6">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The form for a new event, and for changing a draft. */
export function EventForm({
  initial,
  currentLayout,
  submitLabel,
  savingLabel,
  isSaving,
  error,
  onChange,
  onSubmit,
}: EventFormProps) {
  const [draft, setDraft] = useState(initial);
  const [replacesLayout, setReplacesLayout] = useState(currentLayout === undefined);
  const [foundErrors, setFoundErrors] = useState<DraftErrors>({});

  const timeZones = useMemo(() => timeZoneNames(initial.timeZone), [initial.timeZone]);

  useEffect(() => {
    if (draft !== initial) onChange?.(draft);
  }, [draft, initial, onChange]);

  const serverErrors = draftErrorsFromServer(error);
  const errors = { ...serverErrors, ...foundErrors };
  const hasFieldErrors = Object.keys(errors).length > 0;

  const change = (changes: Partial<EventDraft>) => setDraft((old) => ({ ...old, ...changes }));

  /** A section whose price tier was removed moves to the first tier that is left. */
  function changeTiers(tiers: TierDraft[]): void {
    const keys = new Set(tiers.map((tier) => tier.key));
    setDraft((old) => ({
      ...old,
      tiers,
      sections: old.sections.map((section) =>
        keys.has(section.tierKey) ? section : { ...section, tierKey: tiers[0].key },
      ),
    }));
  }

  function submit(): void {
    const found = {
      ...validateDetails(draft, Date.now()),
      ...(replacesLayout ? validateLayout(draft) : {}),
    };
    setFoundErrors(found);
    if (Object.keys(found).length === 0) onSubmit(toEventInput(draft, replacesLayout));
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <FormSection title="About the event">
        <TextField
          label="Title"
          value={draft.title}
          error={errors.title}
          onChange={(event) => change({ title: event.target.value })}
        />
        <SelectField
          label="Category"
          value={draft.category}
          onChange={(event) => change({ category: event.target.value as EventCategory })}
        >
          {CATEGORIES.map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <TextAreaField
          label="Description"
          rows={4}
          hint="Optional. A few sentences that tell buyers what to expect."
          value={draft.description}
          error={errors.description}
          onChange={(event) => change({ description: event.target.value })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Venue"
            value={draft.venue}
            error={errors.venue}
            onChange={(event) => change({ venue: event.target.value })}
          />
          <TextField
            label="City"
            value={draft.city}
            error={errors.city}
            onChange={(event) => change({ city: event.target.value })}
          />
        </div>
      </FormSection>

      <FormSection title="Dates and limits">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Event starts"
            type="datetime-local"
            value={draft.startsAt}
            error={errors.startsAt}
            onChange={(event) => change({ startsAt: event.target.value })}
          />
          <TextField
            label="Ticket sales open"
            type="datetime-local"
            hint="Nobody can hold seats before this moment."
            value={draft.salesOpenAt}
            error={errors.salesOpenAt}
            onChange={(event) => change({ salesOpenAt: event.target.value })}
          />
        </div>
        <SelectField
          label="Time zone of the venue"
          hint="Both times above are the local time there."
          value={draft.timeZone}
          error={errors.timeZone}
          onChange={(event) => change({ timeZone: event.target.value })}
        >
          {timeZones.map((name) => (
            <option key={name} value={name}>
              {name.replaceAll("_", " ")}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Tickets per person"
          inputMode="numeric"
          hint="From 1 to 10. It keeps one buyer from taking a whole row."
          value={draft.ticketLimit}
          error={errors.ticketLimit}
          onChange={(event) => change({ ticketLimit: event.target.value })}
        />
      </FormSection>

      <FormSection title="Seats and prices">
        {currentLayout !== undefined && (
          <>
            <p className="body-3 text-ink-secondary">This draft has {currentLayout}.</p>
            <label className="body-5 flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 transition-colors hover:bg-surface-subtle">
              <input
                type="checkbox"
                checked={replacesLayout}
                onChange={(event) => setReplacesLayout(event.target.checked)}
                className="mt-1 size-4 accent-ink"
              />
              <span className="flex flex-col gap-1">
                Replace the seats and prices
                <span className="caption-2 text-ink-secondary">
                  The old ones are not shown here, so you describe the whole layout again.
                </span>
              </span>
            </label>
          </>
        )}
        {replacesLayout && (
          <LayoutEditor
            tiers={draft.tiers}
            sections={draft.sections}
            errors={errors}
            onTiersChange={changeTiers}
            onSectionsChange={(sections) => change({ sections })}
          />
        )}
        {errors.layout && <FormMessage tone="error">{errors.layout}</FormMessage>}
      </FormSection>

      {/* Problems with one field are shown at that field, so here they only get a pointer */}
      {hasFieldErrors ? (
        <FormMessage tone="error">
          Some fields need another look. They are marked above.
        </FormMessage>
      ) : (
        error !== null && <FormMessage tone="error">{errorMessage(error)}</FormMessage>
      )}

      <Button type="submit" disabled={isSaving} className="self-start">
        {isSaving ? savingLabel : submitLabel}
      </Button>
    </form>
  );
}
