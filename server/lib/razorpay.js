// Razorpay payments without the SDK: create an order, verify the checkout signature and the webhook signature.
// Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET (and RAZORPAY_WEBHOOK_SECRET for the webhook).
// Use the rzp_test_ keys until Razorpay activates your account.
const crypto = require('crypto');
const { env, HttpError } = require('../core');

const enabled = () => !!(env('RAZORPAY_KEY_ID') && env('RAZORPAY_KEY_SECRET'));
const keyId = () => env('RAZORPAY_KEY_ID');

async function createOrder(amountRupees, receipt, notes = {}) {
  if (!enabled()) throw new HttpError(400, 'Online payment is not set up yet. Choose another payment option.');
  const auth = Buffer.from(`${env('RAZORPAY_KEY_ID')}:${env('RAZORPAY_KEY_SECRET')}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: Math.round(amountRupees * 100), currency: 'INR', receipt: String(receipt).slice(0, 40), notes }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[razorpay]', res.status, data?.error?.description);
    throw new HttpError(502, 'The payment gateway did not respond. Please try again in a minute.');
  }
  return data; // { id: 'order_...', amount, currency }
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function verifyPayment({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) return false;
  const expected = crypto.createHmac('sha256', env('RAZORPAY_KEY_SECRET')).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest('hex');
  return safeEqual(expected, razorpay_signature);
}
function verifyWebhook(rawBody, signature) {
  const secret = env('RAZORPAY_WEBHOOK_SECRET');
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqual(expected, signature);
}

module.exports = { enabled, keyId, createOrder, verifyPayment, verifyWebhook };
