let loading;

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Checkout unavailable'));
      document.head.appendChild(script);
    }).catch(error => { loading = null; throw error; });
  }
  return loading;
}

export async function checkout(payment) {
  if (payment.provider === 'mock') return {};
  if (payment.provider !== 'razorpay' || !payment.keyId || !payment.orderId) {
    throw new Error('Missing payment configuration');
  }
  await loadCheckout();
  return new Promise((resolve, reject) => {
    const widget = new window.Razorpay({
      key: payment.keyId,
      amount: payment.amount * 100,
      currency: payment.currency,
      order_id: payment.orderId,
      handler: result => resolve({
        providerPaymentId: result.razorpay_payment_id,
        signature: result.razorpay_signature,
      }),
      modal: { ondismiss: () => reject(new Error('Checkout closed')) },
    });
    widget.open();
  });
}
