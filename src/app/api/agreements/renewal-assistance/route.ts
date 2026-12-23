import { nativeGroup2 } from '@/lib/server/native-group2';
import { OPTIONS as corsOptions, handle, unsupported } from '@/lib/server/http';
import { requestAgreementRenewalAssistance } from '@/lib/server/services/agreement-assistance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = nativeGroup2(corsOptions);
export const POST = nativeGroup2(handle(requestAgreementRenewalAssistance, 'Could not send assistance request', true));
export const GET = nativeGroup2(unsupported);
export const PUT = nativeGroup2(unsupported);
export const PATCH = nativeGroup2(unsupported);
export const DELETE = nativeGroup2(unsupported);
export const HEAD = nativeGroup2(unsupported);
