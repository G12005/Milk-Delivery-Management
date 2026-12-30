export const BILL_GENERATOR_CHANNEL = 'bill-generator';
export const BILL_GENERATOR_VERSION = 1;

export function getBillInitPayloadError(payload) {
    if (!payload || typeof payload !== 'object'
        || typeof payload.customerName !== 'string'
        || payload.customerName.trim().length === 0
        || payload.customerName.length > 200) {
        return 'Customer name must contain 1–200 characters';
    }

    if (typeof payload.period !== 'string'
        || payload.period.trim().length === 0
        || payload.period.length > 100) {
        return 'Billing period must contain 1–100 characters';
    }

    if (!Array.isArray(payload.products) || payload.products.length < 1 || payload.products.length > 100) {
        return 'Bill must contain between 1 and 100 products';
    }

    for (const product of payload.products) {
        if (!product || typeof product.productName !== 'string'
            || product.productName.trim().length === 0 || product.productName.length > 200) {
            return 'Each product name must contain 1–200 characters';
        }
        if (typeof product.quantity !== 'number' || !Number.isFinite(product.quantity)
            || product.quantity <= 0) {
            return 'Each product quantity must be a positive number';
        }
        if (typeof product.rate !== 'number' || !Number.isFinite(product.rate) || product.rate < 0) {
            return 'Each product rate must be a non-negative number';
        }
    }

    return null;
}

export function formatBillCustomerName(customerName, addHonorifics) {
    const name = customerName.trim();
    return addHonorifics ? `Shri ${name} Ji` : name;
}

export function aggregateDeliveryBillItems(deliveries) {
    const groups = new Map();

    for (const delivery of deliveries) {
        const quantity = Number.parseFloat(delivery.quantity);
        const rate = Number.parseFloat(delivery.rate);
        if (!delivery.product_id || !Number.isFinite(quantity) || !Number.isFinite(rate)) {
            throw new Error('Delivery contains an invalid product, quantity, or rate');
        }

        const key = `${delivery.product_id}\u0000${rate}`;
        const group = groups.get(key) || {
            product_id: delivery.product_id,
            rate,
            total_qty: 0,
            amount: 0,
        };
        group.total_qty += quantity;
        group.amount += quantity * rate;
        groups.set(key, group);
    }

    return [...groups.values()];
}

export function isTrustedBillGeneratorMessage(event, {
    popup,
    origin,
    requestId,
    type,
}) {
    const message = event?.data;
    if (event?.origin !== origin || event?.source !== popup
        || !message || typeof message !== 'object'
        || message.channel !== BILL_GENERATOR_CHANNEL
        || message.version !== BILL_GENERATOR_VERSION
        || message.type !== type) {
        return false;
    }

    if (type === 'READY') return message.requestId == null;
    return typeof requestId === 'string' && message.requestId === requestId;
}

export function getBillGeneratorLocation(value) {
    if (typeof value !== 'string' || value.trim() === '') return null;

    try {
        const url = new URL(value);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
        url.searchParams.set('integration', 'inventory');
        return { url: url.href, origin: url.origin };
    } catch {
        return null;
    }
}

export function isSafeBillUrl(value) {
    try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
    } catch {
        return false;
    }
}

export class BillGeneratorBridge {
    constructor({
        windowRef,
        popupUrl,
        payload,
        readyTimeoutMs = 30_000,
        resultTimeoutMs = 15 * 60_000,
        onState,
        onSaved,
        createRequestId = () => windowRef.crypto.randomUUID(),
    }) {
        this.windowRef = windowRef;
        this.popupUrl = popupUrl;
        this.payload = payload;
        this.readyTimeoutMs = readyTimeoutMs;
        this.resultTimeoutMs = resultTimeoutMs;
        this.onState = onState;
        this.onSaved = onSaved;
        this.createRequestId = createRequestId;
        this.popup = null;
        this.requestId = null;
        this.sent = false;
        this.finished = false;
        this.timeout = null;
        this.closeCheck = null;
        this.handleMessage = this.handleMessage.bind(this);
    }

