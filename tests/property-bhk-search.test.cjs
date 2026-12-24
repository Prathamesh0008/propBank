const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { isolated, request, route } = require('./fixtures/native-server.cjs');

const source = fs.readFileSync(
  'tests/homepage-search-phase3.test.cjs',
  'utf8'
);

const setup = new Function(
  'require',
  source.slice(0, source.indexOf('\ntest(')) + ';return setup;'
)(
  require('node:module').createRequire(
    path.resolve('tests/homepage-search-phase3.test.cjs')
  )
);

const lib = () => isolated().load('@/lib/property-bhk');

const listing = (id, configuration, extra = {}) => ({
  id,
  title: 'Test flat',
  propertyType: 'residential',
  propertyCategory: 'residential',
  structure: 'Flat',
  configuration,
  isActive: true,
  moderationStatus: 'approved',
  status: 'active',
  listingType: 'sell',
  rentalStatus: 'available',
  city: 'Pune',
  sellingPrice: '15000000',
  ...extra
});

const search = (a, params) =>
  route(a, 'properties/search').GET(
    request('/properties/search?' + params)
  );

// ==========================================
// EXISTING BHK REGRESSION TESTS
// ==========================================

test('homepage uses actual BHK configurations and clears hidden category selections', () => {
  const h = setup();

  assert.equal(
    h.find(n => n.props?.id === 'hero-search-bhk'),
    undefined
  );

  h.change('hero-search-category', 'residential');

  const select = h.find(
    n => n.props?.id === 'hero-search-bhk'
  );

  assert.ok(select);
  assert.match(h.render(), /Any BHK/);

  for (const label of [
    '1 BHK',
    '2 BHK',
    '3 BHK',
    '4 BHK',
    '5+ BHK'
  ]) {
    assert.ok(h.render().includes(label));
  }

  for (const mode of ['Buy', 'Rent', 'Projects']) {
    h.tab(mode);
    h.change('hero-search-bhk', '2');
    h.submit();

    assert.equal(h.calls.at(-1).bhk, '2');
  }

  h.change('hero-search-category', 'commercial');

  assert.equal(
    h.find(n => n.props?.id === 'hero-search-bhk'),
    undefined
  );

  h.submit();
  assert.equal(h.calls.at(-1).bhk, undefined);

  h.change('hero-search-category', 'industrial');
  h.submit();

  assert.equal(h.calls.at(-1).bhk, undefined);

  h.change('hero-search-category', 'residential');

  assert.equal(
    h.find(n => n.props?.id === 'hero-search-bhk').props.value,
    ''
  );

  h.submit();
  assert.equal(h.calls.at(-1).bhk, undefined);
});

test('canonical configuration wins; legacy bedrooms and supported formatting work without guessing', () => {
  const { matchesBhk } = lib();

  for (const configuration of [
    '2 BHK',
    '2bhk',
    ' 2 bhk '
  ]) {
    assert.equal(
      matchesBhk(listing('x', configuration), '2'),
      true
    );
  }

  for (const configuration of [
    '5+ BHK',
    '5bhk+',
    '6 BHK'
  ]) {
    assert.equal(
      matchesBhk(listing('x', configuration), '5+'),
      true
    );
  }

  assert.equal(
    matchesBhk(listing('x', '', { bedrooms: 3 }), '3'),
    true
  );

  assert.equal(
    matchesBhk(
      listing('x', '2 BHK', { bedrooms: 3 }),
      '3'
    ),
    false
  );

  for (const extra of [
    {},
    { bedrooms: 0 },
    { bedrooms: null },
    { bedrooms: -1 },
    { bedrooms: 2.5 },
    { title: '2 BHK flat' }
  ]) {
    assert.equal(
      matchesBhk(listing('x', '', extra), '2'),
      false
    );
  }

  assert.equal(
    matchesBhk(
      listing('x', '2 BHK', {
        structure: 'Residential Plot'
      }),
      '2'
    ),
    false
  );

  assert.equal(
    matchesBhk(
      listing('x', '2 BHK', {
        propertyCategory: 'commercial',
        propertyType: 'commercial'
      }),
      '2'
    ),
    false
  );

  assert.equal(matchesBhk(listing('x', ''), ' '), false);
  assert.equal(matchesBhk(listing('x', ''), ''), true);
});

