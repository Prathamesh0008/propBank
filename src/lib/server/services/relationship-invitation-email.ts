import { invitationReviewPath } from '@/lib/email-links';
import {
  ownerConnectionSummary,
  relationshipReviewDetails
} from '@/lib/relationship-review';
import { formatDisplayDate } from '@/lib/date-format';
import { renderTransactionalEmail } from '@/lib/email-design';
import 'server-only';
import { createHash } from 'node:crypto';
import type {
  DocumentReference,
  Transaction
} from 'firebase-admin/firestore';
import { normalizeEmailAddress } from '@/lib/email-address';
import { currentConnectionState } from '@/lib/relationship-link-state';
import { getFirebaseAdminAuth } from '../firebase-admin';
import { COLLECTIONS, getDatabase } from '../firestore';
import {
  stringValue as s,
  type RecordData
} from './contracts';
import {
  emailDeliveryId,
  writeEmailOutbox,
  type TransactionalEmailEvent
} from './transactional-email';
import { DEFAULT_EMAIL_SENDER } from './resend';

export type InvitationIntent = {
  claimId: string;
  email: unknown;
  property?: RecordData;
  tenant?: RecordData;
};

type Kind = 'owner' | 'tenant';

type InvitationDetails = {
  claimId?: string;
  recipientName?: string;
  tenantName?: string;
  ownerName?: string;
  property?: RecordData;
  tenant?: RecordData;
  verifiedRecipient?: boolean;
  requestedAt?: unknown;
};

const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');

const escape = (value: string) =>
  value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]!));

const variants = {
  owner: {
    subject: 'Property Ownership Verification Request | PropBank',
    heading: 'Review an ownership request',
    cta: 'Review Ownership Request',
    paragraphs: [
      'A tenant has submitted property information and identified you as the owner.',
      'To review this request, please sign in or create your account and complete the required ownership verification.',
      'No property ownership access has been granted.',
    ],
  },

  tenant: {
    subject: 'New Tenancy Invitation | PropBank',
    heading: 'New Tenancy Invitation',
    cta: 'Review Tenancy Invitation',
    paragraphs: [
      'You have received a tenancy invitation from a property owner.',
      'Review the available property and agreement information below.',
      'Sign in or create your account to accept or reject this invitation.',
    ],
  },
} as const;

