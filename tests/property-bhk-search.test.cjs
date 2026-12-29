const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');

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

  const expandAll = (node, predicate, out = []) => {
    if (!node || typeof node !== 'object') return out;
    if (predicate(node)) out.push(node);
    const rendered = typeof node.type === 'function' ? node.type(node.props) : node;
    if (rendered && rendered !== node) {
      expandAll(rendered, predicate, out);
      return out;
    }
    for (const c of React.Children.toArray(node.props?.children)) expandAll(c, predicate, out);
    return out;
  };
  const findAll = (predicate) => expandAll(h.find(n => n.type === 'section'), predicate);

  const trigger = findAll(
    n => n.type === 'button' && n.props?.id === 'hero-search-bhk'
  )[0];

  assert.ok(trigger);
  assert.equal(trigger.props['aria-expanded'], false);
  assert.match(h.render(), /Any BHK/);

  trigger.props.onClick();
  h.render();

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
    const checkboxes = findAll(n => n.type === 'input' && n.props?.type === 'checkbox');
    if (checkboxes.length && !checkboxes[1].props.checked) {
      checkboxes[1].props.onChange({ target: { checked: true } });
      h.render();
    }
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

  assert.match(h.render(), /Any BHK/);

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

// ==========================================
// MULTI-SELECT BHK & STRUCTURE REGRESSION TESTS
// ==========================================