test('BHK URLs round-trip, inactive category BHK drops, and price sorting remains compatible', () => {
  const d = {};

  const compiled = require('typescript').transpileModule(
    fs.readFileSync(
      'src/features/search/discovery-filters.ts',
      'utf8'
    ),
    {
      compilerOptions: {
        module: 1,
        target: 99
      }
    }
  ).outputText;

  new Function('exports', 'require', compiled)(
    d,
    name => isolated().load(name)
  );

  const input =
    'type=buy&categories=residential&bhk=2&minPrice=10000000&maxPrice=17500000&sort=price-high';

  const f = d.readDiscoveryFilters(
    new URLSearchParams(input)
  );

  assert.equal(d.discoveryParams(f).get('bhk'), '2');

  assert.equal(
    d.discoveryParams(f).get('maxPrice'),
    '17500000'
  );

  assert.equal(
    d.readDiscoveryFilters(d.discoveryParams(f)).bhk,
    '2'
  );

  for (const category of [
    'commercial',
    'industrial',
    ''
  ]) {
    assert.equal(
      d.readDiscoveryFilters(
        new URLSearchParams(
          'bhk=2&categories=' + category
        )
      ).bhk,
      ''
    );
  }

  const rows = [
    listing('two', '2 BHK'),
    listing('three', '3 BHK'),
    listing('costly', '2 BHK', {
      sellingPrice: '20000000'
    })
  ];

  assert.deepEqual(
    Array.from(
      d.filterDiscoveryProperties(rows, f),
      p => p.id
    ),
    ['two']
  );

  assert.equal(
    d.readDiscoveryFilters(
      new URLSearchParams(
        'categories=residential&minPrice=10000000'
      )
    ).bhk,
    ''
  );
});

test('server fills BHK pages beyond initial candidates with exact continuation and no duplicates', async () => {
  const properties = {};

  for (let i = 0; i < 65; i++) {
    const id = 'P' + String(i).padStart(3, '0');

    properties[id] = listing(
      id,
      i % 20 === 0 ? '2 BHK' : '3 BHK'
    );
  }

  properties.private = listing('private', '2 BHK', {
    moderationStatus: 'pending'
  });

  properties.plot = listing('plot', '2 BHK', {
    structure: 'Residential Plot'
  });

  properties.missing = listing('missing', '');

  const a = isolated({ properties });

  let cursor = '';
  const ids = [];

  do {
    const response = await search(
      a,
      'categories=residential&bhk=2&listingType=sell&pageSize=2&cursor=' +
        encodeURIComponent(cursor)
    );

    assert.equal(response.status, 200);

    const body = await response.json();

   ids.push(
  ...(body.properties || []).map(p => p.id)
);

    cursor = body.nextCursor || '';
  } while (cursor);

  assert.deepEqual(ids, [
    'P000',
    'P020',
    'P040',
    'P060'
  ]);

  assert.equal(a.writes.length, 0);

  const three = await (
    await search(
      a,
      'categories=residential&bhk=3&listingType=sell&pageSize=100'
    )
  ).json();

  assert.equal(three.properties.length, 61);

  const any = await (
    await search(
      a,
      'categories=residential&listingType=sell&pageSize=100'
    )
  ).json();

  assert.ok(
    any.properties.some(p => p.id === 'missing')
  );
});

