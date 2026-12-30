import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    aggregateDeliveryBillItems,
    BillGeneratorBridge,
    formatBillCustomerName,
    getBillInitPayloadError,
    getBillGeneratorLocation,
    isTrustedBillGeneratorMessage,
    isSafeBillUrl,
} from '../app/lib/bill-generator.mjs';

const origin = 'https://bill-generator.example';
const validPayload = {
    customerName: 'Customer',
    period: '2026-01-01 to 2026-01-31',
    products: [{ productName: 'Milk', quantity: 2, rate: 10 }],
};

function message(type, requestId, payload = {}) {
    return {
        channel: 'bill-generator',
        version: 1,
        type,
        ...(requestId === undefined ? {} : { requestId }),
        payload,
    };
}

function createWindowRef(popup) {
    const listeners = new Set();
    return {
        listeners,
        addEventListener(type, listener) {
            if (type === 'message') listeners.add(listener);
        },
        removeEventListener(type, listener) {
            if (type === 'message') listeners.delete(listener);
        },
        open(url, target, features) {
            this.opened = { url, target, features };
            return popup;
        },
        dispatch(event) {
            for (const listener of listeners) listener(event);
        },
        crypto: { randomUUID: () => '8ad0eab3-354f-49fd-a9b9-7dbb2a1fe424' },
    };
}

describe('bill generator message validation', () => {
    it('adds Shri and Ji only when requested', () => {
        assert.equal(formatBillCustomerName(' Goutam ', true), 'Shri Goutam Ji');
        assert.equal(formatBillCustomerName(' Goutam ', false), 'Goutam');
    });

    it('accepts the Bill Generator payload contract and rejects object periods or numeric strings', () => {
        assert.equal(getBillInitPayloadError(validPayload), null);
        assert.match(getBillInitPayloadError({ ...validPayload, period: { startDate: '2026-01-01' } }), /Billing period/);
        assert.match(getBillInitPayloadError({
            ...validPayload,
            products: [{ productName: 'Milk', quantity: '2', rate: 10 }],
        }), /quantity/);
        assert.match(getBillInitPayloadError({ ...validPayload, products: [] }), /between 1 and 100/);
        assert.match(getBillInitPayloadError({
            ...validPayload,
            products: Array(101).fill(validPayload.products[0]),
        }), /between 1 and 100/);
    });

    it('adds inventory integration flag without changing target origin', () => {
        assert.deepEqual(getBillGeneratorLocation(`${origin}/AddRecord`), {
            url: `${origin}/AddRecord?integration=inventory`,
            origin,
        });
        assert.deepEqual(getBillGeneratorLocation(`${origin}/AddRecord?theme=light&integration=other`), {
            url: `${origin}/AddRecord?theme=light&integration=inventory`,
            origin,
        });
    });

    it('requires exact origin, popup source, contract version, channel, type, and response request ID', () => {
        const popup = {};
        const data = message('BILL_SAVED', 'request-1', { billId: 'bill-1', billUrl: 'https://example/bill' });
        const valid = { origin, source: popup, data };
        const expected = { popup, origin, requestId: 'request-1', type: 'BILL_SAVED' };

        assert.equal(isTrustedBillGeneratorMessage(valid, expected), true);
        assert.equal(isTrustedBillGeneratorMessage({ ...valid, origin: 'https://attacker.example' }, expected), false);
        assert.equal(isTrustedBillGeneratorMessage({ ...valid, source: {} }, expected), false);
        assert.equal(isTrustedBillGeneratorMessage({ ...valid, data: { ...data, channel: 'other' } }, expected), false);
        assert.equal(isTrustedBillGeneratorMessage({ ...valid, data: { ...data, version: 2 } }, expected), false);
        assert.equal(isTrustedBillGeneratorMessage({ ...valid, data: { ...data, requestId: 'request-2' } }, expected), false);
    });

    it('combines delivery quantity only when product and recorded rate match', () => {
        assert.deepEqual(aggregateDeliveryBillItems([
            { product_id: 'milk', quantity: '2', rate: '3.5' },
            { product_id: 'milk', quantity: 1, rate: 3.5 },
            { product_id: 'milk', quantity: 1, rate: 4 },
        ]), [
            { product_id: 'milk', rate: 3.5, total_qty: 3, amount: 10.5 },
            { product_id: 'milk', rate: 4, total_qty: 1, amount: 4 },
        ]);
    });

    it('accepts only HTTP(S) bill URLs without embedded credentials', () => {
        assert.equal(isSafeBillUrl('https://bill-generator.example/bills/1'), true);
        assert.equal(isSafeBillUrl('javascript:alert(1)'), false);
        assert.equal(isSafeBillUrl('https://user:pass@bill-generator.example/bills/1'), false);
    });
});

