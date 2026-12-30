import 'server-only';

import { AccessError, type AuthenticatedUser } from './auth';

export interface PropertyRelationships {
  ownerUID?: string;
  createdAs?: string;
  ownershipVerification?: string;
  connectedOwnerUID?: string;
  connectedOwnerAt?: unknown;
  submittedByUID?: string;
  relationshipHistory?: Array<{action?: string; actorUID?: string}>;
  tenants?: Array<{ userUID?: string; email?: string; phone?: string; isActive?: boolean; linkConfirmationRequired?: boolean }>;
}

/** A verified owner or a server-recorded, accepted private-management connection. */
export function authorizedOwnerUID(property: PropertyRelationships): string {
  if (property.createdAs !== 'tenant') return property.ownerUID || '';
  if (property.ownerUID) return property.ownershipVerification === 'verified' ? property.ownerUID : '';
  const uid=property.connectedOwnerUID;
  if (!uid || !property.connectedOwnerAt || uid===property.submittedByUID) return '';
  const history=property.relationshipHistory||[];
  const last=history.filter(entry=>['owner_connection_accepted','owner_connection_revoked'].includes(entry.action||'')).at(-1);
  return last?.action==='owner_connection_accepted'&&last.actorUID===uid ? uid : '';
}

export function requireAdmin(user: AuthenticatedUser) {
  if (user.role !== 'admin') throw new AccessError(403, 'Administrator access required');
}

export function requireSelfOrAdmin(user: AuthenticatedUser, uid: string) {
  if (user.uid !== uid && user.role !== 'admin') throw new AccessError(403, 'Access denied');
}

export function requireOwnerOrAdmin(user: AuthenticatedUser, property: PropertyRelationships) {
  if (user.uid !== authorizedOwnerUID(property) && user.role !== 'admin') {
    throw new AccessError(403, 'Property owner access required');
  }
}

export function isPropertyTenant(user: AuthenticatedUser, property: PropertyRelationships) {
  return (property.tenants || []).some(tenant => tenant.isActive === true && (
    tenant.userUID ? tenant.userUID === user.uid
      : tenant.linkConfirmationRequired !== true && user.token?.email_verified === true && !!user.token.email && tenant.email?.toLowerCase() === user.token.email.toLowerCase()
  ));
}

/** Editing a Tenant submission never establishes documentary ownership. */
export function isTenantSubmittedPropertyManager(user: AuthenticatedUser, property: PropertyRelationships) {
  return property.createdAs === 'tenant' && property.submittedByUID === user.uid && isPropertyTenant(user, property);
}

export function requirePropertyMember(user: AuthenticatedUser, property: PropertyRelationships) {
  if (user.role !== 'admin' && user.uid !== authorizedOwnerUID(property) && !isPropertyTenant(user, property)) {
    throw new AccessError(403, 'Property access required');
  }
}
