import test from 'node:test';
import assert from 'node:assert/strict';
import { isInternalInvoice } from '../app/lib/bill-records.mjs';

test('classifies typed invoices and external bill links separately', () => {
    assert.equal(isInternalInvoice({ record_type: 'invoice' }), true);
    assert.equal(isInternalInvoice({ record_type: 'external', total_amount: 400 }), false);
});

test('recognizes legacy invoices and external links without record_type', () => {
    assert.equal(isInternalInvoice({ total_amount: 400, bill_url: '' }), true);
    assert.equal(isInternalInvoice({ bill_url: 'https://example.com/bill' }), false);
    assert.equal(isInternalInvoice({ request_id: 'legacy-request' }), false);
});
