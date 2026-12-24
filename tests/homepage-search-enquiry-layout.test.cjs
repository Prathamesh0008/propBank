const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');

const { renderToStaticMarkup } = require('react-dom/server');
const { isolated } = require('./fixtures/native-server.cjs');

const compile = path =>
  ts.transpileModule(
    fs.readFileSync(path, 'utf8'),
    {
      compilerOptions: {
        module: 1,
        target: 99,
        jsx: 4,
        esModuleInterop: true
      }
    }
  ).outputText;

function load(file, mocks) {
  const out = {};
  const native = isolated();

  new Function('exports', 'require', compile(file))(
    out,
    name => {
      if (name in mocks) {
        return mocks[name];
      }

      if (name.endsWith('.module.css')) {
        return {
          __esModule: true,
          default: new Proxy({}, {
            get: (_, key) => String(key)
          })
        };
      }

      if (name.startsWith('@/lib/')) {
        return native.load(name);
      }

      return require(name);
    }
  );

  return out;
}

const nodes = node =>
  !node || typeof node !== 'object'
    ? []
    : [
        node,
        ...React.Children.toArray(
          node.props?.children
        ).flatMap(nodes)
      ];

test('homepage contains one enquiry presentation beside search, without a More filters option', () => {
  const Search = () => null;
  const Inquiry = () => null;
  const Advanced = () => null;
  const Featured = () => null;
  const noop = () => null;

  const hook = new Proxy(
    {
      siteSettings: {},
      budgetRange: { min: 0, max: 0 },
      selectedCategories: [],
      getFilteredProperties: () => []
    },
    {
      get: (obj, key) =>
        key in obj ? obj[key] : noop
    }
  );

  const Page = load(
    'src/features/landing-page/LandingPage.tsx',
    {
      '@/features/landing-page/useLandingProperties': {
        useLandingProperties: () => hook
      },

      '@/features/landing-page/AnnouncementBanner': {
        AnnouncementBanner: noop
      },

      '@/features/landing-page/HeroSection': {
        HeroSection: noop
      },

      './HeroPropertySearch': {
        HeroPropertySearch: Search
      },

      '@/features/landing-page/QuickInquirySection': {
        QuickInquirySection: Inquiry
      },

      '@/features/landing-page/SearchFilterSection': {
        SearchFilterSection: Advanced
      },

      '@/features/landing-page/PropertiesSection': {
        PropertiesSection: Featured
      },

      './PropertyManagementServices': {
        PropertyManagementServices: noop
      },

      './PortfolioSections': {
        PropertyManagementSections: noop,
        PortfolioCallToAction: noop
      }
    }
  ).default;

  const tree = Page();
  const all = nodes(tree);

  const wrapper = all.find(
    n => n.props?.className === 'discoveryGrid'
  );

  assert.ok(wrapper);

  const children = React.Children.toArray(
    wrapper.props.children
  );

  assert.equal(children.length, 2);
  assert.equal(children[0].type, 'section');

  assert.ok(
    nodes(children[0]).some(
      n => n.type === Search && n.props.embedded
    )
  );

  assert.ok(
    !nodes(children[0]).some(
      n => n.type === Advanced
    )
  );

  assert.ok(
    !all.some(n => n.type === 'details')
  );

  assert.equal(children[1].type, Inquiry);
  assert.equal(children[1].props.embedded, true);

  assert.equal(
    all.filter(n => n.type === Inquiry).length,
    1
  );

  assert.equal(
    all.filter(n => n.type === Search).length,
    1
  );

  assert.ok(
    !nodes(wrapper).some(n => n.type === Featured)
  );

  assert.ok(
    all.find(n => n.type === Featured)
      .props.observerTargetRef !== undefined
  );
});

test('embedded enquiry reuses one existing form, preserves the enquiry anchor and suppresses the old photo/story', () => {
  const Form = props =>
    React.createElement('form', {
      'data-existing-general-inquiry': true,
      'data-compact': String(props.compact),
      'data-header-hidden': String(props.hideHeader),
      'data-demo-disabled': String(
        props.disableDemoAutofill
      )
    });

  const { QuickInquirySection } = load(
    'src/features/landing-page/QuickInquirySection.tsx',
    {
      '@/features/landing-page/GeneralInquiryForm': {
        __esModule: true,
        default: Form
      },

      'next/image': {
        __esModule: true,
        default: props =>
          React.createElement('img', {
            src: props.src,
            alt: props.alt
          })
      }
    }
  );

  const html = renderToStaticMarkup(
    React.createElement(
      QuickInquirySection,
      { embedded: true }
    )
  );

  assert.equal(
    (html.match(/<form /g) || []).length,
    1
  );

  assert.match(html, /id="quick-inquiry"/);
  assert.match(html, /Client Enquiry/);
  assert.match(html, /data-compact="true"/);
  assert.match(html, /data-header-hidden="true"/);
  assert.match(html, /data-demo-disabled="true"/);

  assert.doesNotMatch(
    html,
    /<img|Let's Find Your/
  );

  const original = renderToStaticMarkup(
    React.createElement(QuickInquirySection)
  );

  assert.match(original, /about-residences.webp/);
  assert.match(original, /Let(?:&#x27;|')s Find Your/);

  assert.equal(
    (original.match(/<form /g) || []).length,
    1
  );
});

test('layout uses bounded columns, normal document flow and stacked full-width mobile controls', () => {
  const page = fs.readFileSync(
    'src/features/landing-page/LandingPage.module.css',
    'utf8'
  );

  const search = fs.readFileSync(
    'src/features/landing-page/HeroPropertySearch.module.css',
    'utf8'
  );

  const inquiry = fs.readFileSync(
    'src/features/landing-page/QuickInquirySection.module.css',
    'utf8'
  );

  assert.match(
    page,
    /grid-template-columns:minmax\(0,\.55fr\) minmax\(0,\.45fr\);align-items:start/
  );

  assert.match(
    page,
    /@media\(max-width:1023px\)\{\.discoveryGrid\{grid-template-columns:minmax\(0,1fr\)/
  );

  assert.match(
    search,
    /\.section\.embedded\{padding:0;margin:0;z-index:auto/
  );

  assert.match(
    search,
    /\.embedded \.submit\{grid-column:1 \/ -1;width:100%/
  );

  assert.match(
    search,
    /@media\(max-width:767px\)\{\.embedded \.panel\{grid-template-columns:minmax\(0,1fr\)/
  );

  assert.match(
    inquiry,
    /\.embedded\.form button\[type="submit"\]\{width:100%\}/
  );

  assert.doesNotMatch(
    page,
    /\.discovery[^}]*margin-top:-/
  );
});