describe('BillGeneratorBridge', () => {
    it('sends BILL_INIT to exact origin and accepts matching BILL_SAVED', async () => {
        const sent = [];
        const states = [];
        const popup = {
            closed: false,
            postMessage(data, targetOrigin) {
                sent.push({ data, targetOrigin });
            },
        };
        const windowRef = createWindowRef(popup);
        const saved = [];
        const bridge = new BillGeneratorBridge({
            windowRef,
            popupUrl: `${origin}/AddRecord`,
            payload: {
                customerName: 'Customer',
                period: '2026-01-01 to 2026-01-31',
                products: [{ productName: 'Milk', quantity: 2, rate: 10 }],
            },
            readyTimeoutMs: 1000,
            resultTimeoutMs: 1000,
            onState: state => states.push(state),
            onSaved: bill => saved.push(bill),
        });

        assert.equal(bridge.start(), true);
        assert.equal(windowRef.opened.url, `${origin}/AddRecord?integration=inventory`);
        windowRef.dispatch({ origin, source: popup, data: message('READY', null, {}) });
        assert.equal(sent.length, 1);
        assert.equal(sent[0].targetOrigin, origin);
        assert.equal(sent[0].data.type, 'BILL_INIT');
        assert.equal(sent[0].data.requestId, '8ad0eab3-354f-49fd-a9b9-7dbb2a1fe424');
        assert.deepEqual(sent[0].data.payload, {
            customerName: 'Customer',
            period: '2026-01-01 to 2026-01-31',
            products: [{ productName: 'Milk', quantity: 2, rate: 10 }],
        });
        windowRef.dispatch({
            origin,
            source: popup,
            data: message('BILL_SAVED', sent[0].data.requestId, {
                billId: 'bill-9',
                billUrl: `${origin}/bills/bill-9`,
            }),
        });
        await new Promise(resolve => setImmediate(resolve));

        assert.deepEqual(saved, [{
            requestId: sent[0].data.requestId,
            billId: 'bill-9',
            billUrl: `${origin}/bills/bill-9`,
        }]);
        assert.ok(states.includes('saved'));
        assert.equal(windowRef.listeners.size, 0);
    });

    it('reports timeout before initialization as safe to retry', async () => {
        const states = [];
        const popup = { closed: false, postMessage() {} };
        const windowRef = createWindowRef(popup);
        const bridge = new BillGeneratorBridge({
            windowRef,
            popupUrl: `${origin}/AddRecord`,
            payload: validPayload,
            readyTimeoutMs: 5,
            onState: (state, details) => states.push({ state, details }),
            onSaved() {},
        });

        bridge.start();
        await new Promise(resolve => setTimeout(resolve, 20));

        assert.ok(states.some(item => item.state === 'timeout' && item.details.uncertain === false));
        assert.equal(windowRef.listeners.size, 0);
    });

    it('reports popup blocking without leaving a message listener', () => {
        const states = [];
        const windowRef = createWindowRef(null);
        const bridge = new BillGeneratorBridge({
            windowRef,
            popupUrl: `${origin}/AddRecord`,
            payload: validPayload,
            onState: state => states.push(state),
            onSaved() {},
        });

        assert.equal(bridge.start(), false);
        assert.ok(states.includes('popup_blocked'));
        assert.equal(windowRef.listeners.size, 0);
    });
});
