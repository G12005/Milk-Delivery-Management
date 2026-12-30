import { getDatabases, DATABASE_ID, COLLECTIONS, Query } from '@/lib/appwrite';
import { authorizeRole } from '@/lib/auth-session';
import { aggregateDeliveryBillItems } from '@/app/lib/bill-generator.mjs';
import { NextResponse } from 'next/server';

const PAGE_SIZE = 100;

function isDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function GET(request) {
    const { response } = await authorizeRole('admin');
    if (response) return response;

    const { searchParams } = new URL(request.url);
    const customerId = searchParams.get('customer_id')?.trim();
    const periodStart = searchParams.get('period_start');
    const periodEnd = searchParams.get('period_end');
    if (!customerId || !isDate(periodStart) || !isDate(periodEnd) || periodStart > periodEnd) {
        return NextResponse.json({ error: 'Select a customer and valid billing period' }, { status: 400 });
    }

    const db = getDatabases();
    try {
        let customer;
        try {
            customer = await db.getDocument(DATABASE_ID, COLLECTIONS.CUSTOMERS, customerId);
        } catch (error) {
            if (error?.code === 404) {
                return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
            }
            throw error;
        }

        const deliveries = [];
        let offset = 0;
        while (true) {
            const result = await db.listDocuments(DATABASE_ID, COLLECTIONS.DAILY_DELIVERIES, [
                Query.equal('customer_id', customerId),
                Query.greaterThanEqual('delivery_date', periodStart),
                Query.lessThanEqual('delivery_date', periodEnd),
                Query.limit(PAGE_SIZE),
                Query.offset(offset),
            ]);
            deliveries.push(...result.documents);
            if (result.documents.length < PAGE_SIZE || deliveries.length >= result.total) break;
            offset += result.documents.length;
        }

        if (deliveries.length === 0) {
            return NextResponse.json({ error: 'No deliveries found for this period' }, { status: 400 });
        }

        const items = aggregateDeliveryBillItems(deliveries);
        const productsResult = await db.listDocuments(DATABASE_ID, COLLECTIONS.PRODUCTS, [Query.limit(500)]);
        const products = new Map(productsResult.documents.map(product => [product.$id, product.name || 'Product']));

        return NextResponse.json({
            customerName: customer.name || '',
            period: `${periodStart} to ${periodEnd}`,
            products: items.map(item => ({
                productName: products.get(item.product_id) || 'Product',
                quantity: item.total_qty,
                rate: item.rate,
            })),
        });
    } catch (error) {
        console.error('Bill Generator preview failed:', error);
        return NextResponse.json({ error: 'Unable to prepare bill details' }, { status: 500 });
    }
}
