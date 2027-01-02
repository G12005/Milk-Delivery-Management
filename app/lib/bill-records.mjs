export function isInternalInvoice(document) {
    if (document.record_type === 'invoice') return true;
    if (document.record_type === 'external') return false;
    return document.total_amount != null && !document.bill_url;
}
