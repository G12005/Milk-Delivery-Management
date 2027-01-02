import { getDatabases, DATABASE_ID, COLLECTIONS, Query, ID } from '@/lib/appwrite';
import { NextResponse } from 'next/server';
import { authorizeRole } from '@/lib/auth-session';
import { isInternalInvoice } from '@/app/lib/bill-records.mjs';

export async function GET(request) {
    const { response } = await authorizeRole('admin');
    if (response) return response;
    try {
        const { searchParams } = new URL(request.url);
        const customerId = searchParams.get('customer_id');
        const billId = searchParams.get('bill_id');
        const requestedPage = Number(searchParams.get('page') || '1');
        const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
        const limit = 100;
        const db = getDatabases();

        const queries = [
            Query.orderDesc('$createdAt'),
            Query.limit(limit),
            Query.offset((page - 1) * limit)
        ];
        if (customerId) queries.push(Query.equal('customer_id', customerId));
        if (billId) queries.push(Query.equal('bill_id', billId));

        const paymentsRes = await db.listDocuments(DATABASE_ID, COLLECTIONS.PAYMENTS, queries);
        const lookups = await Promise.allSettled([
            db.listDocuments(DATABASE_ID, COLLECTIONS.CUSTOMERS, [Query.limit(500)]),
            db.listDocuments(DATABASE_ID, COLLECTIONS.BANK_ACCOUNTS, [Query.limit(100)]),
            db.listDocuments(DATABASE_ID, COLLECTIONS.BILLS, [Query.limit(500)])
        ]);

        const getLookupDocuments = (result, name) => {
            if (result.status === 'fulfilled') return result.value.documents;
            console.warn(`Optional ${name} lookup unavailable for payment display:`, result.reason);
            return [];
        };
        const [customers, bankAccounts, bills] = [
            getLookupDocuments(lookups[0], 'customers'),
            getLookupDocuments(lookups[1], 'bank accounts'),
            getLookupDocuments(lookups[2], 'bills')
        ];

        const customerMap = {};
        customers.forEach(c => customerMap[c.$id] = c.name);

        const bankMap = {};
        bankAccounts.forEach(ba => bankMap[ba.$id] = ba.bank_name);

        const billMap = {};
        bills
            .filter(isInternalInvoice)
            .forEach(b => billMap[b.$id] = b);

        const payments = paymentsRes.documents.map(py => {
            const bill = billMap[py.bill_id] || {};
            return {
                id: py.$id,
                ...py,
                customer_name: customerMap[py.customer_id] || '',
                bank_name: bankMap[py.bank_account_id] || '',
                period_start: bill.period_start || '',
                period_end: bill.period_end || ''
            };
        });

        return NextResponse.json({
            payments,
            total: paymentsRes.total,
            page,
            limit
        });
    } catch (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}

export async function POST(request) {
    const { response } = await authorizeRole('admin');
    if (response) return response;
    try {
        const { bill_id, customer_id, amount, mode, bank_account_id, payment_date, notes } = await request.json();
        const db = getDatabases();

        if (bill_id) {
            const bill = await db.getDocument(DATABASE_ID, COLLECTIONS.BILLS, bill_id);
            if (!isInternalInvoice(bill)) {
                return NextResponse.json({ error: 'Selected bill is not an internal invoice' }, { status: 400 });
            }
        }

        const paymentDoc = await db.createDocument(
            DATABASE_ID,
            COLLECTIONS.PAYMENTS,
            ID.unique(),
            {
                bill_id: bill_id || null,
                customer_id,
                amount: parseFloat(amount),
                mode: mode || 'cash',
                bank_account_id: bank_account_id || null,
                payment_date: payment_date || new Date().toISOString().split('T')[0],
                notes: notes || ''
            }
        );

        // Update bill status if associated with a bill (replacing PostgreSQL trigger)
        if (bill_id) {
            const allBillPayments = await db.listDocuments(DATABASE_ID, COLLECTIONS.PAYMENTS, [
                Query.equal('bill_id', bill_id),
                Query.limit(500)
            ]);

            const totalPaid = allBillPayments.documents.reduce((sum, p) => sum + parseFloat(p.amount), 0);
            const bill = await db.getDocument(DATABASE_ID, COLLECTIONS.BILLS, bill_id);

            let status = 'pending';
            if (totalPaid >= parseFloat(bill.total_amount)) {
                status = 'paid';
            } else if (totalPaid > 0) {
                status = 'partial';
            }

            await db.updateDocument(DATABASE_ID, COLLECTIONS.BILLS, bill_id, {
                paid_amount: totalPaid,
                status
            });
        }

        return NextResponse.json({ id: paymentDoc.$id, ...paymentDoc }, { status: 201 });
    } catch (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
