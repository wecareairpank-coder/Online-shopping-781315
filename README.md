# Saidul Store

Modern international product-selling storefront configured for **GitHub Pages** hosting with **prepaid Razorpay checkout** (Cash on Delivery disabled).

## Features

- Responsive storefront with search, 14 product categories (`Electronics`, `Fashion & Dress`, `Audio`, `Desk`, `Carry`, `Home`, `Beauty`, `Watches`, `Shoes`, `Accessories`, `Toys & Kids`, `Sports`, `Gift`, `Other`), sort, and up to 5-photo product galleries
- **International shopping**: 36+ countries, 10 display currencies (`INR`, `USD`, `BDT`, `GBP`, `EUR`, `AED`, `SAR`, `CAD`, `AUD`, `SGD`), dynamic domestic vs. worldwide shipping calculation
- Persistent shopping bag with quantity controls, MRP discount display, and promo code support (`SAIDUL10`)
- **Prepaid online payment only via Razorpay** (UPI, Cards, Net Banking, Wallets) — Cash on Delivery is disabled
- Server-side Razorpay order creation and HMAC-SHA256 payment signature verification (`server.ts`)
- Dual-mode **Admin Panel**: full Node backend mode on Render/Railway/Cloud Run, plus **GitHub Pages Browser Mode** (password lock, compressed photo uploads, `localStorage` persistence, and `Export JSON`)
- Order history with printable receipts and WhatsApp/Email support links

## Hosting on GitHub Pages

1. Push this repository to GitHub on the `main` branch.
2. Open your repository **Settings -> Pages**.
3. Under **Build and deployment**, set **Source** to **GitHub Actions**.
4. The included `.github/workflows/deploy.yml` workflow installs dependencies with `--legacy-peer-deps`, builds `dist/` with relative asset paths (`base: './'`), and deploys automatically.

## Enabling Live Razorpay Payments

Never commit your `RAZORPAY_KEY_SECRET` to GitHub or frontend code.

1. On **GitHub Pages** (static hosting), add **only** `VITE_RAZORPAY_KEY_ID` under **Settings -> Secrets and variables -> Actions**.
2. On a Node server host (for example Render, Railway, or Cloud Run), set:
   ```
   RAZORPAY_KEY_ID=rzp_live_xxxxxxxx
   RAZORPAY_KEY_SECRET=your_secret_key
   ```
3. In your **Razorpay Dashboard**, approve your live site URL under **Account & Settings -> Business Website Details** and enable **International Payments** to accept foreign cards.

## Local Development

```bash
npm install --legacy-peer-deps
npm run dev
```

Build the static site:

```bash
npm run build
```
