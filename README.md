# Kora Store

Modern product-selling storefront configured for **GitHub Pages** hosting with **prepaid Razorpay checkout** (no Cash on Delivery).

## Features

- Responsive editorial storefront with category filtering, search, and product detail views
- Persistent shopping bag drawer with quantity controls and automatic shipping calculation (Free shipping at ₹1,999+)
- **Prepaid online payment only via Razorpay** (UPI, Cards, Net Banking, Wallets) — Cash on Delivery is disabled
- Server-side Razorpay order creation and HMAC-SHA256 payment signature verification (`server.ts`)
- Order history with printable receipts stored locally in the browser

## Hosting on GitHub Pages

1. Push this repository to GitHub on the `main` branch.
2. Open your repository **Settings -> Pages**.
3. Under **Build and deployment**, set **Source** to **GitHub Actions**.
4. The included `.github/workflows/deploy.yml` workflow builds `dist/` with relative asset paths (`base: './'`) and deploys automatically.

## Enabling Live Razorpay Payments

Never commit your `RAZORPAY_KEY_SECRET` to GitHub or frontend code.

1. Set the following environment variables on your Node server host (for example Render, Railway, or Cloud Run):
   ```
   RAZORPAY_KEY_ID=rzp_live_xxxxxxxx
   RAZORPAY_KEY_SECRET=your_secret_key
   ```
2. Optionally add `VITE_RAZORPAY_KEY_ID` as a GitHub Repository Secret if launching Razorpay Standard Checkout directly from a static GitHub Pages build.
3. For full payment verification, keep `server.ts` deployed to handle `/api/razorpay/create-order` and `/api/razorpay/verify-payment`.

## Local Development

```bash
npm install
npm run dev
```

Build the static site:

```bash
npm run build
```
