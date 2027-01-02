'use client';
import { useState, useEffect, useCallback } from 'react';
import Modal from '../components/Modal';
import { showToast } from '../components/Toast';
import { IconCreditCard } from '../components/Icons';

export default function PaymentsPage() {
    const [payments, setPayments] = useState([]);
    const [customers, setCustomers] = useState([]);
    const [bills, setBills] = useState([]);
    const [bankAccounts, setBankAccounts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [page, setPage] = useState(1);
    const [totalPayments, setTotalPayments] = useState(0);
    const [showModal, setShowModal] = useState(false);
    const [form, setForm] = useState({
        bill_id: '', customer_id: '', amount: '', mode: 'cash',
        bank_account_id: '', payment_date: new Date().toISOString().split('T')[0], notes: '',
    });

    const fetchData = useCallback(async (requestedPage) => {
        const payRes = await fetch(`/api/payments?page=${requestedPage}`);
        const payData = await payRes.json();
        if (!payRes.ok) throw new Error(payData.error || 'Failed to load payment records');

        const fetchOptionalData = async (url) => {
            const response = await fetch(url);
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || `Request failed: ${url}`);
            return data;
        };
        const optionalResults = await Promise.allSettled([
            fetchOptionalData('/api/customers?limit=500'),
            fetchOptionalData('/api/bills?status=pending'),
            fetchOptionalData('/api/bank-accounts')
        ]);
        const optionalResponses = optionalResults.map((result) => {
            if (result.status === 'fulfilled') return result.value;
            console.warn('Optional payment form data unavailable:', result.reason);
            return null;
        });
        const [custData, billData, bankData] = optionalResponses;
        return { payData, custData, billData, bankData };
    }, []);

    const applyFetchedData = useCallback(({ payData, custData, billData, bankData }) => {
        setLoadError('');
        setPayments(payData.payments);
        setTotalPayments(payData.total);
        setPage(payData.page);
        setCustomers(Array.isArray(custData) ? custData : (custData?.customers || []));
        setBills(Array.isArray(billData) ? billData : []);
        setBankAccounts(Array.isArray(bankData) ? bankData : []);
    }, []);

    const handleFetchError = useCallback((error) => {
        console.error(error);
        setPayments([]);
        setLoadError('Unable to load payment records. Try again.');
    }, []);

    useEffect(() => {
        fetchData(1)
            .then(applyFetchedData)
            .catch(handleFetchError)
            .finally(() => setLoading(false));
    }, [applyFetchedData, fetchData, handleFetchError]);

    const loadPage = (requestedPage) => {
        setLoading(true);
        fetchData(requestedPage)
            .then(applyFetchedData)
            .catch(handleFetchError)
            .finally(() => setLoading(false));
    };

    const onBillChange = (billId) => {
        const bill = bills.find((b) => String(b.id) === billId);
        if (bill) {
            const due = parseFloat(bill.total_amount) - parseFloat(bill.paid_amount);
            setForm((prev) => ({ ...prev, bill_id: billId, customer_id: String(bill.customer_id), amount: due.toFixed(2) }));
        } else {
            setForm((prev) => ({ ...prev, bill_id: billId }));
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        try {
            const response = await fetch('/api/payments', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...form,
                    bill_id: form.bill_id || null,
                    bank_account_id: form.bank_account_id || null,
                }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Failed to record payment');
            showToast('Payment recorded');
            setShowModal(false);
            setLoading(true);
            await fetchData(1).then(applyFetchedData).catch(handleFetchError).finally(() => setLoading(false));
        } catch (e) { showToast('Error recording payment', 'error'); }
    };

    const pageTotal = payments.reduce((s, p) => s + parseFloat(p.amount), 0);
    const totalPages = Math.max(1, Math.ceil(totalPayments / 100));

    if (loading) return <div className="spinner" />;

    return (
        <div>
            <div className="page-header">
                <div>
                    <h2>Payments</h2>
                    <p>Record and track all payments received</p>
                </div>
                <button className="btn btn-success" onClick={() => {
                    setForm({ bill_id: '', customer_id: '', amount: '', mode: 'cash', bank_account_id: '', payment_date: new Date().toISOString().split('T')[0], notes: '' });
                    setShowModal(true);
                }}>+ Record Payment</button>
            </div>

            <div className="filters-bar">
                <div style={{ marginLeft: 'auto', fontSize: '0.9rem', color: 'var(--muted)' }}>
                    Page Total: <strong style={{ color: '#34d399', fontSize: '1.05rem' }}>₹{pageTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                </div>
            </div>

            <div className="table-container">
                <table className="data-table">
                    <thead>
                        <tr>
                            <th>Date</th>
                            <th>Customer</th>
                            <th>Bill #</th>
                            <th>Period</th>
                            <th>Amount (₹)</th>
                            <th>Mode</th>
                            <th>Bank</th>
                            <th>Notes</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loadError ? (
                            <tr><td colSpan={8}><div className="empty-state">{loadError}</div></td></tr>
                        ) : payments.length === 0 ? (
                            <tr><td colSpan={8}><div className="empty-state"><div className="icon"><IconCreditCard size={40} /></div><h3>No payments recorded</h3></div></td></tr>
                        ) : payments.map((p) => (
                            <tr key={p.id}>
                                <td>{p.payment_date}</td>
                                <td style={{ fontWeight: 600 }}>{p.customer_name || p.customer_id}</td>
                                <td>{p.bill_id ? `#${p.bill_id}` : '—'}</td>
                                <td style={{ fontSize: '0.82rem' }}>{p.period_start && p.period_end ? `${p.period_start} → ${p.period_end}` : '—'}</td>
                                <td style={{ fontWeight: 700, color: '#34d399' }}>₹{parseFloat(p.amount).toFixed(2)}</td>
                                <td><span className="badge badge-info">{p.mode}</span></td>
                                <td>{p.bank_name || '—'}</td>
                                <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--muted)' }}>{p.notes || '—'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className="filters-bar" style={{ justifyContent: 'center', gap: '1rem' }}>
                <button className="btn btn-secondary" disabled={page <= 1 || loading} onClick={() => loadPage(page - 1)}>Previous</button>
                <span>Page {page} of {totalPages} ({totalPayments} payments)</span>
                <button className="btn btn-secondary" disabled={page >= totalPages || loading} onClick={() => loadPage(page + 1)}>Next</button>
            </div>

            <Modal isOpen={showModal} onClose={() => setShowModal(false)} title="Record Payment">
                <form onSubmit={handleSubmit}>
                    <div className="form-group">
                        <label>Against Bill (Optional)</label>
                        <select className="form-control" value={form.bill_id} onChange={(e) => onBillChange(e.target.value)}>
                            <option value="">No specific bill</option>
                            {bills.map((b) => (
                                <option key={b.id} value={b.id}>
                                    #{b.id} — {b.customer_name} — Due: ₹{(parseFloat(b.total_amount) - parseFloat(b.paid_amount)).toFixed(2)}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="form-group">
                        <label>Customer *</label>
                        <select className="form-control" required value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })}>
                            <option value="">Select Customer</option>
                            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>
                    <div className="form-row">
                        <div className="form-group">
                            <label>Amount (₹) *</label>
                            <input className="form-control" type="number" step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
                        </div>
                        <div className="form-group">
                            <label>Payment Date *</label>
                            <input className="form-control" type="date" required value={form.payment_date} onChange={(e) => setForm({ ...form, payment_date: e.target.value })} />
                        </div>
                    </div>
                    <div className="form-row">
                        <div className="form-group">
                            <label>Payment Mode</label>
                            <select className="form-control" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
                                <option value="cash">Cash</option>
                                <option value="upi">UPI</option>
                                <option value="bank_transfer">Bank Transfer</option>
                                <option value="cheque">Cheque</option>
                            </select>
                        </div>
                        <div className="form-group">
                            <label>Bank Account</label>
                            <select className="form-control" value={form.bank_account_id} onChange={(e) => setForm({ ...form, bank_account_id: e.target.value })}>
                                <option value="">Not Applicable</option>
                                {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bank_name} — {b.account_number}</option>)}
                            </select>
                        </div>
                    </div>
                    <div className="form-group">
                        <label>Notes</label>
                        <input className="form-control" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional notes..." />
                    </div>
                    <div className="modal-actions">
                        <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                        <button type="submit" className="btn btn-success">Record Payment</button>
                    </div>
                </form>
            </Modal>
        </div>
    );
}
