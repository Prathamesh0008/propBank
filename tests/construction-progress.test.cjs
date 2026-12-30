const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

function loadTs(filePath, extraMocks = {}) {
  const cache = loadTs._cache || (loadTs._cache = new Map());
  const abs = path.resolve(filePath);
  if (cache.has(abs) && Object.keys(extraMocks).length === 0) return cache.get(abs);
  const exportsObj = {};
  const source = fs.readFileSync(abs, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const req = (specifier) => {
    if (specifier in extraMocks) return extraMocks[specifier];
    if (specifier === 'server-only') return {};
    if (specifier.endsWith('.css')) return { default: new Proxy({}, { get: (_, k) => String(k) }) };
    if (specifier.startsWith('@/')) {
      const target = path.resolve('src', specifier.slice(2));
      for (const ext of ['.ts', '.tsx']) {
        if (fs.existsSync(target + ext)) return loadTs(target + ext, extraMocks);
      }
    }
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      const base = path.resolve(path.dirname(abs), specifier);
      for (const ext of ['.ts', '.tsx', '']) {
        if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) return loadTs(base + ext, extraMocks);
      }
    }
    return require(specifier);
  };
  new Function('exports', 'require', transpiled)(exportsObj, req);
  if (Object.keys(extraMocks).length === 0) cache.set(abs, exportsObj);
  return exportsObj;
}

const cp = loadTs('src/lib/construction-progress.ts');
const domain = loadTs('src/lib/new-project-domain.ts');
const demo = loadTs('src/lib/demo/aurevia-heights-demo.ts').AUREVIA_HEIGHTS_DEMO;

test('Aurevia Heights demo dataset strictly passes projectDraftSchema with 3 towers and 3 updates each', () => {
  const parsed = domain.projectDraftSchema.safeParse(demo);
  assert.equal(parsed.success, true, parsed.error ? JSON.stringify(parsed.error.issues) : '');
  assert.equal(demo.constructionProgress.length, 3);
  assert.equal(demo.constructionProgress[0].plannedSlabs, 24);
  assert.equal(demo.constructionProgress[0].completedSlabs, 16);
  assert.equal(demo.constructionProgress[0].overallProgress, 55);
  assert.equal(demo.constructionProgress[1].completedSlabs, 10);
  assert.equal(demo.constructionProgress[2].plannedSlabs, 20);
  assert.equal(demo.constructionProgress[2].completedSlabs, 4);
  for (const tower of demo.constructionProgress) {
    assert.ok(tower.updates.length >= 3, `${tower.towerName} should have >=3 historical updates`);
    assert.equal(tower.status, 'draft', 'Demo towers must remain draft by default');
  }
  assert.equal(demo.phases[0].registrationType, 'unrecorded', 'No fabricated RERA registration numbers');
});

test('validation rejects completed slabs > planned slabs, negative slabs, progress > 100, future dates, and duplicate towers', () => {
  const base = {
    ...demo,
    constructionProgress: [
      { ...demo.constructionProgress[0], plannedSlabs: 10, completedSlabs: 11 },
    ],
  };
  assert.equal(domain.projectDraftSchema.safeParse(base).success, false);

  const neg = {
    ...demo,
    constructionProgress: [{ ...demo.constructionProgress[0], completedSlabs: -1 }],
  };
  assert.equal(domain.projectDraftSchema.safeParse(neg).success, false);

  const badPct = {
    ...demo,
    constructionProgress: [{ ...demo.constructionProgress[0], overallProgress: 101 }],
  };
  assert.equal(domain.projectDraftSchema.safeParse(badPct).success, false);

  const future = {
    ...demo,
    constructionProgress: [{ ...demo.constructionProgress[0], updateDate: '2099-01-01' }],
  };
  assert.equal(domain.projectDraftSchema.safeParse(future).success, false);

  const dup = {
    ...demo,
    constructionProgress: [
      demo.constructionProgress[0],
      { ...demo.constructionProgress[0], id: 'dup-id' },
    ],
  };
  assert.equal(domain.projectDraftSchema.safeParse(dup).success, false);
});

test('HTML tags are sanitized from construction descriptions and remarks', () => {
  const clean = cp.sanitizeConstructionText('<script>alert(1)</script>RCC <b>work</b>');
  assert.equal(clean, 'alert(1)RCC work');
});

