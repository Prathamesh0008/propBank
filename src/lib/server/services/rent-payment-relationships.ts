
import 'server-only';

type Data = Record<string, any>;

const idOk = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.trim().length > 0 &&
  v.length <= 1500 &&
  !v.includes('/');

export function ownerAccepted(p: Data) {
  const owner = p.ownerUID;

  if (!idOk(owner)) return false;

  const first = Array.isArray(p.moderationHistory)
    ? p.moderationHistory.find(
        (e: Data) => e.action === 'submitted'
      )
    : undefined;

  const created =
    first?.actorUID === owner &&
    !p.adminIntake &&
    p.createdAs !== 'tenant';

  const verified =
    p.ownershipVerification === 'verified' &&
    (
      p.ownershipVerificationAudit?.ownerUID === owner ||
      (
        Array.isArray(p.relationshipHistory) &&
        p.relationshipHistory.some(
          (e: Data) =>
            e.relationship === 'owner' &&
            e.action === 'invitation_accepted' &&
            e.actorUID === owner
        )
      )
    );

  return (
    !['pending', 'rejected', 'revoked'].includes(
      p.ownershipVerification
    ) &&
    (created || verified)
  );
}

export function accepted(
  p: Data,
  t: Data,
  links: Data[]
) {
  const embedded = Array.isArray(p.tenants)
    ? p.tenants.filter((e: Data) => e.id === t.id)
    : [];

  const matches = links.filter(
    l =>
      l.relationship === 'tenant' &&
      l.propertyId === p.id &&
      l.tenantId === t.id
  );

  return (
    t.propertyId === p.id &&
    t.ownerUID === p.ownerUID &&
    idOk(t.userUID) &&
    t.isActive === true &&
    ![
      'pending',
      'invited',
      'requested',
      'rejected',
      'unconfirmed',
      'terminated',
      'expired',
      'cancelled',
      'revoked'
    ].includes(t.status) &&
    ![
      'terminated',
      'expired',
      'cancelled',
      'revoked'
    ].includes(t.agreementStatus) &&
    t.linkConfirmationRequired === false &&
    embedded.length === 1 &&
    embedded[0].userUID === t.userUID &&
    embedded[0].isActive === true &&
    embedded[0].linkConfirmationRequired === false &&
    matches.length === 1 &&
    matches[0].status === 'linked' &&
    matches[0].confirmedByUID === t.userUID &&
    matches[0].ownerUID === p.ownerUID
  );
}

/**
 * Resolves an accepted Owner connection for rent reporting.
 * Does not grant verified property ownership permissions.
 */
export function rentConnectedOwner(
  p: Data,
  t: Data,
  links: Data[]
): string {
  const uid = p.connectedOwnerUID;

  if (
    p.createdAs !== 'tenant' ||
    p.ownerUID ||
    !idOk(uid) ||
    !idOk(t.userUID) ||
    uid === t.userUID ||
    t.propertyId !== p.id ||
    t.userUID !== p.submittedByUID ||
    t.connectedOwnerUID !== uid ||
    t.isActive !== true ||
    t.linkConfirmationRequired === true ||
    [
      'pending',
      'invited',
      'requested',
      'rejected',
      'unconfirmed',
      'terminated',
      'expired',
      'cancelled',
      'revoked'
    ].includes(t.status) ||
    [
      'terminated',
      'expired',
      'cancelled',
      'revoked'
    ].includes(t.agreementStatus)
  ) {
    return '';
  }

  const embedded = Array.isArray(p.tenants)
    ? p.tenants.filter(
        (row: Data) => row.id === t.id
      )
    : [];

  if (
    embedded.length !== 1 ||
    embedded[0].isActive !== true ||
    embedded[0].userUID !== t.userUID ||
    embedded[0].connectedOwnerUID !== uid ||
    embedded[0].linkConfirmationRequired === true
  ) {
    return '';
  }

  const claims = links.filter(
    l =>
      l.relationship === 'owner' &&
      l.propertyId === p.id &&
      l.status === 'linked'
  );

  if (claims.length !== 1) {
    return '';
  }

  const claim = claims[0];

  if (
    claim.createdByUID !== t.userUID ||
    claim.candidateUID !== uid ||
    claim.confirmedByUID !== uid ||
    claim.adminIntake === true ||
    (t.ownerUID && t.ownerUID !== uid) ||
    (embedded[0].ownerUID &&
      embedded[0].ownerUID !== uid)
  ) {
    return '';
  }

  return uid;
}
