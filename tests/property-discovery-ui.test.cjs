const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('approved discovery hero uses an attributed local photograph and the requested heading', () => {
  const source = fs.readFileSync('src/features/search/SearchResults.tsx', 'utf8');
  const css = fs.readFileSync('src/features/search/SearchResults.module.css', 'utf8');

  assert.match(source, /<h1>\s*Find your\s+<em>next space\.<\/em>\s*<\/h1>/);
  assert.match(css, /url\('\/images\/hero\/urban-residences\.webp'\)/);
  assert.ok(fs.existsSync('public/images/hero/urban-residences.webp'));
  assert.match(fs.readFileSync('public/images/hero/SOURCES.md', 'utf8'), /urban-residences.webp/);
  assert.match(css, /linear-gradient\(90deg,#faf7f1/);
});

test('listing presentation preserves real media, safe fallback and existing working actions without decorative wishlist controls', () => {
  const source = fs.readFileSync('src/features/search/SearchResults.tsx', 'utf8');
  const css = fs.readFileSync('src/features/search/SearchResults.module.css', 'utf8');

  assert.match(source, /property\.images\?\.\[0\]\s*\|\|\s*placeholderImage/);
  assert.doesNotMatch(source, /Heart|Wishlist|images.unsplash/);
  assert.match(source, /data-demo-autofill="off"/);
  assert.match(source, /View\s+Property/);
  assert.match(source, /handleEnquireProperty\(\s*property\s*\)/);
  assert.doesNotMatch(css, /repeat\(4,minmax/);
  assert.match(css, /\.resultsGrid\{[^}]*repeat\(3,minmax/);
  assert.match(css, /max-width:800px/);
  assert.match(css, /max-width:550px/);
});