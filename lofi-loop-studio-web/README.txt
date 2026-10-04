Lofi Loop Studio, website version
=================================

This folder is a complete static website. There is no server code.

  index.html    the front page (what it is, pricing, questions, a live beat demo)
  studio.html   the app itself

How to put it online
--------------------
Upload every file in this folder to any static host that serves over https:
Cloudflare Pages, Netlify, Vercel, GitHub Pages, or your own web server.
Keep all files in the same folder.

It will not work by double-clicking index.html: browsers block the encoder when a page
is opened straight from disk. It has to be served over http(s).

Before going live
-----------------
In app.js, near the "pro license" comment, set:
  BUY_URL      your Stripe Payment Link
  LICENSE_API  the address of your license server (no trailing slash)
Until both are set, the "Get pro" button leads nowhere and pro cannot be unlocked.

In Stripe, set the Payment Link's "after payment" redirect to
  https://YOUR-SITE/studio.html?session_id={CHECKOUT_SESSION_ID}
The buyer then lands back in the studio and pro unlocks by itself, with no key to type.

Sign in with Google (optional): set GOOGLE_CLIENT_ID in app.js to your Google OAuth client ID,
and the same value on the license server. Add this site's address to the client's
"Authorized JavaScript origins" in Google Cloud Console. Until then the Sign in window says
sign-in is not set up. The license server's README has the steps.

Signing in also sends the buyer's email to your license server, so the site needs a
privacy policy that says so before it goes live.

A site that takes payments also needs things only you can supply: a contact address,
a privacy policy, terms and a refund policy. None of those are in this folder yet.

Browsers
--------
Made for Chrome, Edge and Brave. MP4 video export needs a browser with WebCodecs
(Chrome / Edge 94 or newer). Firefox and Safari have not been tested.

Good to know
------------
Free and pro limits are enforced in the page's own code, which every visitor can read.
Someone determined can edit it to unlock pro for themselves. That is true of any tool
that runs fully in the browser.

This folder is generated. Change the app in lofi-loop-studio, change the front page in
lofi-loop-site-src, then run "node build-web.js" there to rebuild this folder.
