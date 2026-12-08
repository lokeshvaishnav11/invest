# Olpers demo
Fresh Express/Mongoose REST project, static responsive HTML, original image assets and reference-inspired red UI (not pixel-identical). Virtual points only; no payment or cash conversion. New users receive 1000 demo points. Admin creates Normal/VIP plans. Activation consumes points. Daily points start next Pakistan calendar day; midnight job and startup catch-up use unique ledger entries and Mongo transactions. Requires MongoDB replica set (including single-node development replica set) or Atlas. Use a new database, not the legacy database.

1. npm install
2. cp .env.example .env; set Mongo URI, random JWT secret and strong ADMIN_PASSWORD.
3. npm run admin
4. npm start; open http://localhost:3000. Admin username admin, password from .env. Register a separate user to test.

Not included: real money, payment gateway, withdrawals, referral/spin or other legacy pages. No live database/browser test performed. Syntax checks only. For production, use HTTPS, improve session handling and add automated integration tests.

Expanded demo: referral username/link and direct count, admin-only login, virtual point add/remove, daily spin and activity history. All points have no monetary value. No payment gateway or real investment/withdrawal. UI is a new responsive red-theme implementation, not an exact PHP reproduction. MongoDB replica set required for transactions. API aliases: /api/auth/register, /api/auth/login, /api/dashboard; POST /api/plans/buy with planId. Other new routes: GET /api/referrals, /api/referrals/count, /api/transactions; POST /api/admin/login, /api/deposit, /api/withdraw, /api/spin. Live integration tests not performed.

Multi-page UI: public/*.html and public/admin/*.html; shared CSS and JS in public/css and public/js. Demo only. Admin users list limited to 200.
