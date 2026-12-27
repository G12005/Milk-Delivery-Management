'use client';

import Modal from './Modal';

function formatQuantity(quantity) {
    const parsed = Number(quantity);
    return Number.isFinite(parsed) ? String(parsed) : '—';
}

export default function DeliveryMismatchesModal({
    isOpen,
    onClose,
    rows,
    pendingCount,
    isVerifying,
    onVerifyAll,
}) {
    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={`Delivery mismatches (${rows.length})`}
            className="delivery-mismatches-modal"
            closeOnEscape
        >
            <p className="delivery-mismatches-description">
                Only products or quantities that differ from customer subscriptions appear here.
            </p>
            {rows.length === 0 ? (
                <div className="empty-state">
                    <h3>No mismatches found</h3>
                    <p>All displayed delivery products and quantities match subscriptions.</p>
                </div>
            ) : (
                <div className="table-container delivery-mismatches-table-container">
                    <table className="data-table delivery-mismatches-table">
                        <thead>
                            <tr>
                                <th>Customer</th>
                                <th>Product</th>
                                <th>Subscribed qty</th>
                                <th>Current qty</th>
                                <th>Mismatch</th>
                                <th>Verification</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(row => (
                                <tr key={row.rowKey}>
                                    <td>{row.customer_name}</td>
                                    <td>{row.product_name}</td>
                                    <td>{row.productMismatch ? 'Not subscribed' : formatQuantity(row.subscribed_qty)}</td>
                                    <td>{formatQuantity(row.qty)}</td>
                                    <td>
                                        {[
                                            row.productMismatch && 'Product not subscribed',
                                            row.quantityMismatch && 'Quantity edited',
                                        ].filter(Boolean).join(', ')}
                                    </td>
                                    <td>{row.is_verified ? 'Verified' : 'Pending'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <div className="modal-actions delivery-mismatches-actions">
                <span>{pendingCount} pending mismatch{pendingCount === 1 ? '' : 'es'}</span>
                <button
                    className="btn btn-primary"
                    type="button"
                    onClick={onVerifyAll}
                    disabled={pendingCount === 0 || isVerifying}
                >
                    {isVerifying ? 'Verifying…' : `Verify pending mismatches (${pendingCount})`}
                </button>
            </div>
        </Modal>
    );
}