test('server respects visibility, transaction type, projects and location with BHK; unrelated categories ignore it', async () => {
  const properties = {
    two: listing('two', '2 BHK', {
      projectCondition: 'New Project'
    }),

    three: listing('three', '3 BHK'),

    rent: listing('rent', '2 BHK', {
      listingType: 'rent',
      price: 30000
    }),

    sold: listing('sold', '2 BHK', {
      isSold: true
    }),

    commercial: listing('commercial', '', {
      propertyType: 'commercial',
      propertyCategory: 'commercial'
    }),

    legacy: listing('legacy', '', {
      bedrooms: 6
    }),

    five: listing('five', '5+ BHK')
  };

  const a = isolated({ properties });

  for (const [params, expected] of [
    ['listingType=rent&bhk=2', ['rent']],

    [
      'listingType=sell&projectCondition=New+Project&q=Pune&bhk=2',
      ['two']
    ],

    [
      'listingType=sell&bhk=5%2B',
      ['five', 'legacy']
    ]
  ]) {
    const body = await (
      await search(
        a,
        'categories=residential&' + params
      )
    ).json();

    assert.deepEqual(
      body.properties.map(p => p.id).sort(),
      expected.sort()
    );
  }

  const body = await (
    await search(
      a,
      'categories=commercial&bhk=2'
    )
  ).json();

  assert.deepEqual(
    body.properties.map(p => p.id),
    ['commercial']
  );

  assert.equal(
    (
      await search(
        a,
        'categories=residential&bhk=invalid'
      )
    ).status,
    400
  );
});

