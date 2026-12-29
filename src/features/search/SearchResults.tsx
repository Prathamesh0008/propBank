"use client";

import {
  purchasePricePresets,
  rentalPricePresets,
  pricePresetLabel,
  formatSearchPrice,
} from '@/lib/property-search-price';

import { propertyPricing } from '@/lib/property-presentation';
import {
  BHK_OPTIONS,
  parseBhkSelections,
  serializeBhkSelections,
  formatBhkSelectionLabel,
} from '@/lib/property-bhk';
import { MultiSelectDropdown } from '@/components/MultiSelectDropdown';
import { PROPERTY_STRUCTURES } from '@/lib/property-category';
import { formatPropertyAddress } from "@/lib/property-address";

import PropertyPurposeSummary from "@/features/properties/PropertyPurposeSummary";

import {
  readDiscoveryFilters,
  discoveryParams,
  filterDiscoveryProperties,
  sortDiscoveryProperties,
  validDiscoveryStructure,
  validDiscoveryStructures,
  type DiscoveryFilters,
} from "./discovery-filters";

import { purposeLabel } from "@/lib/property-purpose";
import { apiFetch } from '@/lib/api-client';
import { useQueryClient } from '@tanstack/react-query';

import {
  useState,
  useEffect,
  useRef,
  useMemo,
} from "react";

import {
  useSearchParams,
  Link,
  useNavigate,
} from "@/lib/navigation";

import {
  Search,
  MapPin,
  BedDouble,
  Bath,
  Maximize,
  Loader2,
  ArrowUpRight,
  SlidersHorizontal,
  X,
  ArrowRight,
} from "lucide-react";

import styles from "./SearchResults.module.css";

import {
  propertyService,
  Property,
} from "@/services/propertyService";

import { useToast } from "@/hooks/use-toast";
import { auth } from "../../firebase";
import { API_BASE_URL } from "../../utils/config";
import { useDataRefresh } from '@/lib/data-refresh';

const placeholderImage =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="#f1ede4"/><path d="M260 230v-85h120v85m-140 0h160M280 165h20m20 0h20m-60 25h20m20 0h20" fill="none" stroke="#a3864f" stroke-width="5"/><text x="320" y="280" text-anchor="middle" fill="#586375" font-family="sans-serif" font-size="17">Photograph unavailable</text></svg>'
  );

const priceFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const SearchResults = () => {
  const queryClient = useQueryClient();

  const [searchParams, setSearchParams] = useSearchParams();

  const [properties, setProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);

  const initial = readDiscoveryFilters(
    new URLSearchParams(searchParams.toString())
  );

  const [filters, setFilters] =
    useState<DiscoveryFilters>(initial);

  const [customMin, setCustomMin] = useState(false);
  const [customMax, setCustomMax] = useState(false);
  const [minDraft, setMinDraft] = useState('');
  const [maxDraft, setMaxDraft] = useState('');

  const [error, setError] = useState('');
  const [failedAppend, setFailedAppend] = useState(false);

  const { toast } = useToast();
  const navigate = useNavigate();

  const [sendingEnquiry, setSendingEnquiry] =
    useState<string | null>(null);

  const enquiryInFlight = useRef(false);

  const [showFilters, setShowFilters] = useState(false);
  const [openMenu, setOpenMenu] = useState<'bhk' | 'structure' | null>(null);

  const [cursors, setCursors] =
    useState<Record<string, string | null>>({});

  const lastSearchKey = useRef('');

  const searchGeneration = useRef(0);

  const appliedSearch =
    useRef<DiscoveryFilters>(initial);

  const locationKey = searchParams.toString();

  // Search properties with category, BHK and structure filters.
  const performSearch = async (
    selection: DiscoveryFilters,
    append = false
  ) => {
    const generation = ++searchGeneration.current;

    if (!append) {
      appliedSearch.current = selection;
      lastSearchKey.current = '';
      setProperties([]);
      setCursors({});
    }

    setLoading(true);
    setError('');
    setFailedAppend(append);

    const kinds = selection.kinds.length
      ? selection.kinds
      : [selection.type];

    const pending = kinds.filter(
      kind => !append || !!cursors[kind]
    );

    try {
      const pages = await Promise.all(
        pending.map(kind =>
          queryClient.fetchQuery({
            queryKey: [
              'publicProperties',
              'search',
              selection.query,
              kind,
              selection.condition,
              selection.categories.join(','),
              selection.bhk || '',
              selection.structure || '',
              append ? cursors[kind] || '' : '',
            ],

            queryFn: () =>
              propertyService.searchPropertyPage(
                selection.query,
                kind,
                selection.condition,
                append ? cursors[kind] || '' : '',
                selection.categories,
                selection.bhk,
                selection.structure
              ),

            staleTime: 60_000,
            retry: false,
          })
        )
      );

      if (generation !== searchGeneration.current) {
        return;
      }

      appliedSearch.current = selection;

      lastSearchKey.current = discoveryParams({
        ...selection,
        sort: 'recommended',
      }).toString();

      const results = filterDiscoveryProperties(
        pages.flatMap(page => page.properties || []),
        selection
      );

      setProperties(previous => [
        ...new Map(
          [
            ...(append ? previous : []),
            ...results,
          ].map(property => [property.id, property])
        ).values(),
      ]);

      setCursors(previous =>
        Object.fromEntries(
          kinds.map(kind => [
            kind,
            pending.includes(kind)
              ? pages[pending.indexOf(kind)].nextCursor || null
              : previous[kind] || null,
          ])
        )
      );
    } catch (caught) {
      if (generation === searchGeneration.current) {
        setError(
          caught instanceof Error && 'publicMessage' in caught && caught.publicMessage === true
            ? caught.message
            : 'Properties could not be loaded. Please try again.'
        );

        if (!append) {
          setProperties([]);
          setCursors({});
        }
      }
    } finally {
      if (generation === searchGeneration.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    const selection = readDiscoveryFilters(
      new URLSearchParams(locationKey)
    );

    setFilters(selection);
    setOpenMenu(null);
    setCustomMin(false);
    setCustomMax(false);
    setMinDraft('');
    setMaxDraft('');

    const key = discoveryParams({
      ...selection,
      sort: 'recommended',
    }).toString();

    if (key === lastSearchKey.current) {
      appliedSearch.current = selection;
      return;
    }

    void performSearch(selection);

    return () => {
      searchGeneration.current++;
    };

    // URL navigation owns applied searches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationKey]);

  useDataRefresh(['properties'], () => {
    void performSearch(appliedSearch.current);
  });

  // Apply search filters.
  const applyFilters = (selection = filters) => {
    if (
      !Number.isFinite(selection.min) ||
      !Number.isFinite(selection.max) ||
      selection.min < 0 ||
      selection.max < 0 ||
      (
        (selection.maxSet ?? selection.max > 0) &&
        selection.min > selection.max
      )
    ) {
      toast({
        title: 'Check your budget',
        description:
          'Maximum budget must be at least the minimum budget.',
        variant: 'destructive',
      });

      return;
    }

    const next: DiscoveryFilters = {
      ...selection,

      bhk:
        selection.categories.length === 1 &&
        selection.categories[0] === 'residential'
          ? selection.bhk
          : '',

      structure: validDiscoveryStructure(
        selection.categories,
        selection.structure
      ),
    };

    const params = discoveryParams(next);
    setOpenMenu(null);

    if (params.toString() === locationKey) {
      void performSearch(next);
    } else {
      setSearchParams(params);
    }
  };

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    applyFilters();
  };

  const handleTypeChange = (type: 'buy' | 'rent') => {
    setCustomMin(false);
    setCustomMax(false);
    setMinDraft('');
    setMaxDraft('');
    const selection: DiscoveryFilters = {
      ...filters,
      type,
      kinds: [],
      min: 0,
      max: 0,
      maxSet: false,
    };

    setFilters(selection);
    applyFilters(selection);
  };

  const clearFilters = () => {
    setCustomMin(false);
    setCustomMax(false);
    setMinDraft('');
    setMaxDraft('');
    const selection = readDiscoveryFilters(
      new URLSearchParams({
        type: filters.type,
      })
    );

    setFilters(selection);
    applyFilters(selection);
  };

  // Reset BHK and structure when property category changes.
  const updateFilter = <K extends keyof DiscoveryFilters>(
    key: K,
    value: DiscoveryFilters[K]
  ) => {
    setFilters(previous => ({
      ...previous,
      [key]: value,

      ...(key === 'categories'
        ? {
            bhk: '',
            structure: '',
          }
        : {}),
    }));
    if (key === 'categories') setOpenMenu(null);
  };

  const searchType = filters.type;
  const searchQuery = filters.query;
  const selectedCategories = filters.categories;
  const selectedListingTypes = filters.kinds;
  const selectedProjectCondition = filters.condition;

  const selectedCategory =
    selectedCategories.length === 1
      ? selectedCategories[0]
      : '';

  const showStructure =
    selectedCategory === 'commercial' ||
    selectedCategory === 'industrial';
  const showBhk = selectedCategory === 'residential';

  const structureOptions =
    selectedCategory === 'commercial' ||
    selectedCategory === 'industrial'
      ? PROPERTY_STRUCTURES[selectedCategory]
      : [];

  const hasMore = Object.values(cursors).some(Boolean);

  const visibleProperties = useMemo(
    () => sortDiscoveryProperties(properties, filters.sort),
    [properties, filters.sort]
  );

  const filterCount =
    selectedCategories.length +
    selectedListingTypes.length +
    Number(Boolean(selectedProjectCondition)) +
    Number(
      Boolean(
        filters.min ||
        filters.max ||
        filters.maxSet
      )
    ) +
    Number(Boolean(filters.bhk)) +
    Number(Boolean(filters.structure));

  // Existing property enquiry functionality.
  const handleEnquireProperty = async (
    property: Property
  ) => {
    if (enquiryInFlight.current) return;

    const currentUser = auth.currentUser;

    if (!currentUser) {
      toast({
        title: "Login Required",
        description:
          "Please login to enquire about properties.",
        variant: "destructive",
      });

      navigate("/auth");
      return;
    }

    enquiryInFlight.current = true;
    setSendingEnquiry(property.id);

    try {
      const notificationPayload = {
        type: 'property_enquiry',

        title: 'Property Enquiry Request',

        message: `User ${
          currentUser.displayName ||
          currentUser.email ||
          'Unknown User'
        } is interested in property: ${
          property.title || property.id
        }`,

        propertyId: property.id || '',
        ownerId: property.ownerUID || '',
        ownerName: property.ownerName || 'Unknown Owner',

        ownerPhone:
          property.ownerPhone ||
          property.primaryNo ||
          '',

        ownerEmail: property.ownerEmail || '',

        userId: currentUser.uid || '',

        userName:
          currentUser.displayName ||
          currentUser.email ||
          'Unknown User',

        userEmail: currentUser.email || '',
        userPhone: currentUser.phoneNumber || '',

        propertyTitle: property.title || '',

        propertyAddress:
          property.address ||
          property.city ||
          'Not specified',

        propertyListingType:
          property.listingType || 'rent',

        tenantName:
          property.tenants &&
          property.tenants.length > 0
            ? `${property.tenants[0].firstName} ${property.tenants[0].lastName}`
            : '',

        tenantEmail:
          property.tenants &&
          property.tenants.length > 0
            ? property.tenants[0].email
            : '',

        tenantPhone:
          property.tenants &&
          property.tenants.length > 0
            ? property.tenants[0].phone
            : '',

        buyers:
          property.buyers &&
          property.buyers.length > 0
            ? JSON.stringify(property.buyers)
            : '',

        timestamp: new Date().toISOString(),
        isRead: false,
        priority: 'high',
      };

      const notificationResponse = await apiFetch(
        `${API_BASE_URL}/admin/notifications`,
        {
          method: 'POST',

          headers: {
            'Content-Type': 'application/json',
          },

          body: JSON.stringify(notificationPayload),
        }
      );

      const notificationData =
        await notificationResponse.json();

      if (notificationData.success) {
        toast({
          title: "Enquiry submitted",
          description: "Our team will review it.",
        });
      } else {
        throw new Error(
          notificationData.message ||
          'Failed to send enquiry'
        );
      }
    } catch (error) {
      toast({
        title: "Error",

        description:
          error instanceof Error
            ? error.message
            : "Failed to send enquiry. Please try again later.",

        variant: "destructive",
      });
    } finally {
      enquiryInFlight.current = false;
      setSendingEnquiry(null);
    }
  };

  const formatPrice = (property: Property) => {
    const price = propertyPricing(property);

    return price.amount === null
      ? 'Price not recorded'
      : priceFormatter.format(price.amount) +
          (price.monthly ? ' / month' : '');
  };

  return (
    <div className={styles.page}>
      <div className={styles.shell}>

        {/* Page Header */}
        <header className={styles.pageHeader}>
          <div>
            <p className={styles.eyebrow}>
              EXPLORE PROPERTIES
            </p>

            <h1>
              Find your <em>next space.</em>
            </h1>

            <p className={styles.headerDescription}>
              Discover properties to buy or rent, with
              effortless search and filtering.
            </p>
          </div>
        </header>

        {/* Property Search */}
        <section
          className={styles.searchSection}
          aria-label="Property search"
        >

          {/* Buy and Rent Tabs */}
          <div
            className={styles.modeSwitch}
            role="group"
            aria-label="Property transaction"
          >
            <button
              type="button"
              className={
                searchType === 'buy'
                  ? styles.modeActive
                  : styles.mode
              }
              aria-pressed={searchType === 'buy'}
              onClick={() => handleTypeChange('buy')}
            >
              Buy
            </button>

            <button
              type="button"
              className={
                searchType === 'rent'
                  ? styles.modeActive
                  : styles.mode
              }
              aria-pressed={searchType === 'rent'}
              onClick={() => handleTypeChange('rent')}
            >
              Rent
            </button>
          </div>

          {/* Main Search Form */}
          <form
            data-demo-autofill="off"
            onSubmit={handleSearch}
            className={`${styles.searchForm} ${showBhk || showStructure ? styles.searchFormWithDetail : ''}`}
          >

            {/* Location */}
            <label className={styles.searchField}>
              <Search size={20} aria-hidden="true" />

              <div>
                <span className={styles.fieldLabel}>
                  Location
                </span>

                <input
                  aria-label="Search property location, type or features"
                  value={searchQuery}
                  onChange={event =>
                    updateFilter(
                      'query',
                      event.target.value
                    )
                  }
                  placeholder="City, locality or property name"
                />
              </div>
            </label>

            {/* Property Category */}
            <label className={styles.selectField}>
              Property Type

              <select
                aria-label="Property category"
                value={selectedCategory}
                onChange={event =>
                  updateFilter(
                    'categories',
                    event.target.value
                      ? [event.target.value]
                      : []
                  )
                }
              >
                <option value="">
                  {selectedCategories.length > 1
                    ? 'Multiple categories'
                    : 'All categories'}
                </option>

                {[
                  'residential',
                  'commercial',
                  'industrial',
                ].map(category => (
                  <option
                    key={category}
                    value={category}
                  >
                    {category[0].toUpperCase() +
                      category.slice(1)}
                  </option>
                ))}
              </select>

            </label>

            {showBhk && (
              <MultiSelectDropdown
                id="discovery-bhk"
                label="BHK"
                ariaLabel="BHK"
                placeholder="Any BHK"
                options={BHK_OPTIONS}
                selected={parseBhkSelections(filters.bhk)}
                displayText={formatBhkSelectionLabel(filters.bhk || '')}
                onChange={next =>
                  updateFilter('bhk', serializeBhkSelections(next))
                }
                open={openMenu === 'bhk'}
                onToggle={() =>
                  setOpenMenu(openMenu === 'bhk' ? null : 'bhk')
                }
                onClose={() => setOpenMenu(null)}
                className={`${styles.selectField} ${styles.multiSelectField}`}
                triggerClassName={styles.multiSelectTrigger}
              />
            )}

            {showStructure && (
              <MultiSelectDropdown
                id="discovery-structure"
                label="Structure"
                ariaLabel="Property structure"
                placeholder="Any Type"
                options={structureOptions.map(structure => ({
                  value: structure,
                  label: structure,
                }))}
                selected={validDiscoveryStructures(
                  selectedCategories,
                  filters.structure
                )}
                displayText={(() => {
                  const items = validDiscoveryStructures(
                    selectedCategories,
                    filters.structure
                  );
                  return items.length <= 2
                    ? items.join(', ')
                    : `${items.length} structures selected`;
                })()}
                onChange={next =>
                  updateFilter('structure', next.join(','))
                }
                open={openMenu === 'structure'}
                onToggle={() =>
                  setOpenMenu(
                    openMenu === 'structure' ? null : 'structure'
                  )
                }
                onClose={() => setOpenMenu(null)}
                className={`${styles.selectField} ${styles.multiSelectField}`}
                triggerClassName={styles.multiSelectTrigger}
              />
            )}

            {/* Price range */}
            {(['min', 'max'] as const).map(bound => {
              const isMin = bound === 'min';
              const presets = searchType === 'rent' ? rentalPricePresets : purchasePricePresets;
              const custom = isMin ? customMin : customMax;
              const draft = isMin ? minDraft : maxDraft;
              const setCustom = isMin ? setCustomMin : setCustomMax;
              const setDraft = isMin ? setMinDraft : setMaxDraft;
              const amount = filters[bound];
              const hasMax = filters.maxSet ?? filters.max > 0;
              const label = `${isMin ? 'Starting' : 'Ending'} ${searchType === 'rent' ? 'Monthly Rent' : 'Price'}`;
              const value = custom ? 'custom' : !isMin && !hasMax ? '' : String(amount);
              const updateAmount = (raw: string) => {
                const clean = raw.trim();
                const valid = /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(clean);
                const next = clean === '' ? 0 : valid ? Number(clean) : NaN;
                setFilters(previous => ({ ...previous, [bound]: next,
                  ...(!isMin ? { maxSet: clean !== '' } : {}) }));
              };
              return <div key={bound} className={styles.selectField}>
                <label htmlFor={`discovery-price-${bound}`}>{label}</label>
                <select id={`discovery-price-${bound}`} value={value} onChange={event => {
                  const raw = event.target.value;
                  setCustom(raw === 'custom');
                  if (raw === 'custom') {
                    const initialDraft = Number.isFinite(amount) && (isMin ? amount > 0 : hasMax) ? String(amount) : '';
                    setDraft(initialDraft);
                    updateAmount(initialDraft);
                  } else { setDraft(''); updateAmount(raw); }
                }}>
                  <option value={isMin ? '0' : ''}>{isMin ? searchType === 'rent' ? 'Any Rent' : 'Any Price' : 'No Limit'}</option>
                  {!custom && Number.isFinite(amount) && (isMin ? amount > 0 : hasMax) && !presets.includes(amount) && <option value={amount}>{formatSearchPrice(amount)}</option>}
                  {presets.map(price => <option key={price} value={price}>{pricePresetLabel(price)}</option>)}
                  <option value="custom">Custom Amount</option>
                </select>
                {custom && <input className={styles.customPrice} aria-label={`Custom ${label} in INR`} inputMode="decimal" type="text" value={draft} placeholder="Amount (INR)" aria-invalid={!Number.isFinite(amount)} onChange={event => { setDraft(event.target.value); updateAmount(event.target.value); }} />}
              </div>;
            })}

            {/* Search Button */}
            <button
              className={styles.submit}
              type="submit"
              disabled={loading}
            >
              {loading ? (
                <Loader2
                  size={18}
                  className={styles.spinner}
                />
              ) : (
                <Search size={18} />
              )}

              <span>
                {loading
                  ? 'Searching'
                  : 'Search Properties'}
              </span>
            </button>
          </form>

          {/* Filter Toolbar */}
          <div className={styles.toolbar}>
            <button
              type="button"
              className={styles.filterToggle}
              onClick={() => setShowFilters(value => !value)}
              aria-expanded={showFilters}
              aria-controls="search-advanced-filters"
            >
              <SlidersHorizontal size={17} />

              {showFilters
                ? 'Hide filters'
                : 'More filters'}

              {filterCount
                ? ` (${filterCount})`
                : ''}
            </button>

            <span className={styles.toolbarTip}>
              Filters apply when you search. Results are
              loaded in pages.
            </span>

            {(filterCount > 0 ||
              Boolean(searchQuery.trim())) && (
              <button
                type="button"
                className={styles.clear}
                onClick={clearFilters}
              >
                <X size={14} />
                Clear filters
              </button>
            )}
          </div>

          {/* Advanced Filters */}
          {showFilters && (
            <div
              id="search-advanced-filters"
              className={styles.filters}
            >
              <label>
                Project condition

                <select
                  value={selectedProjectCondition}
                  onChange={event =>
                    updateFilter(
                      'condition',
                      event.target.value
                    )
                  }
                >
                  <option value="">
                    All conditions
                  </option>

                  <option value="New Project">
                    New project
                  </option>

                  <option value="Ready Project">
                    Ready project
                  </option>

                  <option value="Preleased">
                    Pre-Leased investments
                  </option>
                </select>
              </label>

              <fieldset className={styles.filterGroup}>
                <legend>Listing purpose</legend>

                <div className={styles.filterOptions}>
                  {(['buy', 'rent'] as const).map(type => (
                    <label
                      key={type}
                      className={styles.checkOption}
                    >
                      <input
                        type="checkbox"
                        checked={selectedListingTypes.includes(
                          type
                        )}
                        onChange={event =>
                          updateFilter(
                            'kinds',

                            event.target.checked
                              ? [
                                  ...selectedListingTypes,
                                  type,
                                ]
                              : selectedListingTypes.filter(
                                  value => value !== type
                                )
                          )
                        }
                      />

                      {type === 'buy'
                        ? 'For sale'
                        : 'For rent'}
                    </label>
                  ))}
                </div>
              </fieldset>

              <button
                className={styles.applyFilters}
                type="button"
                onClick={() => applyFilters()}
              >
                Apply filters
                <ArrowRight size={16} />
              </button>
            </div>
          )}
        </section>

        {/* Search Results */}
        <section
          className={styles.resultsSection}
          aria-label="Property results"
          aria-live="polite"
        >
          <div className={styles.resultsHeading}>
            <div>
              <p className={styles.eyebrow}>
                THE COLLECTION
              </p>

              <h2>
                {appliedSearch.current.kinds.length > 1
                  ? 'Properties to buy or rent'
                  : (
                      appliedSearch.current.kinds[0] ||
                      appliedSearch.current.type
                    ) === 'rent'
                    ? 'Properties to rent'
                    : 'Properties for sale'}
              </h2>

              <p>
                {loading
                  ? 'Finding available spaces...'
                  : `${properties.length} ${
                      properties.length === 1
                        ? 'property'
                        : 'properties'
                    } loaded`}

                {appliedSearch.current.query
                  ? ` for "${appliedSearch.current.query}"`
                  : ''}
              </p>
            </div>

            {/* Sorting */}
            <label className={styles.sortControl}>
              Sort loaded results

              <select
                disabled={loading}
                value={filters.sort}
                onChange={event => {
                  const selection = {
                    ...appliedSearch.current,
                    sort: event.target.value,
                  };

                  setCustomMin(false);
                  setCustomMax(false);
                  setMinDraft('');
                  setMaxDraft('');
                  setFilters(selection);

                  setSearchParams(
                    discoveryParams(selection),
                    { replace: true }
                  );
                }}
              >
                <option value="recommended">
                  Default order
                </option>

                <option value="price-low">
                  Price: low to high
                </option>

                <option value="price-high">
                  Price: high to low
                </option>
              </select>
            </label>
          </div>

          {/* Error State */}
          {error && (
            <div
              className={styles.errorState}
              role="alert"
            >
              <p>{error}</p>

              <button
                type="button"
                disabled={loading}
                onClick={() =>
                  void performSearch(
                    appliedSearch.current,
                    failedAppend
                  )
                }
              >
                Retry {failedAppend
                  ? 'loading more'
                  : 'search'}
              </button>
            </div>
          )}

          {/* Loading and Empty States */}
          {loading && !properties.length ? (
            <div className={styles.emptyState}>
              <Loader2
                className={styles.spinner}
                size={32}
              />

              <h3>Finding your next space</h3>

              <p>Checking available properties…</p>
            </div>
          ) : !error &&
            visibleProperties.length === 0 ? (
            <div className={styles.emptyState}>
              <Search size={36} />

              <h3>
                {hasMore
                  ? 'No matches in the scanned pages yet'
                  : 'No matching properties yet'}
              </h3>

              <p>
                {hasMore
                  ? 'Continue searching the remaining property pages.'
                  : 'Try another location or remove your filters to discover more properties.'}
              </p>

              <button
                type="button"
                onClick={clearFilters}
              >
                Clear search and filters
                <ArrowRight size={16} />
              </button>
            </div>
          ) : (

            /* Property Cards */
            <div className={styles.resultsGrid}>
              {visibleProperties.map(property => (
                <article
                  key={property.id}
                  className={styles.property}
                >
                  <Link
                    to={`/property/${property.id}`}
                    className={styles.propertyImageLink}
                    aria-label={`View ${
                      property.title || 'property'
                    } details`}
                  >
                    <img
                      src={
                        property.images?.[0] ||
                        placeholderImage
                      }
                      alt={
                        property.title
                          ? `${property.title} property`
                          : 'Property photograph'
                      }
                      loading="lazy"
                      onError={event => {
                        const image = event.currentTarget;

                        if (image.src !== placeholderImage) {
                          image.src = placeholderImage;
                        }
                      }}
                    />

                    <span className={styles.imageTag}>
                      {purposeLabel(property.listingType)}
                    </span>

                    <span className={styles.imageArrow}>
                      <ArrowUpRight size={20} />
                    </span>
                  </Link>

                  <div className={styles.propertyBody}>
                    <h3>
                      <Link
                        to={`/property/${property.id}`}
                      >
                        {property.title ||
                          'Explore property'}
                      </Link>
                    </h3>

                    <p className={styles.address}>
                      <MapPin size={15} />

                      {formatPropertyAddress(property) ||
                        'Location available on enquiry'}
                    </p>

                    <div className={styles.propertyTop}>
                      <span>
                        {property.propertyType ||
                          'Property'}

                        {property.configuration
                          ? ` · ${property.configuration}`
                          : ''}
                      </span>

                      <span className={styles.price}>
                        {formatPrice(property)}
                      </span>
                    </div>

                    <div className={styles.features}>
                      {property.bedrooms > 0 && (
                        <span>
                          <BedDouble size={15} />
                          {property.bedrooms} beds
                        </span>
                      )}

                      {property.bathrooms > 0 && (
                        <span>
                          <Bath size={15} />
                          {property.bathrooms} baths
                        </span>
                      )}

                      {property.squareFeet > 0 && (
                        <span>
                          <Maximize size={15} />
                          {property.squareFeet} sq ft
                        </span>
                      )}
                    </div>

                    {property.listingType ===
                      'pre_leased' &&
                      property.investment && (
                        <details
                          className={styles.investment}
                        >
                          <summary>
                            Investment summary
                          </summary>

                          <PropertyPurposeSummary
                            property={property}
                          />
                        </details>
                      )}

                    <div className={styles.propertyActions}>
                      <button
                        type="button"
                        disabled={sendingEnquiry !== null}
                        onClick={() =>
                          void handleEnquireProperty(
                            property
                          )
                        }
                      >
                        {sendingEnquiry === property.id
                          ? 'Sending enquiry…'
                          : 'Enquire'}

                        <ArrowUpRight size={16} />
                      </button>

                      <Link
                        to={`/property/${property.id}`}
                      >
                        View Property
                        <ArrowRight size={16} />
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* Pagination */}
          {hasMore && (
            <div className={styles.pagination}>
              <p>
                More property pages are available.
                Categories and structure filters apply
                to every server page; budget filters
                and sorting cover loaded results.
              </p>

              <button
                type="button"
                disabled={loading}
                onClick={() =>
                  void performSearch(
                    appliedSearch.current,
                    true
                  )
                }
              >
                {loading
                  ? 'Loading...'
                  : 'Load More Properties'}

                <ArrowRight size={16} />
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default SearchResults;
