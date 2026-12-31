const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isolated, users, properties, request, route, context } = require('./fixtures/native-server.cjs');

const activeTenant = (overrides = {}) => ({
  id: 'T1',
  propertyId: 'P',
  ownerUID: 'owner',
  userUID: 'tenant',
  firstName: 'Sam',
  lastName: 'Rivera',
  email: 'tenant@test.invalid',
  isActive: true,
  linkConfirmationRequired: false,
  monthlyRent: '25000',
  ...overrides,
});

const patchProperty = (app, id, body, uid = 'owner') =>
  route(app, 'properties/[id]').PATCH(request('/properties/' + id, uid, 'PATCH', body), context(id));

test('owner edit of permitted fields notifies active accepted tenant once and preserves admin notification', async () => {
  const app = isolated({
    users,
    properties: {
      P: { ...properties.P, ownerUID: 'owner', title: 'Old Name', floor: '3', tenants: [activeTenant()] },
    },
    tenants: { T1: activeTenant() },
  });

  const res = await patchProperty(app, 'P', {
    title: 'Skyline Residency',
    floor: '5',
    specificComments: 'Freshly painted living room',
  });
  assert.equal(res.status, 200, await res.clone().text());

  const tenantEmails = Object.values(app.state.email_deliveries || {}).filter(
    (d) => d.recipientRole === 'tenant' && d.eventType === 'property.updated'
  );
  assert.equal(tenantEmails.length, 1, 'Active accepted tenant must receive exactly 1 notification');
  assert.match(tenantEmails[0].text || '', /Property name: Old Name → Skyline Residency/);
  assert.match(tenantEmails[0].text || '', /Floor: 3 → 5/);
  assert.match(tenantEmails[0].text || '', /Additional comments/);

  const adminNotices = Object.values(app.state.admin_notifications || {}).filter(
    (n) => n.propertyId === 'P'
  );
  assert.equal(adminNotices.length, 1, 'Existing admin notification must be preserved');
});

test('owner edit on tenant-created property with accepted owner connection also notifies active tenant', async () => {
  const app = isolated({
    users,
    properties: {
      P: {
        ...properties.P,
        ownerUID: 'owner',
        createdAs: 'tenant',
        ownershipVerification: 'verified',
        title: 'Tenant Added Flat',
        tenants: [activeTenant()],
      },
    },
    tenants: { T1: activeTenant() },
  });

  const res = await patchProperty(app, 'P', { specificComments: 'Lobby intercom updated' });
  assert.equal(res.status, 200, await res.clone().text());

  const tenantEmails = Object.values(app.state.email_deliveries || {}).filter(
    (d) => d.recipientRole === 'tenant' && d.eventType === 'property.updated'
  );
  assert.equal(tenantEmails.length, 1);
});

test('pending, unverified, removed, or former tenants receive NO notification', async () => {
  for (const variant of [
    { isActive: true, linkConfirmationRequired: true },
    { isActive: false, linkConfirmationRequired: false },
    { isActive: true, userUID: '' },
  ]) {
    const app = isolated({
      users,
      properties: {
        P: { ...properties.P, ownerUID: 'owner', tenants: [activeTenant(variant)] },
      },
      tenants: { T1: activeTenant(variant) },
    });

    const res = await patchProperty(app, 'P', { specificComments: 'Garden trimmed' });
    assert.equal(res.status, 200, await res.clone().text());

    const tenantEmails = Object.values(app.state.email_deliveries || {}).filter(
      (d) => d.recipientUID === 'tenant' && d.sourceEventType === 'property.updated'
    );
    assert.equal(tenantEmails.length, 0, `Expected 0 tenant notifications for ${JSON.stringify(variant)}`);
  }
});

test('vacant property with no tenant retains admin-only notification behavior', async () => {
  const app = isolated({
    users,
    properties: {
      P: { ...properties.P, ownerUID: 'owner', rentalStatus: 'available', tenants: [] },
    },
    tenants: {},
  });

  const res = await patchProperty(app, 'P', { specificComments: 'Ready for viewing' });
  assert.equal(res.status, 200, await res.clone().text());

  const tenantEmails = Object.values(app.state.email_deliveries || {}).filter(
    (d) => d.recipientRole === 'tenant'
  );
  assert.equal(tenantEmails.length, 0);

  const adminNotices = Object.values(app.state.admin_notifications || {}).filter(
    (n) => n.propertyId === 'P'
  );
  assert.equal(adminNotices.length, 1);
});

test('locked contractual field edit still returns 409 and sends NO notification', async () => {
  const app = isolated({
    users,
    properties: {
      P: { ...properties.P, ownerUID: 'owner', monthlyRent: '25000', tenants: [activeTenant()] },
    },
    tenants: { T1: activeTenant() },
  });

  const res = await patchProperty(app, 'P', { monthlyRent: '30000' });
  assert.equal(res.status, 409);

  const notices = Object.values(app.state.email_deliveries || {});
  assert.equal(notices.length, 0);
});

test('no-op owner edit sends NO notifications', async () => {
  const app = isolated({
    users,
    properties: {
      P: { ...properties.P, ownerUID: 'owner', title: 'Same Name', tenants: [activeTenant()] },
    },
    tenants: { T1: activeTenant() },
  });

  const res = await patchProperty(app, 'P', { title: 'Same Name' });
  assert.equal(res.status, 200, await res.clone().text());

  const tenantEmails = Object.values(app.state.email_deliveries || {}).filter(
    (d) => d.recipientRole === 'tenant'
  );
  assert.equal(tenantEmails.length, 0);
});

test('tenant edit of submitted property notifies verified owner and admin with safe change summary', async () => {
  const app = isolated({
    users,
    properties: {
      P: {
        ...properties.P,
        ownerUID: 'owner',
        createdAs: 'tenant',
        submittedByUID: 'tenant',
        ownershipVerification: 'verified',
        title: 'Example Residency',
        floor: '3',
        tenants: [activeTenant()],
      },
    },
    tenants: { T1: activeTenant() },
  });

  const res = await patchProperty(app, 'P', {
    title: 'Example Residency Tower A',
    floor: '4',
    specificComments: 'Corner unit balcony cleaned',
  }, 'tenant');
  assert.equal(res.status, 200, await res.clone().text());

  const ownerEmails = Object.values(app.state.email_deliveries || {}).filter(
    (d) => d.recipientRole === 'owner' && d.eventType === 'property.updated'
  );
  assert.equal(ownerEmails.length, 1, 'Verified connected owner must receive 1 notification');
  assert.match(ownerEmails[0].text || '', /Property name: Example Residency → Example Residency Tower A/);
  assert.match(ownerEmails[0].text || '', /Floor: 3 → 4/);
  assert.match(ownerEmails[0].text || '', /Additional comments: Previous → Updated/);
  assert.doesNotMatch(ownerEmails[0].text || '', /Corner unit balcony cleaned/);

  const selfEmails = Object.values(app.state.email_deliveries || {}).filter(
    (d) => d.recipientRole === 'tenant' && d.eventType === 'property.updated'
  );
  assert.equal(selfEmails.length, 0, 'Tenant must not receive self-notification');

  const adminNotices = Object.values(app.state.admin_notifications || {}).filter(
    (n) => n.propertyId === 'P' && n.eventType === 'property.updated'
  );
  assert.equal(adminNotices.length, 1, 'Admin must receive notification with change summary');
  assert.match(adminNotices[0].message || '', /Floor: 3 → 4/);
});
