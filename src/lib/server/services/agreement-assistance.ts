import { createHash } from 'node:crypto';
import 'server-only';
import { formatDisplayDate, formatDisplayDateTime } from '@/lib/date-format';
import { formatPropertyAddress } from '@/lib/property-address';
import { AccessError } from '../auth';
import { COLLECTIONS, getDatabase } from '../firestore';
import { ApiError, jsonResponse } from '../http';
import { authorizedOwnerUID, isPropertyTenant } from '../permissions';
import { escapeHtml } from './property-effects';
import { identity, readObject } from './domain-contracts';
import { isRecord, stringValue as s, type RecordData } from './contracts';
import { throttleRelationshipAction } from './relationship-links';
import { brandedEmail, dispatchEmailOutbox, emailDeliveryId, writeEmailOutbox, type TransactionalEmailEvent } from './transactional-email';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ASSISTANCE_RATE_WINDOW_MS = 60_000;

const textValue = (value: unknown) => typeof value === 'string' || typeof value === 'number'
  ? Array.from(String(value), character => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127 ? ' ' : character;
  }).join('').trim().slice(0, 500)
  : '';
const displayValue = (value: unknown) => textValue(value) || 'Not provided';
const statusValue = (value: unknown) => textValue(value).replaceAll('_', ' ') || 'Not provided';

function assistanceEmail(
  property: RecordData,
  account: { name: string; email: string; phone: string; uid: string },
  relationship: 'Owner' | 'Tenant',
  propertyId: string,
  requestReference: string,
  requestDate: string,
  tenancyId: string,
  recipient: string,
): TransactionalEmailEvent {
  const propertyName = textValue(property.buildingName || property.title);
  const unitNumber = textValue(property.unitNumber || property.flatNumber);
  const address = formatPropertyAddress(property);
  const sourceRoute = `/renew-agreement/${encodeURIComponent(propertyId)}`;
  const renewalStatus = isRecord(property.agreementRequest) && property.agreementRequest.kind === 'renewal'
    ? statusValue(property.agreementRequest.status)
    : 'Not available';
  const details: Array<[string, string][]> = [
    [
      ['Registered full name', displayValue(account.name)],
      ['Registered email address', displayValue(account.email)],
      ['Registered phone number', displayValue(account.phone)],
      ['Account UID', account.uid],
      ['Property relationship', relationship],
    ],
    [
      ['Property ID', propertyId],
      ['Property name', displayValue(propertyName)],
      ['Unit or flat number', displayValue(unitNumber)],
      ['Property address', displayValue(address)],
    ],
    [
      ['Current agreement start date', formatDisplayDate(property.agreementStartDate, {}, 'Not provided')],
      ['Current agreement expiry date', formatDisplayDate(property.agreementEndDate, {}, 'Not provided')],
      ['Current agreement status', statusValue(property.agreementStatus)],
      ['Existing renewal request status', renewalStatus],
      ['Relevant tenancy ID', displayValue(tenancyId)],
    ],
    [
      ['Request type', 'Agreement Renewal Assistance'],
      ['Source page', 'Agreement Renewal'],
      ['Source route', sourceRoute],
      ['Action', 'Contact Admin'],
      ['Request reference ID', requestReference],
      ['Request date and time', requestDate],
    ],
  ];
  const headings = ['Account Details', 'Property Details', 'Agreement Details', 'Request Information'];
  const bodyHtml = [
    '<p>A user has requested assistance from the Agreement Renewal page.</p>',
    ...details.map((rows, index) => `<h2>${headings[index]}</h2><dl>${rows.map(([label, value]) => `<dt><strong>${escapeHtml(label)}</strong></dt><dd>${escapeHtml(value)}</dd>`).join('')}</dl>`),
    '<p>Please review this request and contact the user regarding their agreement renewal.</p>',
  ].join('');
  const bodyText = [
    'A user has requested assistance from the Agreement Renewal page.',
    ...details.flatMap((rows, index) => [headings[index], ...rows.map(([label, value]) => `${label}: ${value}`)]),
    'Please review this request and contact the user regarding their agreement renewal.',
  ].join('\n');
  const content = brandedEmail(
    'Agreement Renewal Assistance',
    bodyHtml,
    bodyText,
    { label: 'Review property details', path: `/admin?tab=properties&propertyId=${encodeURIComponent(propertyId)}` },
  );
  return {
    eventType: 'agreement.renewal_assistance',
    eventId: requestReference,
    recipientRole: 'admin',
    recipientEmail: recipient,
    propertyId,
    recordId: requestReference,
    templateId: 'agreement-renewal-assistance',
    templateVersion: 1,
    subject: `Agreement Renewal Assistance – ${propertyId}`,
    ...content,
    idempotencyKey: `agreement-renewal-assistance:${requestReference}:admin`,
  };
}

