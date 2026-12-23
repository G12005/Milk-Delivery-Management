import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getMonthDateRange } from '../lib/customer-calendar.mjs';

describe('getMonthDateRange', () => {
    it('returns correct range for leap-year February', () => {
        assert.deepEqual(getMonthDateRange('2024-02'), {
            startDate: '2024-02-01',
            endDate: '2024-02-29',
        });
    });

    it('returns correct range for a 30-day month', () => {
        assert.deepEqual(getMonthDateRange('2026-11'), {
            startDate: '2026-11-01',
            endDate: '2026-11-30',
        });
    });

    it('rejects invalid months and unsupported years', () => {
        assert.equal(getMonthDateRange('2026-13'), null);
        assert.equal(getMonthDateRange('0999-12'), null);
        assert.equal(getMonthDateRange('June 2026'), null);
    });
});
