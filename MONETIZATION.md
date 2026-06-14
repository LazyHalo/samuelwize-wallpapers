# Selling locked wallpaper packs (Lemon Squeezy)

Free packs work as normal. A **locked** pack shows a price + "Unlock" button; the buyer
purchases on Lemon Squeezy, gets a **license key** by email, pastes it into the app, and the
pack unlocks. v1 ships the locked packs inside the app, gated by the license ("bundled-locked").

## One-time Lemon Squeezy setup
1. Create an account at lemonsqueezy.com and set up your **Store** (this is where your bank/tax
   details go — Lemon Squeezy is the *merchant of record*, so they handle VAT for you).
2. Turn on **Test mode** while setting up so you can try the flow without real payments.

## For each paid pack (e.g. £2.99)
1. **Products → New Product** → price `£2.99`.
2. In the product, enable **License keys** → set an **activation limit** (e.g. 5 devices) and
   **no expiry**.
3. Grab two things:
   - the **checkout URL** (the product's Share/Buy link), and
   - the **Product ID** (a number — visible in the dashboard; if unsure, see "Finding the ID").
4. Put them in that pack's `wallpapers/<id>/wallpaper.json`:
   ```jsonc
   { "id":"my-pack", "name":"My Pack", "type":"live", "entry":"index.html",
     "locked": true, "price": "£2.99",
     "store": "https://YOURSTORE.lemonsqueezy.com/checkout/buy/XXXX",
     "productId": 123456 }
   ```

## The "unlock everything" bundle (e.g. £4.99)
1. Create another product (`£4.99`, license keys enabled) called e.g. "Unlock everything".
2. Put its checkout URL + Product ID into `store-config.json`:
   ```json
   { "bundle": { "productId": 654321, "price": "£4.99",
                 "store": "https://YOURSTORE.lemonsqueezy.com/checkout/buy/YYYY" } }
   ```
A bundle key unlocks **all** locked packs (the app matches it against the bundle Product ID).

## Finding a Product ID
Easiest: create a **test license key** for the product, then run from `desktop-app/`:
```bash
node -e "require('./core/license').validateAndActivate('THE-TEST-KEY').then(r=>console.log(r))"
```
The result includes `productId` — that's the number to use.

## How it behaves
- The app validates/activates keys via Lemon Squeezy's license API (the key authenticates
  itself — no store secret lives in the app).
- Unlocks are saved in the user's config and re-checked on launch.

## Notes / limits
- This is a local app, so protection is "good enough", not bulletproof — fine for low prices.
  The future upgrade is **download-after-purchase** (locked packs hosted privately, fetched only
  after a valid key) via a small serverless validator.
- **Remove `wallpapers/locked-sample/` before a real release** — it's only a demo.
