'use client';
import { useEffect, useRef, useState } from 'react';
import Modal from '../components/Modal';
import { showToast } from '../components/Toast';
import { IconReceipt, IconTrash, IconZap } from '../components/Icons';
import { BillGeneratorBridge, formatBillCustomerName } from '../lib/bill-generator.mjs';

const EMPTY_FORM = { customer_id: '', period_start: '', period_end: '' };

function getDefaultPeriod(customer) {
    const now = new Date();
    let start;
    let end;
    if (customer.billing_cycle === '1-to-last') {
        start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        end = new Date(now.getFullYear(), now.getMonth(), 0);
    } else if (customer.billing_cycle === '11-to-10') {
        if (now.getDate() > 10) {
            start = new Date(now.getFullYear(), now.getMonth() - 1, 11);
            end = new Date(now.getFullYear(), now.getMonth(), 10);
        } else {
            start = new Date(now.getFullYear(), now.getMonth() - 2, 11);
            end = new Date(now.getFullYear(), now.getMonth() - 1, 10);
        }
    } else {
        start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    }

    return {
        period_start: start.toISOString().slice(0, 10),
        period_end: end.toISOString().slice(0, 10),
    };
}

export default function BillsPage() {
    const [bills, setBills] = useState([]);
    const [customers, setCustomers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showGenerate, setShowGenerate] = useState(false);
    const [genForm, setGenForm] = useState(EMPTY_FORM);
    const [customerSearch, setCustomerSearch] = useState('');
    const [addHonorifics, setAddHonorifics] = useState(true);
    const [previewResult, setPreviewResult] = useState(null);
    const [statusMessage, setStatusMessage] = useState('');
    const [retryData, setRetryData] = useState(null);
    const [referenceRetry, setReferenceRetry] = useState(null);
    const [lastBill, setLastBill] = useState(null);
    const [bridgeActive, setBridgeActive] = useState(false);
    const bridgeRef = useRef(null);
    const previewKey = showGenerate && genForm.customer_id && genForm.period_start && genForm.period_end
        ? `${genForm.customer_id}|${genForm.period_start}|${genForm.period_end}`
        : null;
    const preview = previewResult?.key === previewKey ? previewResult.data : null;
    const previewError = previewResult?.key === previewKey ? previewResult.error : '';
    const previewLoading = Boolean(previewKey) && previewResult?.key !== previewKey;

    const fetchBills = async () => {
        const response = await fetch('/api/external-bills');
        if (!response.ok) throw new Error('Unable to load saved bill links');
        const data = await response.json();
        setBills(Array.isArray(data) ? data : []);
    };

    useEffect(() => {
        let mounted = true;
        Promise.all([
            fetch('/api/customers?limit=500'),
            fetch('/api/external-bills'),
        ]).then(async ([customersResponse, billsResponse]) => {
            if (!customersResponse.ok || !billsResponse.ok) {
                throw new Error('Unable to load customers or saved bill links');
            }
            const [customerData, billData] = await Promise.all([
                customersResponse.json(),
                billsResponse.json(),
            ]);
            if (!mounted) return;
            setCustomers(Array.isArray(customerData) ? customerData : (customerData?.customers || []));
            setBills(Array.isArray(billData) ? billData : []);
        }).catch(error => {
            console.error('Bills page load failed:', error);
            if (mounted) showToast(error.message, 'error');
        }).finally(() => {
            if (mounted) setLoading(false);
        });

        return () => { mounted = false; };
    }, []);

    useEffect(() => {
        if (!previewKey) return undefined;

        const controller = new AbortController();
        const query = new URLSearchParams({
            customer_id: genForm.customer_id,
            period_start: genForm.period_start,
            period_end: genForm.period_end,
        });

        fetch(`/api/bill-generator/preview?${query}`, { signal: controller.signal })
            .then(async response => {
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Unable to prepare bill details');
                return data;
            })
            .then(data => setPreviewResult({ key: previewKey, data, error: '' }))
            .catch(error => {
                if (error.name !== 'AbortError') {
                    setPreviewResult({ key: previewKey, data: null, error: error.message });
                }
            });

        return () => controller.abort();
    }, [previewKey, genForm.customer_id, genForm.period_start, genForm.period_end]);

    useEffect(() => () => {
        bridgeRef.current?.finish();
        bridgeRef.current = null;
    }, []);

    const persistBillReference = async (bill, reference) => {
        const response = await fetch('/api/external-bills', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                requestId: bill.requestId,
                customerId: reference.customerId,
                customerName: reference.customerName,
                periodStart: reference.periodStart,
                periodEnd: reference.periodEnd,
                billId: bill.billId,
                billUrl: bill.billUrl,
            }),
        });
        if (!response.ok) {
            const result = await response.json().catch(() => ({}));
            throw new Error(result.error || 'Unable to save bill reference');
        }
        setLastBill({ billId: bill.billId, billUrl: bill.billUrl });
        setRetryData(null);
        setReferenceRetry(null);
        try {
            await fetchBills();
        } catch (error) {
            console.error('Bill link saved, but list refresh failed:', error);
            showToast('Bill link saved, but saved bill list could not refresh', 'error');
        }
    };

    const launchBillGenerator = (payload, reference) => {
        setStatusMessage('');
        const bridge = new BillGeneratorBridge({
            windowRef: window,
            popupUrl: process.env.NEXT_PUBLIC_BILL_GENERATOR_URL,
            payload,
            onState: (state, details = {}) => {
                if (['saved', 'reference_save_failed', 'timeout', 'closed', 'remote_error',
                    'send_failed', 'invalid_saved_response', 'popup_blocked', 'popup_failed',
                    'request_id_failed', 'invalid_payload', 'configuration_error'].includes(state)) {
                    bridgeRef.current = null;
                    setBridgeActive(false);
                }

                if (state === 'waiting_for_ready') setStatusMessage('Waiting for Bill Generator…');
                if (state === 'waiting_for_result') setStatusMessage('Bill Generator open. Review and save bill there.');
                if (state === 'saved') {
                    setStatusMessage('Bill saved and link stored.');
                    showToast(`Bill #${details.billId} saved`);
                }
                if (state === 'reference_save_failed') {
                    setStatusMessage('Bill Generator saved bill, but inventory could not save its reference.');
                    setLastBill({ billId: details.billId, billUrl: details.billUrl });
                    setReferenceRetry({ bill: details, reference });
                }
                if (state === 'timeout' || state === 'closed' || state === 'remote_error'
                    || state === 'send_failed' || state === 'invalid_saved_response') {
                    const uncertain = Boolean(details.uncertain);
                    setStatusMessage(state === 'timeout'
                        ? (uncertain
                            ? 'No response received. Bill may already be saved; verify before retrying.'
                            : 'Bill Generator did not become ready. Retry is safe.')
                        : state === 'closed'
                            ? (uncertain
                                ? 'Popup closed before result arrived. Bill may already be saved; verify before retrying.'
                                : 'Popup closed before bill was sent.')
                            : state === 'remote_error'
                                ? (uncertain
                                    ? `${details.message}. Bill may already be saved; verify before retrying.`
                                    : details.message)
                                : 'Bill result could not be confirmed. Verify Bill Generator before retrying.');
                    setRetryData({ payload, reference, uncertain });
                }
                if (state === 'popup_blocked') {
                    setStatusMessage('Popup blocked. Allow popups for this inventory site, then retry.');
                    showToast('Bill Generator popup was blocked', 'error');
                }
                if (state === 'popup_failed') setStatusMessage('Could not open Bill Generator popup.');
                if (state === 'request_id_failed') setStatusMessage('Could not create secure request ID. Try again.');
                if (state === 'invalid_payload') setStatusMessage(details.message);
                if (state === 'configuration_error') {
                    setStatusMessage('Set a valid NEXT_PUBLIC_BILL_GENERATOR_URL before generating bills.');
                }
            },
            onSaved: bill => persistBillReference(bill, reference),
        });
        bridgeRef.current = bridge;
        setBridgeActive(true);
        const opened = bridge.start();
        if (opened) {
            setRetryData(null);
            setShowGenerate(false);
        } else {
            bridgeRef.current = null;
            setBridgeActive(false);
        }
    };

    const handleGenerate = event => {
        event.preventDefault();
        if (!preview || previewLoading || bridgeActive) return;

        const reference = {
            customerId: genForm.customer_id,
            customerName: preview.customerName,
            periodStart: genForm.period_start,
            periodEnd: genForm.period_end,
        };
        launchBillGenerator({
            ...preview,
            customerName: formatBillCustomerName(preview.customerName, addHonorifics),
        }, reference);
    };

    const retryGeneration = () => {
        if (!retryData || bridgeActive) return;
        if (retryData.uncertain && !window.confirm(
            'Previous request may already have created a bill. Check Bill Generator first. Retry anyway? This could create a duplicate.',
        )) return;
        launchBillGenerator(retryData.payload, retryData.reference);
    };

    const retryReferenceSave = async () => {
        if (!referenceRetry) return;
        try {
            await persistBillReference(referenceRetry.bill, referenceRetry.reference);
            setStatusMessage('Bill saved and link stored.');
            showToast(`Bill #${referenceRetry.bill.billId} saved`);
        } catch (error) {
            console.error('Bill reference retry failed:', error);
            showToast(error.message, 'error');
        }
    };

    const deleteBillReference = async bill => {
        if (!window.confirm(
            `Remove bill #${bill.bill_id} from Inventory? The bill itself will remain in Bill Generator.`,
        )) return;

        try {
            const response = await fetch(`/api/external-bills/${encodeURIComponent(bill.id)}`, {
                method: 'DELETE',
            });
            if (!response.ok) {
                const result = await response.json().catch(() => ({}));
                throw new Error(result.error || 'Unable to delete bill reference');
            }
            setBills(current => current.filter(item => item.id !== bill.id));
            setLastBill(current => current?.billId === bill.bill_id ? null : current);
            showToast('Bill entry removed from Inventory');
        } catch (error) {
            console.error('Bill reference delete failed:', error);
            showToast(error.message, 'error');
        }
    };

    const onCustomerChange = customerId => {
        const customer = customers.find(item => String(item.id) === customerId);
        setPreviewResult(null);
        setCustomerSearch(customer?.name || '');
        setGenForm({
            customer_id: customerId,
            ...(customer ? getDefaultPeriod(customer) : { period_start: '', period_end: '' }),
        });
    };

    const filteredCustomers = customers.filter(customer =>
        String(customer.name || '').toLocaleLowerCase()
            .includes(customerSearch.trim().toLocaleLowerCase())
    );

    if (loading) return <div className="spinner" />;

    return (
        <div>
            <div className="page-header">
                <div>
                    <h2>Bills</h2>
                    <p>Generate customer bills with Bill Generator and reopen saved bills.</p>
                </div>
                <button
                    className="btn btn-success"
                    onClick={() => {
                        setGenForm(EMPTY_FORM);
                        setCustomerSearch('');
                        setAddHonorifics(true);
                        setPreviewResult(null);
                        setShowGenerate(true);
                    }}
                    disabled={bridgeActive}
                >
                    <IconZap size={14} /> Generate Bill
                </button>
            </div>

            {statusMessage && (
                <div className="empty-state" role="status" style={{ marginBottom: 16 }}>
                    <p>{statusMessage}</p>
                    {retryData && (
                        <button className="btn btn-secondary" onClick={retryGeneration}>
                            Retry Bill Generator
                        </button>
                    )}
                    {referenceRetry && (
                        <button className="btn btn-secondary" onClick={retryReferenceSave}>
                            Retry saving bill link
                        </button>
                    )}
                </div>
            )}

            {lastBill && (
                <div className="glass-card" style={{ marginBottom: 16 }}>
                    <strong>Bill #{lastBill.billId} saved.</strong>{' '}
                    <a href={lastBill.billUrl} target="_blank" rel="noopener noreferrer">Open bill</a>
                </div>
            )}

            <div className="table-container">
                <table className="data-table">
                    <thead>
                        <tr>
                            <th>Bill ID</th>
                            <th>Customer</th>
                            <th>Period</th>
                            <th>Saved</th>
                            <th>Bill</th>
                            <th>Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {bills.length === 0 ? (
                            <tr>
                                <td colSpan={6}>
                                    <div className="empty-state">
                                        <div className="icon"><IconReceipt size={40} /></div>
                                        <h3>No bills found</h3>
                                    </div>
                                </td>
                            </tr>
                        ) : bills.map(bill => (
                            <tr key={bill.id}>
                                <td style={{ fontWeight: 600 }}>#{bill.bill_id}</td>
                                <td>{bill.customer_name}</td>
                                <td style={{ fontSize: '0.82rem' }}>{bill.period_start} – {bill.period_end}</td>
                                <td>{bill.$createdAt ? new Date(bill.$createdAt).toLocaleDateString() : '—'}</td>
                                <td>
                                    <a href={bill.bill_url} target="_blank" rel="noopener noreferrer">Open bill</a>
                                </td>
                                <td>
                                    <button
                                        type="button"
                                        className="btn-icon"
                                        aria-label={`Remove bill ${bill.bill_id} from Inventory`}
                                        title="Remove from Inventory"
                                        onClick={() => deleteBillReference(bill)}
                                    >
                                        <IconTrash size={14} />
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <Modal isOpen={showGenerate} onClose={() => setShowGenerate(false)} title="Generate Bill">
                <form onSubmit={handleGenerate}>
                    <div className="form-group">
                        <label htmlFor="bill-customer-search">Search customer *</label>
                        <input
                            id="bill-customer-search"
                            className="form-control"
                            type="search"
                            autoComplete="off"
                            placeholder="Search customer by name"
                            value={customerSearch}
                            onChange={event => {
                                setCustomerSearch(event.target.value);
                                setPreviewResult(null);
                                setGenForm(EMPTY_FORM);
                            }}
                        />
                        <label htmlFor="bill-customer">Select customer *</label>
                        <select
                            id="bill-customer"
                            className="form-control"
                            required
                            value={genForm.customer_id}
                            onChange={event => onCustomerChange(event.target.value)}
                        >
                            <option value="">Select Customer</option>
                            {filteredCustomers.map(customer => (
                                <option key={customer.id} value={customer.id}>
                                    {customer.name} ({customer.billing_cycle})
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="form-group">
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <input
                                type="checkbox"
                                checked={addHonorifics}
                                onChange={event => setAddHonorifics(event.target.checked)}
                            />
                            Add “Shri” prefix and “Ji” suffix to customer name
                        </label>
                    </div>
                    <div className="form-row">
                        <div className="form-group">
                            <label htmlFor="bill-period-start">Period Start *</label>
                            <input
                                id="bill-period-start"
                                className="form-control"
                                type="date"
                                required
                                value={genForm.period_start}
                                onChange={event => {
                                    setPreviewResult(null);
                                    setGenForm({ ...genForm, period_start: event.target.value });
                                }}
                            />
                        </div>
                        <div className="form-group">
                            <label htmlFor="bill-period-end">Period End *</label>
                            <input
                                id="bill-period-end"
                                className="form-control"
                                type="date"
                                required
                                value={genForm.period_end}
                                onChange={event => {
                                    setPreviewResult(null);
                                    setGenForm({ ...genForm, period_end: event.target.value });
                                }}
                            />
                        </div>
                    </div>

                    {previewLoading && <p role="status">Loading delivery lines…</p>}
                    {previewError && <p role="alert">{previewError}</p>}
                    {preview?.products?.length > 0 && (
                        <div className="table-container" style={{ marginBottom: 16 }}>
                            <table className="data-table">
                                <thead><tr><th>Product</th><th>Quantity</th><th>Rate</th></tr></thead>
                                <tbody>
                                    {preview.products.map((item, index) => (
                                        <tr key={`${item.productName}-${item.rate}-${index}`}>
                                            <td>{item.productName}</td>
                                            <td>{item.quantity}</td>
                                            <td>₹{Number(item.rate).toFixed(2)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <div className="modal-actions">
                        <button type="button" className="btn btn-secondary" onClick={() => setShowGenerate(false)}>
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className="btn btn-success"
                            disabled={!preview || previewLoading || !preview.products?.length || bridgeActive}
                        >
                            <IconZap size={14} /> Generate in Bill Generator
                        </button>
                    </div>
                </form>
            </Modal>
        </div>
    );
}
