import { validBhk, matchesBhk } from '@/lib/property-bhk';
import { matchesSearchPrice } from '@/lib/property-search-price';
import {
  propertyCategory,
  PROPERTY_STRUCTURES,
} from '@/lib/property-category';
import { propertyPricing } from '@/lib/property-presentation';
import type { Property } from '@/services/propertyService';

export type DiscoveryFilters = {
  type: 'buy' | 'rent';
  query: string;
  categories: string[];
  kinds: ('buy' | 'rent')[];
  condition: string;
  min: number;
  max: number;
  maxSet?: boolean;
  sort: string;
  bhk?: string;
  structure?: string;
};

const unique = (values: string[]) => [...new Set(values)];

const amount = (value: string | null) =>
  value &&
  Number.isFinite(Number(value)) &&
  Number(value) > 0
    ? Number(value)
    : 0;

export function validDiscoveryStructure(
  categories: readonly string[],
  structure: unknown
): string {
  if (
    categories.length !== 1 ||
    typeof structure !== 'string'
  ) {
    return '';
  }

  const category = propertyCategory(categories[0]);

  if (
    category !== 'commercial' &&
    category !== 'industrial'
  ) {
    return '';
  }

  return (
    PROPERTY_STRUCTURES[category].find(
      option =>
        option.toLowerCase() ===
        structure.trim().toLowerCase()
    ) || ''
  );
}

export function readDiscoveryFilters(
  params: URLSearchParams
): DiscoveryFilters {
  const categories = unique(
    (params.get('categories') || '')
      .split(',')
      .map(value => value.toLowerCase())
      .filter(value =>
        ['residential', 'commercial', 'industrial'].includes(value)
      )
  );

  return {
    bhk:
      categories.length === 1 &&
      categories[0] === 'residential'
        ? validBhk(params.get('bhk'))
        : '',

    structure: validDiscoveryStructure(
      categories,
      params.get('structure')
    ),

    type: params.get('type') === 'rent' ? 'rent' : 'buy',

    query: (params.get('q') || '').trim(),

    categories,

    kinds: unique(
      (params.get('types') || '')
        .split(',')
        .filter(value => ['buy', 'rent'].includes(value))
    ) as ('buy' | 'rent')[],

    condition: [
      'New Project',
      'Ready Project',
      'Preleased',
    ].includes(params.get('projectCondition') || '')
      ? params.get('projectCondition')!
      : '',

    min: amount(params.get('minPrice')),

    max: amount(params.get('maxPrice')),

    maxSet:
      params.has('maxPrice') &&
      params.get('maxPrice') !== '' &&
      Number.isFinite(Number(params.get('maxPrice'))) &&
      Number(params.get('maxPrice')) >= 0,

    sort: ['price-low', 'price-high'].includes(
      params.get('sort') || ''
    )
      ? params.get('sort')!
      : 'recommended',
  };
}

export function discoveryParams(filters: DiscoveryFilters) {
  const p = new URLSearchParams({
    type: filters.type,
  });

  if (
    filters.bhk &&
    filters.categories.length === 1 &&
    filters.categories[0] === 'residential'
  ) {
    p.set('bhk', filters.bhk);
  }

  const structure = validDiscoveryStructure(
    filters.categories,
    filters.structure
  );

  if (structure) {
    p.set('structure', structure);
  }

  if (filters.query.trim()) {
    p.set('q', filters.query.trim());
  }

  if (filters.categories.length) {
    p.set('categories', filters.categories.join(','));
  }

  if (filters.kinds.length) {
    p.set('types', filters.kinds.join(','));
  }

  if (filters.condition) {
    p.set('projectCondition', filters.condition);
  }

  if (filters.min) {
    p.set('minPrice', String(filters.min));
  }

  if (filters.maxSet ?? filters.max > 0) {
    p.set('maxPrice', String(filters.max));
  }

  if (filters.sort !== 'recommended') {
    p.set('sort', filters.sort);
  }

  return p;
}

export function filterDiscoveryProperties(
  properties: Property[],
  filters: DiscoveryFilters
) {
  const structure = validDiscoveryStructure(
    filters.categories,
    filters.structure
  );

  return properties.filter(property => {
    const category =
      propertyCategory(property.propertyCategory) ||
      propertyCategory(property.propertyType);

    if (
      filters.categories.length &&
      !filters.categories.some(
        selected => category === selected
      )
    ) {
      return false;
    }

    if (structure) {
      const actualStructure = String(
        property.structure || ''
      )
        .trim()
        .toLowerCase();

      if (
        actualStructure !== structure.toLowerCase()
      ) {
        return false;
      }
    }

    return (
      matchesBhk(
        property as unknown as Record<string, unknown>,
        filters.categories.length === 1 &&
          filters.categories[0] === 'residential'
          ? filters.bhk || ''
          : ''
      ) &&
      matchesSearchPrice(
        property,
        filters.type,
        filters
      )
    );
  });
}

export function sortDiscoveryProperties(
  properties: Property[],
  sort: string
) {
  if (sort === 'recommended') {
    return [...properties];
  }

  return properties
    .map(property => ({
      property,
      amount: propertyPricing(property).amount,
    }))
    .sort((a, b) => {
      const x = a.amount;
      const y = b.amount;

      if (x === null) return y === null ? 0 : 1;
      if (y === null) return -1;

      return sort === 'price-high'
        ? y - x
        : x - y;
    })
    .map(row => row.property);
}