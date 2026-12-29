"use client";

import { useState } from 'react';
import { Building2, MapPin, Search, Wallet } from 'lucide-react';
import {
  purchasePricePresets,
  rentalPricePresets,
  pricePresetLabel,
  formatSearchPrice,
} from '@/lib/property-search-price';
import {
  BHK_OPTIONS,
  serializeBhkSelections,
  formatBhkSelectionLabel,
} from '@/lib/property-bhk';
import { PROPERTY_STRUCTURES } from '@/lib/property-category';
import { MultiSelectDropdown } from '@/components/MultiSelectDropdown';
import styles from './HeroPropertySearch.module.css';

export interface HeroPropertySearchSelection {
  type: 'buy' | 'rent';
  location: string;
  category: string;
  condition: string;
  minPrice: number;
  maxPrice?: number;
  bhk?: string;
  structure?: string;
  projects?: boolean;
}

export function HeroPropertySearch({
  onSearch,
  embedded = false,
}: {
  onSearch: (selection: HeroPropertySearchSelection) => void;
  embedded?: boolean;
}) {
  const [mode, setMode] = useState<'buy' | 'rent' | 'projects'>('buy');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState('');

  const [startingPrice, setStartingPrice] = useState(0);
  const [endingPrice, setEndingPrice] = useState<number | null>(null);

  const [customStarting, setCustomStarting] = useState(false);
  const [customEnding, setCustomEnding] = useState(false);
  const [customMinimum, setCustomMinimum] = useState('');
  const [customMaximum, setCustomMaximum] = useState('');

  const [bhkSelections, setBhkSelections] = useState<string[]>([]);
  const [structureSelections, setStructureSelections] = useState<string[]>([]);
  const [openMenu, setOpenMenu] = useState<'bhk' | 'structure' | null>(null);

  const showStructure =
    mode !== 'projects' &&
    (category === 'commercial' || category === 'industrial');

  const structureOptions =
    category === 'commercial' || category === 'industrial'
      ? PROPERTY_STRUCTURES[category]
      : [];

  const validStructureSelections = structureSelections.filter(value =>
    structureOptions.includes(value)
  );
  const bhkValue = serializeBhkSelections(bhkSelections);
  const structureValue = validStructureSelections.join(',');
  const structureDisplayText =
    validStructureSelections.length <= 2
      ? validStructureSelections.join(', ')
      : `${validStructureSelections.length} structures selected`;

  const budgets =
    mode === 'rent'
      ? rentalPricePresets
      : purchasePricePresets;

  const readCustom = (raw: string): number | null => {
    const value = raw.trim();

    if (!value) return null;

    return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) &&
      Number.isFinite(Number(value))
      ? Number(value)
      : NaN;
  };

  const minimum = customStarting
    ? (readCustom(customMinimum) ?? 0)
    : startingPrice;

  const maximum = customEnding
    ? readCustom(customMaximum)
    : endingPrice;

  const invalidMinimum = Number.isNaN(minimum);
  const invalidMaximum = Number.isNaN(maximum);

  const invalidRange =
    !invalidMinimum &&
    !invalidMaximum &&
    maximum !== null &&
    maximum < minimum;

  return (
    <section
      className={`${styles.section} ${embedded ? styles.embedded : ''}`}
      aria-label="Find a property"
    >
      <div className={styles.shell}>

        {/* Search Tabs */}
        <div
          className={styles.tabs}
          role="group"
          aria-label="Search listing type"
        >
          {(['buy', 'rent', 'projects'] as const).map(tab => (
            <button
              key={tab}
              type="button"
              aria-pressed={mode === tab}
              className={
                mode === tab ? styles.activeTab : styles.tab
              }
              onClick={() => {
                setMode(tab);

                if (tab === 'projects') {
                  setStructureSelections([]);
                  setOpenMenu(null);
                }

                if ((mode === 'rent') !== (tab === 'rent')) {
                  setStartingPrice(0);
                  setEndingPrice(null);
                  setCustomStarting(false);
                  setCustomEnding(false);
                  setCustomMinimum('');
                  setCustomMaximum('');
                }
              }}
            >
              {tab === 'buy'
                ? 'Buy'
                : tab === 'rent'
                  ? 'Rent'
                  : 'Projects'}
            </button>
          ))}
        </div>

        {/* Search Form */}
        <form
          data-demo-autofill="off"
          className={styles.panel}
          onSubmit={event => {
            event.preventDefault();

            if (
              invalidMinimum ||
              invalidMaximum ||
              invalidRange
            ) {
              event.currentTarget
                ?.querySelector<HTMLElement>(
                  invalidMinimum
                    ? '#hero-search-custom-minimum'
                    : invalidMaximum
                      ? '#hero-search-custom-maximum'
                      : '#hero-search-ending-price'
                )
                ?.focus();

              return;
            }

            onSearch({
              type: mode === 'rent' ? 'rent' : 'buy',
              location: location.trim(),
              category,

              ...(category === 'residential' && bhkValue
                ? { bhk: bhkValue }
                : {}),

              ...(showStructure && structureValue
                ? { structure: structureValue }
                : {}),

              condition:
                mode === 'projects' ? 'New Project' : '',

              ...(mode === 'projects'
                ? { projects: true }
                : {}),

              minPrice: minimum,

              ...(maximum !== null
                ? { maxPrice: maximum }
                : {}),
            });
          }}
        >

          {/* Location */}
          <div className={styles.field}>
            <MapPin
              size={21}
              strokeWidth={1.5}
              aria-hidden="true"
            />

            <div>
              <label htmlFor="hero-search-location">
                Location
              </label>

              <input
                id="hero-search-location"
                type="search"
                placeholder="City or locality"
                value={location}
                onChange={event =>
                  setLocation(event.target.value)
                }
              />
            </div>
          </div>

          {/* Property Type */}
          <div className={styles.field}>
            <Building2
              size={21}
              strokeWidth={1.5}
              aria-hidden="true"
            />

            <div>
              <label htmlFor="hero-search-category">
                Property Type
              </label>

              <select
                id="hero-search-category"
                value={category}
                onChange={event => {
                  setCategory(event.target.value);
                  setBhkSelections([]);
                  setStructureSelections([]);
                  setOpenMenu(null);
                }}
              >
                <option value="">
                  All property types
                </option>

                <option value="residential">
                  Residential
                </option>

                <option value="commercial">
                  Commercial
                </option>

                <option value="industrial">
                  Industrial
                </option>
              </select>

              {/* Residential BHK Options */}
              {category === 'residential' && (
                <MultiSelectDropdown
                  id="hero-search-bhk"
                  label="BHK"
                  placeholder="Any BHK"
                  options={BHK_OPTIONS}
                  selected={bhkSelections}
                  displayText={formatBhkSelectionLabel(bhkValue)}
                  onChange={setBhkSelections}
                  open={openMenu === 'bhk'}
                  onToggle={() =>
                    setOpenMenu(openMenu === 'bhk' ? null : 'bhk')
                  }
                  onClose={() => setOpenMenu(null)}
                  className={styles.bhk}
                />
              )}

              {/* Commercial and Industrial Options */}
              {showStructure && (
                <MultiSelectDropdown
                  id="hero-search-structure"
                  label="Structure"
                  placeholder="Any Type"
                  options={structureOptions.map(option => ({
                    value: option,
                    label: option,
                  }))}
                  selected={validStructureSelections}
                  displayText={structureDisplayText}
                  onChange={setStructureSelections}
                  open={openMenu === 'structure'}
                  onToggle={() =>
                    setOpenMenu(
                      openMenu === 'structure' ? null : 'structure'
                    )
                  }
                  onClose={() => setOpenMenu(null)}
                  className={styles.bhk}
                />
              )}
            </div>
          </div>

          {/* Price Range */}
          <div
            className={`${styles.field} ${styles.priceField}`}
          >
            <Wallet
              size={21}
              strokeWidth={1.5}
              aria-hidden="true"
            />

            <div className={styles.priceRange}>

              {/* Starting Price */}
              <div>
                <label htmlFor="hero-search-starting-price">
                  {mode === 'rent'
                    ? 'Starting Monthly Rent'
                    : 'Starting Price'}
                </label>

                <select
                  id="hero-search-starting-price"
                  value={
                    customStarting
                      ? 'custom'
                      : startingPrice
                  }
                  onChange={event => {
                    setCustomStarting(
                      event.target.value === 'custom'
                    );

                    if (event.target.value !== 'custom') {
                      setStartingPrice(
                        Number(event.target.value)
                      );
                    }
                  }}
                >
                  <option value={0}>
                    {mode === 'rent'
                      ? 'Any Rent'
                      : 'Any Price'}
                  </option>

                  {budgets.map(value => (
                    <option key={value} value={value}>
                      {pricePresetLabel(value)}
                    </option>
                  ))}

                  <option value="custom">
                    {customStarting &&
                    customMinimum.trim() &&
                    !invalidMinimum
                      ? formatSearchPrice(minimum).replace(
                          /\.00$/,
                          ''
                        )
                      : 'Custom Amount'}
                  </option>
                </select>

                {customStarting && (
                  <input
                    id="hero-search-custom-minimum"
                    className={styles.customPrice}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    aria-label="Custom starting price in INR"
                    placeholder="Amount (INR)"
                    value={customMinimum}
                    aria-invalid={
                      invalidMinimum || undefined
                    }
                    aria-describedby={
                      invalidMinimum
                        ? 'hero-search-minimum-error'
                        : undefined
                    }
                    onChange={event =>
                      setCustomMinimum(event.target.value)
                    }
                  />
                )}

                {invalidMinimum && (
                  <p
                    id="hero-search-minimum-error"
                    role="alert"
                    className={styles.priceError}
                  >
                    Enter a valid non-negative amount.
                  </p>
                )}
              </div>

              {/* Ending Price */}
              <div>
                <label htmlFor="hero-search-ending-price">
                  {mode === 'rent'
                    ? 'Ending Monthly Rent'
                    : 'Ending Price'}
                </label>

                <select
                  id="hero-search-ending-price"
                  value={
                    customEnding
                      ? 'custom'
                      : endingPrice ?? ''
                  }
                  aria-invalid={
                    invalidRange ||
                    invalidMaximum ||
                    undefined
                  }
                  aria-describedby={
                    invalidRange
                      ? 'hero-search-price-error'
                      : invalidMaximum
                        ? 'hero-search-maximum-error'
                        : undefined
                  }
                  onChange={event => {
                    setCustomEnding(
                      event.target.value === 'custom'
                    );

                    if (event.target.value !== 'custom') {
                      setEndingPrice(
                        event.target.value === ''
                          ? null
                          : Number(event.target.value)
                      );
                    }
                  }}
                >
                  <option value="">No Limit</option>

                  {budgets.map(value => (
                    <option key={value} value={value}>
                      {pricePresetLabel(value)}
                    </option>
                  ))}

                  <option value="custom">
                    {customEnding &&
                    customMaximum.trim() &&
                    !invalidMaximum &&
                    maximum !== null
                      ? formatSearchPrice(maximum).replace(
                          /\.00$/,
                          ''
                        )
                      : 'Custom Amount'}
                  </option>
                </select>

                {customEnding && (
                  <input
                    id="hero-search-custom-maximum"
                    className={styles.customPrice}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    aria-label="Custom ending price in INR"
                    placeholder="Amount (INR)"
                    value={customMaximum}
                    aria-invalid={
                      invalidMaximum ||
                      invalidRange ||
                      undefined
                    }
                    aria-describedby={
                      invalidMaximum
                        ? 'hero-search-maximum-error'
                        : invalidRange
                          ? 'hero-search-price-error'
                          : undefined
                    }
                    onChange={event =>
                      setCustomMaximum(event.target.value)
                    }
                  />
                )}

                {invalidMaximum && (
                  <p
                    id="hero-search-maximum-error"
                    role="alert"
                    className={styles.priceError}
                  >
                    Enter a valid non-negative amount.
                  </p>
                )}
              </div>

              {invalidRange && (
                <p
                  id="hero-search-price-error"
                  role="alert"
                  className={styles.priceError}
                >
                  Ending price must be at least the starting price.
                </p>
              )}
            </div>
          </div>

          {/* Search Button */}
          <button
            type="submit"
            className={styles.submit}
          >
            <Search
              size={19}
              strokeWidth={1.7}
              aria-hidden="true"
            />

            {mode === 'projects'
              ? 'Search Projects'
              : 'Search Properties'}
          </button>
        </form>
      </div>
    </section>
  );
}