    start() {
        const payloadError = getBillInitPayloadError(this.payload);
        if (payloadError) {
            this.onState('invalid_payload', { message: payloadError });
            return false;
        }

        const location = getBillGeneratorLocation(this.popupUrl);
        if (!location) {
            this.onState('configuration_error');
            return false;
        }

        this.origin = location.origin;
        this.windowRef.addEventListener('message', this.handleMessage);
        try {
            this.popup = this.windowRef.open(
                location.url,
                '_blank',
                'popup,width=1100,height=800',
            );
        } catch {
            this.finish();
            this.onState('popup_failed');
            return false;
        }

        if (!this.popup) {
            this.finish();
            this.onState('popup_blocked');
            return false;
        }

        this.startWatchers(this.readyTimeoutMs);
        this.onState('waiting_for_ready');
        return true;
    }

    startWatchers(timeoutMs) {
        this.clearWatchers();
        this.timeout = setTimeout(() => this.fail('timeout'), timeoutMs);
        this.closeCheck = setInterval(() => {
            if (this.popup?.closed) this.fail('closed');
        }, 500);
    }

    clearWatchers() {
        if (this.timeout) clearTimeout(this.timeout);
        if (this.closeCheck) clearInterval(this.closeCheck);
        this.timeout = null;
        this.closeCheck = null;
    }

    handleMessage(event) {
        if (this.finished) return;

        if (isTrustedBillGeneratorMessage(event, {
            popup: this.popup,
            origin: this.origin,
            requestId: this.requestId,
            type: 'READY',
        }) && !this.sent) {
            try {
                this.requestId = this.createRequestId();
            } catch {
                this.fail('request_id_failed');
                return;
            }
            if (typeof this.requestId !== 'string' || !this.requestId.trim()
                || this.requestId.length > 128) {
                this.fail('request_id_failed');
                return;
            }
            this.sent = true;
            try {
                this.popup.postMessage({
                    channel: BILL_GENERATOR_CHANNEL,
                    version: BILL_GENERATOR_VERSION,
                    type: 'BILL_INIT',
                    requestId: this.requestId,
                    payload: this.payload,
                }, this.origin);
            } catch {
                this.fail('send_failed');
                return;
            }
            this.startWatchers(this.resultTimeoutMs);
            this.onState('waiting_for_result');
            return;
        }

        if (isTrustedBillGeneratorMessage(event, {
            popup: this.popup,
            origin: this.origin,
            requestId: this.requestId,
            type: 'BILL_SAVED',
        })) {
            const payload = event.data.payload;
            if (!payload || typeof payload.billId !== 'string' || !payload.billId.trim()
                || typeof payload.billUrl !== 'string' || !isSafeBillUrl(payload.billUrl)) {
                this.fail('invalid_saved_response');
                return;
            }

            this.finished = true;
            this.clearWatchers();
            this.windowRef.removeEventListener('message', this.handleMessage);
            const savedBill = {
                requestId: this.requestId,
                billId: payload.billId,
                billUrl: payload.billUrl,
            };
            Promise.resolve().then(() => this.onSaved(savedBill)).then(() => {
                this.onState('saved', savedBill);
            }).catch(() => {
                this.onState('reference_save_failed', {
                    ...savedBill,
                });
            });
            return;
        }

        if (isTrustedBillGeneratorMessage(event, {
            popup: this.popup,
            origin: this.origin,
            requestId: this.requestId,
            type: 'ERROR',
        })) {
            const message = typeof event.data.payload?.message === 'string'
                ? event.data.payload.message.slice(0, 300)
                : 'Bill Generator reported an error';
            this.fail('remote_error', { message });
        }
    }

    fail(reason, details = {}) {
        if (this.finished) return;
        const uncertain = this.sent;
        this.finish();
        this.onState(reason, { ...details, uncertain });
    }

    finish() {
        this.finished = true;
        this.clearWatchers();
        this.windowRef.removeEventListener('message', this.handleMessage);
    }
}