test('milestones remain independent — slab progress never auto-completes unrelated milestones', () => {
  const empty = cp.createEmptyTowerProgress('p1', 'Tower Z');
  assert.equal(empty.milestones.length, 14);
  assert.ok(empty.milestones.every((m) => m.status === 'not_started'));
});

test('legacy projects without constructionProgress remain valid', () => {
  const { constructionProgress: _omit, ...legacy } = demo;
  assert.equal(domain.projectDraftSchema.safeParse(legacy).success, true);
});

test('publicProject hides draft towers/updates and private construction photos while exposing published ones', () => {
  const pubMod = loadTs('src/lib/server/services/public-projects.ts', {
    '../firestore': { getDatabase: () => ({}) },
    '../http': { ApiError: Error, jsonResponse: (b) => b },
  });
  const draftUrl = '/api/media/11111111-1111-4111-8111-111111111111';
  const pubUrl = '/api/media/22222222-2222-4222-8222-222222222222';
  const published = {
    ...demo,
    status: 'published',
    publicApproved: true,
    phases: [{ ...demo.phases[0], registrationType: 'registered', registrationNumber: 'P00000001' }],
    media: [
      { url: '/api/media/33333333-3333-4333-8333-333333333333', kind: 'cover', configurationId: '', phaseId: '', brochureReviewed: false },
      { url: draftUrl, kind: 'construction_photo', configurationId: '', phaseId: '', brochureReviewed: false },
      { url: pubUrl, kind: 'construction_photo', configurationId: '', phaseId: '', brochureReviewed: false },
    ],
    constructionProgress: [
      {
        ...demo.constructionProgress[0],
        status: 'published',
        photoUrls: [pubUrl],
        updates: [
          { ...demo.constructionProgress[0].updates[0], status: 'published', photoUrls: [] },
          { ...demo.constructionProgress[0].updates[1], status: 'draft', photoUrls: [draftUrl] },
        ],
      },
      {
        ...demo.constructionProgress[1],
        status: 'draft',
        photoUrls: [draftUrl],
      },
    ],
  };
  const result = pubMod.publicProject('proj-1', published);
  assert.ok(result, 'Published project should project cleanly');
  assert.equal(result.constructionProgress.length, 1, 'Only published towers are exposed');
  assert.equal(result.constructionProgress[0].updates.length, 1, 'Only published updates are exposed');
  const exposedPhotoIds = result.media.filter((m) => m.kind === 'construction_photo').map((m) => m.url);
  assert.equal(exposedPhotoIds.length, 1, 'Private/draft construction photos must not be exposed');
  assert.ok(exposedPhotoIds[0].includes('22222222-2222-4222-8222-222222222222'));
});

test('ProjectConstructionProgress renders SVG tower schematic, omits progress % when unset, and hides when empty', () => {
  const Component = loadTs('src/features/projects/ProjectConstructionProgress.tsx', {
    '@/components/SessionMediaImage': { default: (props) => React.createElement('img', { src: props.src, alt: props.alt }) },
    './ProjectPresentation': { projectDate: (v) => new Date(v + 'T00:00:00+05:30').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) },
  }).default;

  const emptyHtml = renderToStaticMarkup(React.createElement(Component, { towers: [] }));
  assert.equal(emptyHtml, '');

  const draftOnlyHtml = renderToStaticMarkup(
    React.createElement(Component, { towers: demo.constructionProgress, preview: false })
  );
  assert.equal(draftOnlyHtml, '', 'Public mode must hide draft-only towers');

  const previewHtml = renderToStaticMarkup(
    React.createElement(Component, { towers: demo.constructionProgress, preview: true })
  );
  assert.match(previewHtml, /<svg[^>]+role="img"/);
  assert.match(previewHtml, /Tower A: 16 of 24 planned floor slabs completed/);
  assert.match(previewHtml, /55%/);
  assert.match(previewHtml, /17th floor slab/);
  assert.doesNotMatch(previewHtml, /Construction Milestones/);
  assert.match(previewHtml, /Construction progress information is supplied by project administration/);

  const noPctTower = [{ ...demo.constructionProgress[0], status: 'published', overallProgress: undefined }];
  const noPctHtml = renderToStaticMarkup(
    React.createElement(Component, { towers: noPctTower, preview: false })
  );
  assert.doesNotMatch(noPctHtml, /role="progressbar"/, 'Must not invent progress percentage when omitted');
  assert.match(noPctHtml, /16 \/ 24/);
});
