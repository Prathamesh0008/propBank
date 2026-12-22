import 'server-only';
import {requireUser} from '../auth';
import {ApiError} from '../http';
/** Historical claims remain readable; obsolete writes can never credit a ledger. */
export async function decideRentPayment(request:Request):Promise<Response>{await requireUser(request);throw new ApiError(410,'Payment approval and advance claims have been retired. Use the monthly Mark as Paid action.','PAYMENT_WORKFLOW_RETIRED');}
