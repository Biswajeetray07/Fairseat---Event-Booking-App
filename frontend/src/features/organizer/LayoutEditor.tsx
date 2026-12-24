import { PlusIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { SelectField } from "../../components/ui/SelectField";
import { TextField } from "../../components/ui/TextField";
import { formatCount, formatNumber } from "../../lib/format";
import {
  MAX_SEATS,
  MAX_SECTIONS,
  MAX_TIERS,
  newSection,
  newTier,
  seatsIn,
  seatTotal,
  type DraftErrors,
  type SectionDraft,
  type TierDraft,
} from "./event-form";

interface LayoutEditorProps {
  tiers: TierDraft[];
  sections: SectionDraft[];
  errors: DraftErrors;
  onTiersChange: (tiers: TierDraft[]) => void;
  onSectionsChange: (sections: SectionDraft[]) => void;
}

interface RowCardProps {
  title: string;
  /** Left out for the last row, because there must always be one. */
  onRemove?: () => void;
  children: ReactNode;
}

/** One price tier or one section, with a way to take it out again. */
function RowCard({ title, onRemove, children }: RowCardProps) {
  return (
    <li className="flex flex-col gap-3 rounded-xl bg-surface-subtle p-3">
      <div className="flex items-center justify-between gap-4">
        <h4 className="title-4">{title}</h4>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="caption-1 rounded-sm text-ink-secondary underline-offset-4 transition-colors hover:text-ink hover:underline"
          >
            Remove
          </button>
        )}
      </div>
      {children}
    </li>
  );
}

const digitsOnly = (text: string) => text.replace(/\D/g, "").slice(0, 3);

/** The price tiers of an event, and the sections of seats that are sold at those prices. */
export function LayoutEditor({
  tiers,
  sections,
  errors,
  onTiersChange,
  onSectionsChange,
}: LayoutEditorProps) {
  const total = seatTotal(sections);

  const changeTier = (key: string, change: Partial<TierDraft>) =>
    onTiersChange(tiers.map((tier) => (tier.key === key ? { ...tier, ...change } : tier)));
  const changeSection = (key: string, change: Partial<SectionDraft>) =>
    onSectionsChange(
      sections.map((section) => (section.key === key ? { ...section, ...change } : section)),
    );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <h3 className="title-2">Price tiers</h3>
        <ul className="flex flex-col gap-2">
          {tiers.map((tier, index) => (
            <RowCard
              key={tier.key}
              title={`Price tier ${index + 1}`}
              onRemove={
                tiers.length > 1
                  ? () => onTiersChange(tiers.filter(({ key }) => key !== tier.key))
                  : undefined
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label="Name"
                  placeholder="Gold"
                  value={tier.name}
                  error={errors[`tier:${tier.key}:name`]}
                  onChange={(event) => changeTier(tier.key, { name: event.target.value })}
                />
                <TextField
                  label="Price in rupees"
                  inputMode="decimal"
                  placeholder="1500"
                  value={tier.price}
                  error={errors[`tier:${tier.key}:price`]}
                  onChange={(event) => changeTier(tier.key, { price: event.target.value })}
                />
              </div>
            </RowCard>
          ))}
        </ul>
        {tiers.length < MAX_TIERS && (
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            onClick={() => onTiersChange([...tiers, newTier()])}
          >
            <PlusIcon size={16} aria-hidden="true" />
            Add a price tier
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="title-2">Sections</h3>
        <ul className="flex flex-col gap-2">
          {sections.map((section, index) => (
            <RowCard
              key={section.key}
              title={`Section ${index + 1}`}
              onRemove={
                sections.length > 1
                  ? () => onSectionsChange(sections.filter(({ key }) => key !== section.key))
                  : undefined
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label="Name"
                  placeholder="Front"
                  value={section.name}
                  error={errors[`section:${section.key}:name`]}
                  onChange={(event) => changeSection(section.key, { name: event.target.value })}
                />
                <SelectField
                  label="Price tier"
                  value={section.tierKey}
                  onChange={(event) => changeSection(section.key, { tierKey: event.target.value })}
                >
                  {tiers.map((tier, tierIndex) => (
                    <option key={tier.key} value={tier.key}>
                      {tier.name.trim() || `Price tier ${tierIndex + 1}`}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  label="Rows"
                  inputMode="numeric"
                  placeholder="10"
                  value={section.rows}
                  error={errors[`section:${section.key}:rows`]}
                  onChange={(event) =>
                    changeSection(section.key, { rows: digitsOnly(event.target.value) })
                  }
                />
                <TextField
                  label="Seats in each row"
                  inputMode="numeric"
                  placeholder="20"
                  value={section.seatsPerRow}
                  error={errors[`section:${section.key}:seatsPerRow`]}
                  onChange={(event) =>
                    changeSection(section.key, { seatsPerRow: digitsOnly(event.target.value) })
                  }
                />
              </div>
              <p className="caption-2 text-ink-secondary tabular-nums">
                {formatCount(seatsIn(section), "seat")} in this section
              </p>
            </RowCard>
          ))}
        </ul>
        {sections.length < MAX_SECTIONS && (
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            onClick={() => onSectionsChange([...sections, newSection(tiers[0].key)])}
          >
            <PlusIcon size={16} aria-hidden="true" />
            Add a section
          </Button>
        )}
      </div>

      <p className="body-5 tabular-nums">
        {formatNumber(total)} of {formatNumber(MAX_SEATS)} seats used
      </p>
    </div>
  );
}
