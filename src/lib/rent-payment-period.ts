import {paymentRentPeriod, previousRentDay, rentContract, rentDate} from './rent-resolution';
import {rentBalance} from './reminder-policy';

type RecordData = Record<string, any>;
/** Bounded selection shared by the UI and transaction-time validation. */
export function advanceRentMonths(today:string):string[]{const [year,month]=today.slice(0,7).split('-').map(Number);if(!rentDate(today))return [];return Array.from({length:12},(_,i)=>new Date(Date.UTC(year,month+i,1)).toISOString().slice(0,7));}

/** Resolve a claim period without inventing commencement, rent or payments. */
export function rentPaymentPeriod(property: RecordData, tenancy: RecordData, month: string, today: string, activeTenancies: number) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !rentDate(today)) return {state:'review' as const, reason:'INVALID_PERIOD' as const};
  const contract = rentContract(property, tenancy);
  const snapshots=Array.isArray(contract.rentAgreementSnapshots)?contract.rentAgreementSnapshots:[];
  const first=snapshots.length?[...snapshots].sort((a:RecordData,b:RecordData)=>String(a.rentEffectiveFrom||a.agreementStartDate||'').localeCompare(String(b.rentEffectiveFrom||b.agreementStartDate||'')))[0]:contract;
  const commencement = rentDate(first.rentEffectiveFrom || first.agreementStartDate);
  const rawPossession = tenancy.possessionDate ?? property.possessionDate;
  const possession = rawPossession ? rentDate(rawPossession) : '';
  if (!commencement || (rawPossession && !possession)) return {state:'review' as const, reason:'COMMENCEMENT_UNAVAILABLE' as const};
  // A distinct possession date does not identify which date the parties agreed starts rent.
  if (possession && possession !== commencement) return {state:'review' as const, reason:'COMMENCEMENT_CONFLICT' as const};
  const coverage = paymentRentPeriod(property, tenancy, month, today);
  if (coverage.state !== 'eligible') return {state:'review' as const, reason:'AGREEMENT_COVERAGE' as const};
  if (coverage.contractStart > today) {
    const history=[...(Array.isArray(contract.rentAgreementSnapshots)?contract.rentAgreementSnapshots:[]),contract].map((c:RecordData)=>({start:rentDate(c.rentEffectiveFrom||c.agreementStartDate),end:rentDate(c.effectiveUntil||c.agreementEndDate)})).sort((a,b)=>a.start.localeCompare(b.start));
    const start=history.findIndex(c=>c.start<=today&&today<=c.end),end=history.findIndex(c=>c.start===coverage.contractStart&&c.end===coverage.contractEnd);
    if(start<0||end<start||history.slice(start+1,end+1).some((c,i)=>previousRentDay(c.start)!==history[start+i].end))return {state:'review' as const,reason:'AGREEMENT_GAP' as const};
  }
  const balance = rentBalance(property, tenancy, month, activeTenancies);
  if (balance.outstanding === null || balance.amount === null || !balance.dueDate) return {state:'review' as const, reason:'BALANCE_UNAVAILABLE' as const};
  return {state:'eligible' as const, coverage, balance};
}
