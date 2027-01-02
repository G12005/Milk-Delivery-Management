import { getDatabases, DATABASE_ID, COLLECTIONS, Query } from '@/lib/appwrite';
import { authorizeRole } from '@/lib/auth-session';
import { isSafeBillUrl } from '@/app/lib/bill-generator.mjs';
import { isInternalInvoice } from '@/app/lib/bill-records.mjs';
import { NextResponse } from 'next/server';

const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(value) {
    if (!DATE_PATTERN.test(value || '')) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function matchesRecord(record, input) {
    return !isInternalInvoice(record)
        && record.request_id === input.requestId
        && record.customer_id === input.customerId
        && record.customer_name === input.customerName
        && record.period_start === input.periodStart
        && record.period_end === input.periodEnd
        && record.bill_id === input.billId
        && record.bill_url === input.billUrl;
}

export async function GET() {
    const { response } = await authorizeRole('admin');
    if (response) return response;

    try {
        const result = await getDatabases().listDocuments(
            DATABASE_ID,
            COLLECTIONS.EXTERNAL_BILLS,
            [Query.orderDesc('$createdAt'), Query.limit(500)],
        );
        return NextResponse.json(result.documents
            .filter(document => !isInternalInvoice(document))
            .map(document => ({
            id: document.$id,
            ...document,
        })));
    } catch (error) {
        console.error('External bill list failed:', error);
        return NextResponse.json({ error: 'Unable to load saved bill links' }, { status: 500 });
    }
}

export async function POST(request) {
    const { response } = await authorizeRole('admin');
    if (response) return response;

    let input;
    try {
        input = await request.json();
    } catch {
        return NextResponse.json({ error: 'Invalid bill reference' }, { status: 400 });
    }

    const {
        requestId,
        customerId,
        customerName,
        periodStart,
        periodEnd,
        billId,
        billUrl,
    } = input || {};
    if (!REQUEST_ID_PATTERN.test(requestId || '')
        || typeof customerId !== 'string' || !customerId || customerId.length > 24
        || typeof customerName !== 'string' || !customerName || customerName.length > 255
        || !isValidDate(periodStart) || !isValidDate(periodEnd) || periodStart > periodEnd
        || typeof billId !== 'string' || !billId.trim() || billId.length > 255
        || typeof billUrl !== 'string' || billUrl.length > 2048 || !isSafeBillUrl(billUrl)) {
        return NextResponse.json({ error: 'Bill reference data is incomplete or invalid' }, { status: 400 });
    }

    const db = getDatabases();
    const document = {
        record_type: 'external',
        request_id: requestId,
        customer_id: customerId,
        customer_name: customerName,
        period_start: periodStart,
        period_end: periodEnd,
        bill_id: billId,
        bill_url: billUrl,
    };

    try {
        try {
            const existing = await db.getDocument(DATABASE_ID, COLLECTIONS.EXTERNAL_BILLS, requestId);
            if (matchesRecord(existing, input)) {
                return NextResponse.json({ id: existing.$id, ...existing });
            }
            return NextResponse.json({ error: 'Request ID already belongs to another bill' }, { status: 409 });
        } catch (error) {
            if (error?.code !== 404) throw error;
        }

        const saved = await db.createDocument(
            DATABASE_ID,
            COLLECTIONS.EXTERNAL_BILLS,
            requestId,
            document,
        );
        return NextResponse.json({ id: saved.$id, ...saved }, { status: 201 });
    } catch (error) {
        if (error?.code === 409) {
            try {
                const existing = await db.getDocument(DATABASE_ID, COLLECTIONS.EXTERNAL_BILLS, requestId);
                if (matchesRecord(existing, input)) {
                    return NextResponse.json({ id: existing.$id, ...existing });
                }
                return NextResponse.json({ error: 'Request ID already belongs to another bill' }, { status: 409 });
            } catch (lookupError) {
                if (lookupError?.code !== 404) {
                    console.error('External bill duplicate lookup failed:', lookupError);
                    return NextResponse.json({ error: 'Unable to verify saved bill reference' }, { status: 500 });
                }
            }
        }
        console.error('External bill save failed:', error);
        return NextResponse.json({ error: 'Unable to save bill reference' }, { status: 500 });
    }
}
