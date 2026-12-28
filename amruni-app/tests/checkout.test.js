import test from 'node:test';
import assert from 'node:assert/strict';
import { checkout } from '../src/services/checkout.js';

test('mock checkout is explicit and unsupported providers are rejected', async () => {
  assert.deepEqual(await checkout({ provider: 'mock' }), {});
  await assert.rejects(checkout({ provider: 'other' }));
});

test('checkout supplies order, currency, paise and returns provider details', async t => {
  const payment = { provider: 'razorpay', amount: 345, keyId: 'qa', currency: 'INR', orderId: 'order_test' };
  let dismiss = false;
  globalThis.window = {
    Razorpay: class {
      constructor(options) { this.options = options; }
      open() {
        const opts = this.options;
        assert.equal(opts.amount, 34500);
        assert.equal(opts.currency, 'INR');
        assert.equal(opts.order_id, 'order_test');
        if (dismiss) return opts.modal.ondismiss();
        opts.handler({ razorpay_payment_id: 'pay_test', razorpay_signature: 'test' });
      }
    },
  };
  t.after(() => { delete globalThis.window; });
  assert.deepEqual(await checkout(payment), { providerPaymentId: 'pay_test', signature: 'test' });
  dismiss = true;
  await assert.rejects(checkout(payment), /closed/);
});
