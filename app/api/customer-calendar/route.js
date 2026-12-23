import { NextResponse } from 'next/server';
import { authorizeRoles } from '@/lib/auth-session';
import { COLLECTIONS, DATABASE_ID, getDatabases, Query } from '@/lib/appwrite';
import { getMonthDateRange } from '@/lib/customer-calendar.mjs';

const PAGE_SIZE = 100;

async function getMonthlyDeliveries(db, customerId, startDate, endDate) {
    const deliveries = [];
    let offset = 0;

    while (true) {
        const result = await db.listDocuments(DATABASE_ID, COLLECTIONS.DAILY_DELIVERIES, [
            Query.equal('customer_id', customerId),
            Query.greaterThanEqual('delivery_date', startDate),
            Query.lessThanEqual('delivery_date', endDate),
            Query.orderAsc('delivery_date'),
            Query.limit(PAGE_SIZE),
            Query.offset(offset),
        ]);

        deliveries.push(...result.documents);
        if (result.documents.length < PAGE_SIZE || deliveries.length >= result.total) break;
        offset += result.documents.length;
    }

    return deliveries;
}

export async function GET(request) {
    const { principal, response } = await authorizeRoles(['admin', 'agent']);
    if (response) return response;

    try {
        const { searchParams } = new URL(request.url);
        const customerId = searchParams.get('customer_id')?.trim();
        const month = searchParams.get('month') || '';
        const monthRange = getMonthDateRange(month);

        if (!customerId || !monthRange) {
            return NextResponse.json(
                { error: 'A valid customer_id and month (YYYY-MM) are required' },
                { status: 400 }
            );
        }

        const { startDate, endDate } = monthRange;
        const db = getDatabases();

        let customer;
        try {
            customer = await db.getDocument(DATABASE_ID, COLLECTIONS.CUSTOMERS, customerId);
        } catch (error) {
            if (error?.code === 404) {
                return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
            }
            throw error;
        }

        if (principal.role === 'agent'
            && (customer.agent_id !== principal.agentId || customer.is_active !== true)) {
            return NextResponse.json({ error: 'This customer is not assigned to you' }, { status: 403 });
        }

        const [deliveries, productsResult] = await Promise.all([
            getMonthlyDeliveries(db, customerId, startDate, endDate),
            db.listDocuments(DATABASE_ID, COLLECTIONS.PRODUCTS, [Query.limit(500)]),
        ]);
        const products = new Map(
            productsResult.documents.map(product => [product.$id, product])
        );

        const calendarDeliveries = deliveries
            .map(delivery => {
                const product = products.get(delivery.product_id);
                return {
                    id: delivery.$id,
                    delivery_date: delivery.delivery_date,
                    product_id: delivery.product_id,
                    product_name: product?.name || 'Product',
                    quantity: delivery.quantity,
                    unit: product?.unit || 'packet',
                };
            })
            .sort((left, right) => (
                left.delivery_date.localeCompare(right.delivery_date)
                || left.product_name.localeCompare(right.product_name)
            ));

        return NextResponse.json({
            customer: { id: customer.$id, name: customer.name || '' },
            deliveries: calendarDeliveries,
        });
    } catch (error) {
        console.error('Customer calendar load failed:', error);
        return NextResponse.json({ error: 'Unable to load customer delivery history' }, { status: 500 });
    }
}
