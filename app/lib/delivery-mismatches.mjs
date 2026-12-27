export function getDeliveryMismatch({ productIsSubscribed, subscribedQuantity, currentQuantity }) {
    const productMismatch = !productIsSubscribed;
    const subscribed = Number(subscribedQuantity);
    const current = Number(currentQuantity);
    const quantityMismatch = productIsSubscribed
        && Number.isFinite(subscribed)
        && Number.isFinite(current)
        && current !== subscribed;

    return {
        isMismatch: productMismatch || quantityMismatch,
        productMismatch,
        quantityMismatch,
    };
}