function canonicalTenancyMatches(record: RecordData, property: RecordData, propertyId: string, embedded: RecordData) {
  return record.propertyId === propertyId
    && record.ownerUID === property.ownerUID
    && record.isActive === true
    && record.linkConfirmationRequired !== true
    && !!record.userUID
    && record.userUID === embedded.userUID;
}

export async function requestAgreementRenewalAssistance(request: Request) {
  const user = await identity(request, true);
  let body: RecordData;
  try {
    body = await readObject(request, 4096);
  } catch {
    throw new ApiError(400, 'Invalid request body');
  }
  if (Object.keys(body).some(key => !['propertyId', 'idempotencyKey'].includes(key))
    || typeof body.propertyId !== 'string'
    || typeof body.idempotencyKey !== 'string') {
    throw new ApiError(400, 'Only propertyId and idempotencyKey are accepted');
  }
  const propertyId = body.propertyId.trim();
  const idempotencyKey = body.idempotencyKey;
  if (!propertyId || propertyId.length > 200 || propertyId.includes('/') || textValue(propertyId) !== propertyId) throw new ApiError(400, 'Valid property ID required');
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) throw new ApiError(400, 'Valid idempotency key required');

  const recipient = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!emailPattern.test(recipient)) throw new ApiError(503, 'Admin email delivery is not configured. Please try again later.');

  const requestReference = createHash('sha256')
    .update(`agreement-renewal-assistance:v1:${user.uid}:${propertyId}:${idempotencyKey}`)
    .digest('hex');
  const db = getDatabase();
  const propertyRef = db.collection(COLLECTIONS.properties).doc(propertyId);
  const notificationRef = db.collection(COLLECTIONS.adminNotifications).doc(requestReference);
  if (!(await notificationRef.get()).exists) {
    await throttleRelationshipAction(user.uid, `agreement-renewal-assistance:${propertyId}`, 1, {
      windowMs: ASSISTANCE_RATE_WINDOW_MS,
      idempotencyKey: requestReference,
    });
  }
  const profile = user.profile || {};
  const account = {
    uid: user.uid,
    name: textValue(profile.name),
    email: textValue(profile.email || user.email),
    phone: textValue(profile.phoneNumber),
  };
  let dispatchEvent: TransactionalEmailEvent | undefined;
  let persistedEmailStatus = 'pending';
  let duplicate = false;

  await db.runTransaction(async tx => {
    dispatchEvent = undefined;
    persistedEmailStatus = 'pending';
    duplicate = false;
    const propertySnapshot = await tx.get(propertyRef);
    if (!propertySnapshot.exists) throw new ApiError(404, 'Property not found');
    const property: RecordData = { ...propertySnapshot.data(), id: propertyId };
    const owner = authorizedOwnerUID(property) === user.uid;
    const tenants = Array.isArray(property.tenants) ? property.tenants.filter(isRecord) : [];
    const tenant = isPropertyTenant(user, {
      ownerUID: s(property.ownerUID),
      tenants: tenants as Parameters<typeof isPropertyTenant>[1]['tenants'],
    });
    if (!owner && !tenant) throw new AccessError(403, 'Property access required');
    const relationship: 'Owner' | 'Tenant' = owner ? 'Owner' : 'Tenant';
    const activeTenants = tenants.filter(value => value.isActive === true);
    const agreementRequest = isRecord(property.agreementRequest) ? property.agreementRequest : {};
    const selectedEmbedded = owner
      ? activeTenants.find(value => value.id === agreementRequest.tenancyId)
        || (activeTenants.length === 1 ? activeTenants[0] : undefined)
      : activeTenants.find(value => value.userUID === user.uid)
        || activeTenants.find(value => !value.userUID && value.linkConfirmationRequired !== true
          && s(value.email).toLowerCase() === user.email.toLowerCase());
    const tenancyId = selectedEmbedded && typeof selectedEmbedded.id === 'string'
      && selectedEmbedded.id.length <= 200 && !selectedEmbedded.id.includes('/')
      ? selectedEmbedded.id
      : '';
    const tenancyRef = tenancyId ? db.collection(COLLECTIONS.tenants).doc(tenancyId) : undefined;
    const [existingNotification, tenancySnapshot] = await Promise.all([
      tx.get(notificationRef),
      tenancyRef ? tx.get(tenancyRef) : Promise.resolve(null),
    ]);
    const canonicalTenancy = tenancySnapshot?.exists ? tenancySnapshot.data() as RecordData : undefined;
    const authorizedTenancy = canonicalTenancy && selectedEmbedded
      && canonicalTenancyMatches(canonicalTenancy, property, propertyId, selectedEmbedded)
      ? canonicalTenancy
      : undefined;
    const relevantTenancyId = authorizedTenancy ? tenancyId : '';
    const agreementStart = property.agreementStartDate || authorizedTenancy?.leaseStartDate;
    const agreementEnd = property.agreementEndDate || authorizedTenancy?.leaseEndDate;
    const requestDate = formatDisplayDateTime(new Date(), { timeZone: 'Asia/Kolkata' });
    const notificationEmail = assistanceEmail(
      { ...property, agreementStartDate: agreementStart, agreementEndDate: agreementEnd },
      account,
      relationship,
      propertyId,
      requestReference,
      requestDate,
      relevantTenancyId,
      recipient,
    );
    dispatchEvent = notificationEmail;
    const deliveryRef = db.collection(COLLECTIONS.emailDeliveries).doc(emailDeliveryId(notificationEmail));
    const deliverySnapshot = await tx.get(deliveryRef);
    persistedEmailStatus = deliverySnapshot.exists ? s(deliverySnapshot.data()?.status) || 'pending' : 'pending';

    if (existingNotification.exists) {
      duplicate = true;
      if (!deliverySnapshot.exists) persistedEmailStatus = s(existingNotification.data()?.emailStatus) || 'pending';
      return;
    }

    const now = new Date();
    const propertyName = textValue(property.buildingName || property.title) || 'Property name not provided';
    const requesterName = account.name || 'Account name not provided';
    const sourceRoute = `/renew-agreement/${encodeURIComponent(propertyId)}`;
    const description = `${requesterName} (${relationship}) requested assistance with agreement renewal for ${propertyName} (${propertyId}).`;
    const message = [
      description,
      `Account UID: ${account.uid}`,
      `Registered email: ${displayValue(account.email)}`,
      `Source page: Agreement Renewal`,
      `Source route: ${sourceRoute}`,
      `Submitted: ${requestDate}`,
      `Request reference: ${requestReference}`,
    ].join('\n');
    const notification: RecordData = {
      id: requestReference,
      type: 'agreement_renewal_assistance',
      title: 'Agreement Renewal Assistance',
      message,
      propertyId,
      propertyTitle: propertyName,
      propertyAddress: textValue(formatPropertyAddress(property)),
      userId: '',
      userName: requesterName,
      userEmail: account.email,
      userPhone: account.phone,
      requesterUID: account.uid,
      requesterRole: relationship,
      sourcePage: 'Agreement Renewal',
      sourceRoute,
      requestReference,
      timestamp: now,
      createdAt: now,
      updatedAt: now,
      isRead: false,
      readByUIDs: [],
      priority: 'medium',
      lifecycle: true,
      propertyActivity: false,
      participantReminder: false,
      participantUIDs: [],
      destination: `/admin?tab=properties&propertyId=${encodeURIComponent(propertyId)}`,
      emailDeliveryId: emailDeliveryId(notificationEmail),
      emailStatus: persistedEmailStatus,
      ...(relevantTenancyId ? { tenantId: relevantTenancyId } : {}),
    };

    tx.create(notificationRef, notification);
    if (!deliverySnapshot.exists) writeEmailOutbox(tx, [notificationEmail]);
  });

  if (dispatchEvent) dispatchEmailOutbox([dispatchEvent]);
  return jsonResponse({
    success: true,
    message: 'Your request has been sent to Admin.',
    requestReference,
    duplicate,
    emailStatus: persistedEmailStatus,
  }, duplicate ? 200 : 201);
}
