# Lofi Loop Studio license server

Stripe takes the payment. This server gives each paid checkout one license key and answers the
extension when it activates, re-checks or releases a key. Plain Node.js (18 or newer), no packages to install.

## How a purchase flows

1. The buyer clicks **Get pro** in the extension and pays on your Stripe Payment Link.
2. Stripe sends them to `https://YOUR-SERVER/thanks?session_id=...`. The server confirms the payment with Stripe and shows the key.
3. The buyer pastes the key into the extension. The extension calls `/api/activate`.
   (On the website steps 2 and 3 are one step: Stripe sends the buyer back to the studio, which calls `/api/claim`.)
4. On every start the extension calls `/api/validate`. **Remove key** calls `/api/deactivate`, which frees the slot.
5. A full refund in Stripe disables the key.

## Setup

1. **Stripe product.** In the Stripe dashboard create a product with a one-time price. Copy the price id (`price_...`).
2. **Payment Link.** Create a Payment Link for that price. Under "After payment" choose "Don't show confirmation page"
   and set the redirect (keep the `{CHECKOUT_SESSION_ID}` part exactly as written):
   - **Website:** `https://YOUR-SITE/studio.html?session_id={CHECKOUT_SESSION_ID}`. The buyer lands back in the studio and pro
     unlocks by itself; the page calls `/api/claim` and no key has to be typed. The key is shown once so they can save it.
   - **Extension:** `https://YOUR-SERVER/thanks?session_id={CHECKOUT_SESSION_ID}`. Stripe cannot send a buyer back into an
     extension page, so this page shows the key and the buyer pastes it into the extension.

   Use one Payment Link per product (one for the site, one for the extension), each with its own redirect.
3. **Webhook.** In Developers > Webhooks add an endpoint `https://YOUR-SERVER/webhook` with the events
   `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `charge.refunded`. Copy its signing secret (`whsec_...`).
4. **Config.** Copy `.env.example` to `.env` and fill in `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PRICE_ID`.
5. **Run.** `node server.js` (use pm2, systemd or your host's process manager to keep it running). It must be reachable over **https**.
   Behind nginx or another proxy, set `TRUST_PROXY=1`.
6. **Extension.** In `lofi-loop-studio/app.js` set `BUY_URL` to the Payment Link and `LICENSE_API` to `https://YOUR-SERVER`.
   In `lofi-loop-studio/manifest.json` set `host_permissions` to `https://YOUR-SERVER/*`.

### Sign in with Google (website, optional)

Signed-in buyers get pro on their account, so it works on any browser they sign in to, with no key to keep.

1. In Google Cloud Console, create a project, then **APIs & Services > Credentials > Create credentials > OAuth client ID**, type **Web application**.
2. Under **Authorized JavaScript origins** add your site, for example `https://YOUR-SITE`, and `http://localhost:8766` to try it locally. No redirect URIs are needed.
3. Copy the client ID (`...apps.googleusercontent.com`) into **both** `GOOGLE_CLIENT_ID` in `.env` here and `GOOGLE_CLIENT_ID` in the website's `app.js`.

The server checks every sign-in with Google and keeps signed-in users in `licenses.json` (email, name, picture, and which key is theirs). A sign-in lasts 60 days (`LOGIN_DAYS`).
A key bought before signing in moves onto the account the first time that browser signs in, or when the key is typed in while signed in.

Use Stripe test mode first (`sk_test_...` key, test Payment Link, card `4242 4242 4242 4242`), then switch all three values to live.

## Data

Keys live in `licenses.json` next to the server (change with `DATA_FILE`). Back this file up: it is the only record of who owns which key.
To find a buyer's key, search the file for their email. To revoke a key by hand, set its `"status"` to `"disabled"` and restart the server.
To reset a buyer's activations, empty that key's `"instances"` list and restart.

The server keeps the file in memory and writes it on every change, so run **one** copy of the server, not several.

## Check it works

`node test.js` runs the whole flow against a fake Stripe: webhook signatures, key issue, activation limit, release, refund.