test('BHK search integration carries URL state into API and its cache identity without changing price controls', () => {
  const page = fs.readFileSync(
    'src/features/landing-page/LandingPage.tsx',
    'utf8'
  );

  const results = fs.readFileSync(
    'src/features/search/SearchResults.tsx',
    'utf8'
  );

  const service = fs.readFileSync(
    'src/services/propertyService.ts',
    'utf8'
  );

  const css = fs.readFileSync(
    'src/features/landing-page/HeroPropertySearch.module.css',
    'utf8'
  );

  assert.match(
    page,
    /navigate\(\s*'\/properties\?'/
  );

  assert.match(
    page,
    /maxPrice.*selection\.maxPrice/
  );

  assert.match(
    results,
    /selection\.categories,\s*selection\.bhk/
  );

  assert.match(
    results,
    /selection\.bhk\s*\|\|\s*''/
  );

  assert.match(
    service,
    /searchParams\.set\('bhk',\s*bhk\)/
  );

  assert.match(css, /\.bhk.*min-width: 0/);

  assert.doesNotMatch(css, /100vw/);
});

test('sparse BHK scans preserve continuation beyond the bounded read budget', async () => {
  const properties = {};

  for (let i = 0; i < 520; i++) {
    const id = 'S' + String(i).padStart(4, '0');

    properties[id] = listing(
      id,
      i === 519 ? '2 BHK' : '3 BHK'
    );
  }

  const a = isolated({ properties });

  let cursor = '';
  let requests = 0;
  const found = [];

  do {
    const response = await search(
      a,
      'categories=residential&bhk=2&pageSize=1&cursor=' +
        encodeURIComponent(cursor)
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    found.push(
      ...(body.properties || []).map(p => p.id)
    );

    cursor = body.nextCursor || '';

    assert.ok(++requests < 5);
  } while (cursor);

  assert.deepEqual(found, ['S0519']);
  assert.ok(requests >= 2);
  assert.equal(a.writes.length, 0);
});

// ==========================================
// COMMERCIAL AND INDUSTRIAL STRUCTURE TESTS
// ==========================================

const structureListing = (
  id,
  category,
  structure,
  extra = {}
) =>
  listing(id, '', {
    title: `Test ${structure}`,
    propertyType: category,
    propertyCategory: category,
    structure,
    ...extra
  });

test('server filters commercial Office and Shop correctly', async () => {
  const a = isolated({
    properties: {
      office: structureListing(
        'office',
        'commercial',
        'Office'
      ),

      shop: structureListing(
        'shop',
        'commercial',
        'Shop'
      ),

      shed: structureListing(
        'shed',
        'industrial',
        'Shed'
      )
    }
  });

  for (const structure of ['Office', 'Shop']) {
    const response = await search(
      a,
      `categories=commercial&structure=${structure}&listingType=sell`
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.deepEqual(
      body.properties.map(p => p.id),
      [structure.toLowerCase()]
    );

    assert.equal(
      body.properties[0].structure,
      structure
    );
  }

  assert.equal(a.writes.length, 0);
});

test('server supports all industrial structures', async () => {
  const properties = {};

  for (const structure of [
    'Unit',
    'RCC',
    'Shed',
    'Land'
  ]) {
    properties[structure] = structureListing(
      structure,
      'industrial',
      structure
    );
  }

  const a = isolated({ properties });

  for (const structure of [
    'Unit',
    'RCC',
    'Shed',
    'Land'
  ]) {
    const response = await search(
      a,
      `categories=industrial&structure=${structure}`
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.deepEqual(
      body.properties.map(p => p.id),
      [structure]
    );

    assert.equal(
      body.properties[0].structure,
      structure
    );
  }

  assert.equal(a.writes.length, 0);
});

test('structure pagination finds sparse matches without duplicates', async () => {
  const properties = {};

  for (let i = 0; i < 65; i++) {
    const id = 'C' + String(i).padStart(3, '0');

    properties[id] = structureListing(
      id,
      'commercial',
      i % 20 === 0 ? 'Office' : 'Shop'
    );
  }

  const a = isolated({ properties });

  let cursor = '';
  let requests = 0;
  const ids = [];

  do {
    const response = await search(
      a,
      'categories=commercial&structure=Office&pageSize=2&cursor=' +
        encodeURIComponent(cursor)
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    ids.push(
      ...(body.properties || []).map(p => p.id)
    );

    cursor = body.nextCursor || '';

    assert.ok(++requests < 10);
  } while (cursor);

  assert.deepEqual(ids, [
    'C000',
    'C020',
    'C040',
    'C060'
  ]);

  assert.equal(a.writes.length, 0);
});

test('structure filtering respects visibility and listing purpose', async () => {
  const a = isolated({
    properties: {
      sale: structureListing(
        'sale',
        'commercial',
        'Office'
      ),

      rent: structureListing(
        'rent',
        'commercial',
        'Office',
        {
          listingType: 'rent',
          price: 30000
        }
      ),

      pending: structureListing(
        'pending',
        'commercial',
        'Office',
        {
          moderationStatus: 'pending'
        }
      ),

      shop: structureListing(
        'shop',
        'commercial',
        'Shop'
      )
    }
  });

  for (const [type, expected] of [
    ['sell', 'sale'],
    ['rent', 'rent']
  ]) {
    const response = await search(
      a,
      `categories=commercial&structure=Office&listingType=${type}`
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.deepEqual(
      body.properties.map(p => p.id),
      [expected]
    );
  }

  assert.equal(a.writes.length, 0);
});

test('server rejects incompatible structures and preserves Any Type search', async () => {
  const a = isolated({
    properties: {
      office: structureListing(
        'office',
        'commercial',
        'Office'
      ),

      shop: structureListing(
        'shop',
        'commercial',
        'Shop'
      )
    }
  });

  for (const query of [
    'categories=commercial&structure=Shed',
    'categories=industrial&structure=Office',
    'categories=residential&structure=Office',
    'categories=commercial,industrial&structure=Office'
  ]) {
    assert.equal(
      (await search(a, query)).status,
      400
    );
  }

  const response = await search(
    a,
    'categories=commercial'
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.deepEqual(
    body.properties.map(p => p.id).sort(),
    ['office', 'shop']
  );

  assert.equal(a.writes.length, 0);
});