function publicOrigin(): string | null {
  try {
    const url = new URL(
      process.env.APP_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      ''
    );

    if (
      url.username ||
      url.password ||
      !['https:', 'http:'].includes(url.protocol) ||
      (
        process.env.NODE_ENV === 'production' &&
        url.protocol !== 'https:'
      )
    ) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

function formatMoney(value: unknown): string | undefined {
  if (
    value === undefined ||
    value === null ||
    value === ''
  ) {
    return undefined;
  }

  const amount = Number(value);

  if (!Number.isFinite(amount) || amount < 0) {
    return undefined;
  }

  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function invitationEmailTemplate(
  kind: Kind,
  adminIntake = false,
  registered = false,
  details: InvitationDetails = {}
) {
  const origin = publicOrigin();

  if (!origin) return null;

  const baseVariant = variants[kind];

  const variant = adminIntake
    ? {
        ...baseVariant,
        paragraphs: [
          kind === 'owner'
            ? 'PropBank Admin submitted a property and nominated you as the prospective owner.'
            : 'PropBank Admin submitted a tenancy invitation for your review.',

          registered
            ? 'Sign in with the verified account that received this invitation, then review and accept or reject the relationship.'
            : 'Create an account or sign in, verify the same email address that received this invitation, then review and accept or reject the relationship.',

          'No ownership or tenancy access is granted by this email. Tenant access requires both owner and tenant acceptance.',
        ],
      }
    : baseVariant;

  const path = invitationReviewPath(
    details.claimId,
    registered
  );

  const subject = registered
    ? (
        kind === 'tenant'
          ? 'Action Required: Review Tenancy Invitation'
          : 'Action Required: Review Ownership Invitation'
      )
    : (
        kind === 'tenant'
          ? "You're Invited to Join PropBank — Rental Invitation"
          : "You're Invited to Join PropBank — Ownership Invitation"
      );

  const cta = registered
    ? variant.cta
    : 'Create Account & Review Invitation';

  const supportEmail = normalizeEmailAddress(
    process.env.SUPPORT_EMAIL ||
    process.env.FROM_EMAIL ||
    DEFAULT_EMAIL_SENDER
  );

  const ignore =
    'If you do not recognize this invitation, please ignore it or report it to our support team.';

  const summary: RecordData =
    kind === 'owner' && details.property
      ? ownerConnectionSummary(details.property, {
          tenantName: details.tenantName,
          requestStatus: 'Awaiting Owner response',
          requestedAt: details.requestedAt,
        })
      : {};

  // Tenant invitation property and agreement summary.
  if (
    kind === 'tenant' &&
    !adminIntake &&
    details.property
  ) {
    Object.assign(
      summary,
      {
        ownerName: details.ownerName,
      },
      ownerConnectionSummary(details.property)
    );

    // Financial terms require a verified,
    // explicitly authorized recipient.
  }

  const labels: Record<string, string> = {
    ownerName: 'Owner name',
    propertyName: 'Property',
    propertyId: 'Property ID',
    propertyType: 'Property type',
    configuration: 'Configuration',
    buildingName: 'Building / society',
    locality: 'Locality',
    city: 'City',
    district: 'District',
    tenantName: 'Tenant',
    monthlyRent: 'Monthly rent',
    securityDeposit: 'Security deposit',
    agreementStartDate: 'Agreement start',
    agreementEndDate: 'Agreement end',
    paymentDueDate: 'Rent due date',
    requestDate: 'Requested',
    requestStatus: 'Request status',
  };

  const rows = Object.entries(summary)
    .filter(
      ([, value]) =>
        value !== undefined &&
        value !== null &&
        value !== ''
    )
    .map(([key, value]) => ({
      label: labels[key] || key,
      value: String(value),
    }));

  const propertyTypeRow = rows.find(
    row => row.label === 'Property type'
  );

  if (propertyTypeRow) {
    propertyTypeRow.value =
      propertyTypeRow.value.replace(
        /^./,
        char => char.toUpperCase()
      );
  }

  const paragraphs: string[] = [
    ...variant.paragraphs
  ];

if (kind === 'tenant' && !adminIntake) {
    paragraphs.push(
      'Sign in with your verified email address to securely review the complete rental and agreement details.'
    );
  }

  const supportText =
    `Report an unsolicited invitation or contact support${
      supportEmail ? `: ${supportEmail}` : ''
    }.`;

  const bodyHtml =
    paragraphs
      .map(text => `<p>${escape(text)}</p>`)
      .join('') +
    `<p>${escape(supportText)}</p>`;

  const bodyText =
    paragraphs.join('\n\n') +
    `\n\n${supportText}`;

  return {
    subject,

    ...renderTransactionalEmail(
      variant.heading,
      bodyHtml,
      bodyText,
      {
        label: cta,
        path,
      },
      {
        greeting: registered
          ? details.recipientName
          : undefined,

        preheader: variant.paragraphs[0],

        nextStep:
          ignore +
          ' This invitation does not verify an identity or authorize property access.',

        rows,
      }
    ),
  };
}

/**
 * Stage only explicit new-intake intents.
 * Callers never invoke this on discovery.
 */
export async function stageInvitationEmails(
  tx: Transaction,
  freshClaims: RecordData[],
  intents: InvitationIntent[]
) {
  const ready: TransactionalEmailEvent[] = [];

  const suppressed: Array<{
    event: TransactionalEmailEvent;
    reason: string;
  }> = [];

  const controls = new Map<
    string,
    {
      ref: DocumentReference;
      count: number;
      changed: boolean;
      expiresAt: Date;
    }
  >();

  const actors = new Map<string, boolean>();

  const now = new Date();

  const hour = Math.floor(
    now.getTime() / 3600000
  );

  const day = Math.floor(
    now.getTime() / 86400000
  );

  for (const claim of freshClaims) {
    const intent = intents.find(
      item => item.claimId === claim.id
    );

    const email = normalizeEmailAddress(
      intent?.email
    );

    if (
      !email ||
      !intent ||
      ['linked', 'expired', 'rejected'].includes(
        currentConnectionState(claim)
      )
    ) {
      continue;
    }

    const kind = claim.relationship;

    if (kind !== 'owner' && kind !== 'tenant') {
      continue;
    }

    const actor = s(
      claim.invitationAuthorizedByUID ||
      claim.createdByUID
    );

    if (
      kind === 'tenant' &&
      !claim.adminIntake &&
      (
        !claim.ownerUID ||
        claim.authorizedByUID !== claim.ownerUID ||
        actor !== claim.ownerUID
      )
    ) {
      continue;
    }

    if (!actor) continue;

    const recipientProfile = claim.candidateUID
      ? (
          await tx.get(
            getDatabase()
              .collection(COLLECTIONS.users)
              .doc(s(claim.candidateUID))
          )
        ).data()
      : undefined;

    const actorProfile = (
      await tx.get(
        getDatabase()
          .collection(COLLECTIONS.users)
          .doc(actor)
      )
    ).data();

    // Ensure the supplied property and tenancy belong
    // to the exact invitation being processed.
    const tenantContext =
      kind === 'tenant' &&
      !claim.adminIntake &&
      intent.property?.id === claim.propertyId &&
      intent.property?.ownerUID === claim.ownerUID &&
      intent.tenant?.id === claim.tenantId &&
      intent.tenant?.propertyId === claim.propertyId &&
      intent.tenant?.ownerUID === claim.ownerUID &&
      normalizeEmailAddress(
        claim.recipientEmailNormalized
      ) === email;

    let verifiedRecipient = false;

    if (
      tenantContext &&
      claim.candidateUID &&
      claim.authorizedCandidateUID === claim.candidateUID &&
      recipientProfile &&
      recipientProfile.isActive !== false
    ) {
      try {
        const account =
          await getFirebaseAdminAuth().getUser(
            s(claim.candidateUID)
          );

        verifiedRecipient =
          !account.disabled &&
          account.emailVerified === true &&
          normalizeEmailAddress(account.email) === email;
      } catch {
        verifiedRecipient = false;
      }
    }

    const content = invitationEmailTemplate(
      kind,
      claim.adminIntake === true,
      !!claim.candidateUID,
      {
        claimId: s(claim.id),

        recipientName:
          typeof recipientProfile?.name === 'string'
            ? recipientProfile.name
            : undefined,

        tenantName:
          kind === 'owner'
            ? s(actorProfile?.name)
            : undefined,

        ownerName:
          tenantContext
            ? s(actorProfile?.name)
            : undefined,

        property:
          kind === 'owner' || tenantContext
            ? intent.property
            : undefined,

        tenant:
          tenantContext
            ? intent.tenant
            : undefined,

        verifiedRecipient,

        requestedAt: claim.createdAt,
      }
    );

    const idempotencyKey =
      `relationship-invitation-v1-${hash(
        `${kind}:${s(claim.id)}`
      )}`;

    const event: TransactionalEmailEvent = {
      eventType: `relationship.${kind}_invitation`,

      eventId: s(claim.id),

      recipientRole: `reported_${kind}_invitation`,

      recipientEmail: email,

      propertyId: s(claim.propertyId),

      recordId: s(claim.id),

      invitationClaimId: s(claim.id),

      templateId: `relationship-${kind}-invitation`,

      templateVersion: 1,

      idempotencyKey,

      subject:
        content?.subject ||
        variants[kind].subject,

      html: content?.html || '',

      text: content?.text || '',
    };

    const ref = getDatabase()
      .collection(
        COLLECTIONS.emailDeliveries ||
        'email_deliveries'
      )
      .doc(emailDeliveryId(event));

    if ((await tx.get(ref)).exists) {
      continue;
    }

    if (!actors.has(actor)) {
      actors.set(
        actor,
        !!actorProfile &&
        actorProfile.isActive !== false &&
        (
          !claim.adminIntake ||
          (
            actorProfile.role === 'admin' &&
            claim.adminAuthorizedByUID === actor
          )
        )
      );
    }

    if (!actors.get(actor)) {
      suppressed.push({
        event,
        reason: 'Sender is not active',
      });

      continue;
    }

    if (!content) {
      suppressed.push({
        event,
        reason:
          'Invitation application URL requires configuration',
      });

      continue;
    }

    const windows = [
      {
        key: `sender-hour:${actor}:${hour}`,
        limit: 10,
        expiresAt: new Date(
          (hour + 2) * 3600000
        ),
      },
      {
        key: `sender-day:${actor}:${day}`,
        limit: 30,
        expiresAt: new Date(
          (day + 2) * 86400000
        ),
      },
      {
        key: `recipient-day:${email}:${day}`,
        limit: 3,
        expiresAt: new Date(
          (day + 2) * 86400000
        ),
      },
    ];

    const quotas = [];

    for (const window of windows) {
      const key = hash(window.key);

      if (!controls.has(key)) {
        const controlRef = getDatabase()
          .collection('email_invitation_limits')
          .doc(key);

        const snapshot = await tx.get(controlRef);

        controls.set(key, {
          ref: controlRef,

          count: Number(
            snapshot.data()?.count || 0
          ),

          changed: false,

          expiresAt: window.expiresAt,
        });
      }

      quotas.push({
        control: controls.get(key)!,
        limit: window.limit,
      });
    }

    if (
      quotas.some(
        quota => quota.control.count >= quota.limit
      )
    ) {
      suppressed.push({
        event,
        reason: 'Invitation rate limit reached',
      });

      continue;
    }

    for (const { control } of quotas) {
      control.count++;
      control.changed = true;
    }

    ready.push(event);
  }

  return {
    events: ready,

    write: () => {
      for (const control of controls.values()) {
        if (control.changed) {
          tx.set(control.ref, {
            count: control.count,
            expiresAt: control.expiresAt,
          });
        }
      }

      writeEmailOutbox(tx, ready);

      for (const { event, reason } of suppressed) {
        const id = emailDeliveryId(event);

        tx.create(
          getDatabase()
            .collection(
              COLLECTIONS.emailDeliveries ||
              'email_deliveries'
            )
            .doc(id),
          {
            ...event,
            id,
            status: 'suppressed',
            retryCount: 0,
            errorSummary: reason,
            createdAt: now,
            updatedAt: now,
          }
        );
      }
    },
  };
}