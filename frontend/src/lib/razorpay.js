/**
 * Lightweight dynamic Razorpay Checkout loader & Promise wrapper.
 * Works cleanly in Test Mode (keys configured in backend/.env) with graceful fallback.
 */

let razorpayLoadPromise = null;

export function loadRazorpayScript() {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (razorpayLoadPromise) return razorpayLoadPromise;

  razorpayLoadPromise = new Promise((resolve) => {
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(true));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      razorpayLoadPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return razorpayLoadPromise;
}

export async function openRazorpayCheckout({
  key_id,
  order_id,
  amount_paise,
  currency = 'INR',
  name = 'NammaAuto Shivamogga',
  description = 'Prepaid Auto Payment (Test Mode)',
  prefill = {},
  notes = {},
  themeColor = '#0f2942',
}) {
  const loaded = await loadRazorpayScript();
  if (!loaded || !window.Razorpay) {
    throw new Error('Could not load Razorpay Checkout SDK. Check your internet connection.');
  }

  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay({
      key: key_id,
      amount: amount_paise,
      currency,
      name,
      description,
      order_id,
      prefill,
      notes,
      theme: { color: themeColor },
      modal: {
        ondismiss: () => {
          reject(new Error('Payment cancelled by user.'));
        },
      },
      handler: (response) => {
        resolve({
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
        });
      },
    });

    rzp.on('payment.failed', (evt) => {
      const msg = evt?.error?.description || 'Razorpay payment failed.';
      reject(new Error(msg));
    });

    rzp.open();
  });
}
