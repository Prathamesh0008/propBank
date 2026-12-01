import {propertyHasActiveTenancy} from './property-tenancy-edit';
import {currentConnectionState} from './relationship-link-state';
/** Display-safe status only; invitations and tenant identities stay server-side. */
export function tenantIntakeBlocked(property:Record<string,any>,canonical:Record<string,any>[],invitations:Record<string,any>[]):boolean {
  return canonical.length>50||invitations.length>100||propertyHasActiveTenancy(property,canonical)||invitations.some(claim=>(claim.kind==='tenant'||claim.relationship==='tenant')&&!['linked','rejected','expired'].includes(currentConnectionState(claim)));
}
