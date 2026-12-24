import 'server-only';

import { AccessError, type AuthenticatedUser } from './auth';

export interface PropertyRelationships {
  ownerUID?: string;
  createdAs?: string;
  ownershipVerification?: string;
  tenants?: Array<{ userUID?: string; email?: string; phone?: string; isActive?: boolean; linkConfirmationRequired?: boolean }>;
}

/** A tenant-reported owner is not an authorized owner until documentary review. */
export function authorizedOwnerUID(property: PropertyRelationships): string {
  return property.createdAs === 'tenant' && property.ownershipVerification !== 'verified' ? '' : property.ownerUID || '';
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

export function requirePropertyMember(user: AuthenticatedUser, property: PropertyRelationships) {
  if (user.role !== 'admin' && user.uid !== authorizedOwnerUID(property) && !isPropertyTenant(user, property)) {
    throw new AccessError(403, 'Property access required');
  }
}