test('multi-select BHK and Structure support Select All, Clear, OR matching, labels, Escape and outside-click close', () => {
  const { parseBhkSelections, formatBhkSelectionLabel, matchesBhk } = lib();

  assert.deepEqual(Array.from(parseBhkSelections('3,1,3,invalid,2')), ['1', '2', '3']);
  assert.equal(formatBhkSelectionLabel(''), 'Any BHK');
  assert.equal(formatBhkSelectionLabel('1,2'), '1 BHK, 2 BHK');
  assert.equal(formatBhkSelectionLabel('1,2,4'), '3 BHK selected');

  assert.equal(matchesBhk(listing('a', '1 BHK'), '1,2'), true);
  assert.equal(matchesBhk(listing('b', '2 BHK'), '1,2'), true);
  assert.equal(matchesBhk(listing('c', '3 BHK'), '1,2'), false);
  assert.equal(matchesBhk(listing('d', '', { bedrooms: 6 }), '4,5+'), true);

  const h = setup();
  const findAll = (predicate) => {
    const out = [];
    const visit = (n) => {
      if (!n || typeof n !== 'object') return;
      if (predicate(n)) out.push(n);
      const rendered = typeof n.type === 'function' ? n.type(n.props) : n;
      if (rendered && rendered !== n) {
        visit(rendered);
        return;
      }
      for (const c of React.Children.toArray(n.props?.children)) visit(c);
    };
    visit(h.find(n => n.type === 'section'));
    return out;
  };

  h.change('hero-search-category', 'residential');
  findAll(n => n.type === 'button' && n.props?.id === 'hero-search-bhk')[0].props.onClick();
  h.render();

  // Keep dropdown open while selecting multiple BHK values
  let boxes = findAll(n => n.type === 'input' && n.props?.type === 'checkbox');
  boxes[0].props.onChange({ target: { checked: true } });
  h.render();
  assert.equal(findAll(n => n.type === 'button' && n.props?.id === 'hero-search-bhk')[0].props['aria-expanded'], true);
  boxes = findAll(n => n.type === 'input' && n.props?.type === 'checkbox');
  boxes[1].props.onChange({ target: { checked: true } });
  h.render();
  assert.match(h.render(), /1 BHK, 2 BHK/);

  boxes = findAll(n => n.type === 'input' && n.props?.type === 'checkbox');
  boxes[3].props.onChange({ target: { checked: true } });
  h.render();
  assert.match(h.render(), /3 BHK selected/);
  h.submit();
  assert.equal(h.calls.at(-1).bhk, '1,2,4');

  // Select All & Clear
  findAll(n => n.type === 'button' && n.props?.children === 'Select All')[0].props.onClick();
  h.render();
  assert.match(h.render(), /5 BHK selected/);
  findAll(n => n.type === 'button' && n.props?.children === 'Clear')[0].props.onClick();
  h.render();
  assert.match(h.render(), /Any BHK/);

  // Close on Escape
  const wrapper = findAll(n => typeof n.props?.onKeyDown === 'function')[0];
  wrapper.props.onKeyDown({ key: 'Escape', stopPropagation() {} });
  h.render();
  assert.equal(findAll(n => n.type === 'button' && n.props?.id === 'hero-search-bhk')[0].props['aria-expanded'], false);

  // Industrial Structure multi-select & close on outside click
  h.change('hero-search-category', 'industrial');
  findAll(n => n.type === 'button' && n.props?.id === 'hero-search-structure')[0].props.onClick();
  h.render();
  boxes = findAll(n => n.type === 'input' && n.props?.type === 'checkbox');
  assert.equal(boxes.length, 4);
  boxes[0].props.onChange({ target: { checked: true } });
  h.render();
  boxes = findAll(n => n.type === 'input' && n.props?.type === 'checkbox');
  boxes[2].props.onChange({ target: { checked: true } });
  h.render();
  assert.match(h.render(), /Unit, Shed/);
  h.submit();
  assert.equal(h.calls.at(-1).structure, 'Unit,Shed');

  // Backdrop click closes menu
  findAll(n => n.props?.['aria-hidden'] === 'true' && typeof n.props?.onClick === 'function')[0].props.onClick();
  h.render();
  assert.equal(findAll(n => n.type === 'button' && n.props?.id === 'hero-search-structure')[0].props['aria-expanded'], false);

  // Mobile responsive CSS guard
  const css = fs.readFileSync('src/components/MultiSelectDropdown.module.css', 'utf8');
  assert.match(css, /@media \(max-width: 767px\)/);
  assert.match(css, /\.menu \{[\s\S]*width: 100%;[\s\S]*max-width: 100%;/);
});

test('multi-value URLs round-trip with OR matching within filter and AND across filters', () => {
  const d = {};
  const compiled = require('typescript').transpileModule(
    fs.readFileSync('src/features/search/discovery-filters.ts', 'utf8'),
    { compilerOptions: { module: 1, target: 99 } }
  ).outputText;
  new Function('exports', 'require', compiled)(d, name => isolated().load(name));

  const bhkFilters = d.readDiscoveryFilters(
    new URLSearchParams('type=buy&categories=residential&bhk=2,1&maxPrice=16000000')
  );
  assert.equal(bhkFilters.bhk, '1,2');
  assert.equal(d.discoveryParams(bhkFilters).get('bhk'), '1,2');
  assert.equal(d.readDiscoveryFilters(d.discoveryParams(bhkFilters)).bhk, '1,2');

  const bhkRows = [
    listing('one', '1 BHK'),
    listing('two', '2 BHK'),
    listing('three', '3 BHK'),
    listing('expensiveTwo', '2 BHK', { sellingPrice: '20000000' })
  ];
  assert.deepEqual(
    Array.from(d.filterDiscoveryProperties(bhkRows, bhkFilters), p => p.id),
    ['one', 'two']
  );

  const structFilters = d.readDiscoveryFilters(
    new URLSearchParams('type=buy&categories=industrial&structure=Shed,Unit')
  );
  assert.equal(structFilters.structure, 'Unit,Shed');
  assert.equal(d.discoveryParams(structFilters).get('structure'), 'Unit,Shed');
  const structRows = [
    structureListing('unit', 'industrial', 'Unit'),
    structureListing('shed', 'industrial', 'Shed'),
    structureListing('rcc', 'industrial', 'RCC'),
    structureListing('office', 'commercial', 'Office')
  ];
  assert.deepEqual(
    Array.from(d.filterDiscoveryProperties(structRows, structFilters), p => p.id),
    ['unit', 'shed']
  );
});

test('server supports multi-value BHK and Structure with OR pre-pagination and rejects invalid tokens', async () => {
  const properties = {};
  for (let i = 0; i < 40; i++) {
    const id = 'M' + String(i).padStart(2, '0');
    properties[id] = listing(id, i === 5 ? '1 BHK' : i === 25 ? '2 BHK' : '3 BHK');
  }
  properties.unit = structureListing('unit', 'industrial', 'Unit');
  properties.shed = structureListing('shed', 'industrial', 'Shed');
  properties.land = structureListing('land', 'industrial', 'Land');

  const a = isolated({ properties });

  let cursor = '';
  const ids = [];
  do {
    const res = await search(
      a,
      'categories=residential&bhk=1,2&listingType=sell&pageSize=1&cursor=' +
        encodeURIComponent(cursor)
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    ids.push(...(body.properties || []).map(p => p.id));
    cursor = body.nextCursor || '';
  } while (cursor);
  assert.deepEqual(ids, ['M05', 'M25']);

  const structRes = await search(a, 'categories=industrial&structure=Unit,Shed');
  assert.equal(structRes.status, 200);
  const structBody = await structRes.json();
  assert.deepEqual(structBody.properties.map(p => p.id).sort(), ['shed', 'unit']);

  assert.equal((await search(a, 'categories=residential&bhk=1,bad')).status, 400);
  assert.equal((await search(a, 'categories=industrial&structure=Unit,Office')).status, 400);
  assert.equal(a.writes.length, 0);
});
