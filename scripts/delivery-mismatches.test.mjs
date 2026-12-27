import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getDeliveryMismatch } from '../app/lib/delivery-mismatches.mjs';

describe('getDeliveryMismatch', () => {
    it('detects a quantity edit for a subscribed product', () => {
        assert.deepEqual(getDeliveryMismatch({
            productIsSubscribed: true,
            subscribedQuantity: 2,
            currentQuantity: 3,
        }), {
            isMismatch: true,
            productMismatch: false,
            quantityMismatch: true,
        });
    });

    it('detects an added product even when its quantity matches another subscription', () => {
        assert.deepEqual(getDeliveryMismatch({
            productIsSubscribed: false,
            subscribedQuantity: null,
            currentQuantity: 2,
        }), {
            isMismatch: true,
            productMismatch: true,
            quantityMismatch: false,
        });
    });

    it('ignores subscribed rows whose quantity matches', () => {
        assert.deepEqual(getDeliveryMismatch({
            productIsSubscribed: true,
            subscribedQuantity: '2.5',
            currentQuantity: 2.5,
        }), {
            isMismatch: false,
            productMismatch: false,
            quantityMismatch: false,
        });
    });
});
