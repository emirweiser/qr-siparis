# Tuzla Marina Tobacco Shop – QR Sipariş Sistemi

## Original problem statement
Trendyol benzeri menü sitesi (tobacco shop, Tuzla Marina: alkol, sigara, cips, kuruyemiş). Müşteri QR okutup sipariş verir; adres, not, ödeme: kapıda nakit / kapıda kart. Sipariş bildirimi hem e-posta hem de özel sesli bildirim olarak gelir. Admin tarafı ayrı mobil uygulama (iPhone). Ek: WhatsApp butonu.

## User choices
E-posta+şifre admin girişi; bildirim e-postası admin panelden değişir (varsayılan cagandenizer88@gmail.com); yaş onayı yok; ürün fotoğrafı telefondan yüklenir; minimum sipariş tutarı ayarlanabilir; WhatsApp butonu.

## Architecture
- FastAPI + MongoDB backend (/app/backend/server.py)
- Customer storefront: plain HTML/JS served at /api/shop (backend/storefront.html)
- Admin Expo app: login, tabs (Siparişler, Ürünler, QR, Ayarlar), order detail, product form, categories
- Integrations: Emergent managed email (Resend), Emergent push (custom sound siparis_alarm.wav, channel "siparis"), Emergent object storage (product photos), JWT auth (bcrypt)

## Implemented (2026-12-01)
- Storefront: category chips, search, cart steppers, checkout (name/phone/address/note, cash/card), min order + closed shop checks, success screen with order no, WhatsApp button
- Admin: order list w/ stats & filters, status flow, call/WhatsApp customer, product CRUD w/ photo upload, stock toggle, category CRUD, QR code + share, settings (open/closed, email, min order, delivery fee, WhatsApp, announcement)
- Email + push on new order (push needs native build)
- Today stats use Europe/Istanbul timezone

## Implemented (2026-12-01, iteration 2)
- Order tracking on storefront (order no + last 4 phone digits, ?siparis= link, last-order quick button, live timeline refresh)
- 'Birlikte Al' bundle suggestions in cart (alcohol/tobacco -> cips, kuruyemiş, içecek)
- Daily report email 23:45 Europe/Istanbul (count, revenue, cash/card, avg basket, top 5) with retry lock; manual send button + toggle in admin Settings
- WhatsApp numbers normalized to 90 country code

## Implemented (2026-12-01, iteration 3)
- Stock quantity per product; auto out-of-sale at 0 + 'Stok bitti' email; stock restored once on cancel
- AI product photo (Gemini Nano Banana white background) + auto-fill name/description/category/price (Gemini 3 Flash); AI/original toggle
- Login by username (çağandeniz) or email
- Admin-editable storefront banner photo + title
- Checkout 'Okudum, onaylıyorum' with 18+ / 22:00-06:00 / supply cancellation terms (server-enforced)

## Implemented (2026-12-01, iteration 4)
- Product photos never cropped (no forced square crop, contain display, AI prompt keeps full product with margins)
- Excel/CSV import (Ürün Adı, Stok, Fiyat, Kategori): AI estimates missing price/category/description, optional AI product photo by name; existing names update stock; dedupe + categories pre-created; background job with progress
- Storefront re-themed navy + gold to match owner's banner; owner banner set

## Implemented (2026-12-01, iteration 5)
- KDV (VAT) per product (1/10/20, prices incl. VAT), order vat_total, storefront + email KDV line
- Barcode per product (manual + camera scan, Excel 'Barkod'/'KDV' columns, uniqueness), admin search by barcode scan
- Order packing via barcode scanning (packed counts, manual +/-), 'Paket Hazır – Yola Çıkar' when complete
- Product deletion via long-press multi-select + bulk delete (removed from edit page)
- In-app local new-order notification (Expo Go compatible while app open)

## Implemented (2026-12-01, iteration 6)
- KDV %0, purchase price (admin-only) with profit TL/%/markup, daily profit stat, Excel 'Alış Fiyatı'
- Load protection: TTL caches (products/categories/settings, image bytes LRU 200MB), storefront HTML cache, auto-retry, global JSON 500 handler, rate limits (login 10/5min, orders 25/5min, track 20/5min; proxy-added IP)
- 'Bildirimi Test Et' button; background polling for local alerts

## Implemented (2026-12-01, iteration 7)
- Sales/profit reports screen with presets (Bugün, Dün, Bu/Geçen Hafta, Bu/Geçen Ay) + custom date range; daily bars, top profit products, categories
- Monthly profit report email (last day 23:50 Istanbul, retry lock) + manual send
- Real product photos from Open Food Facts (barcode, then name match) replacing AI-generated images: import option, per-product 'İnternetten Gerçek Fotoğraf Bul', bulk refresh of AI/imported photos

## Backlog
- P1: rate limiting on public order + login; category delete confirmation; clear stale storefront toast/inline errors
- P1: update category existence check on product edit; 404 for missing deletes; stock patch ignoring deleted
- P2: order printing/receipt, daily report email, customer order status tracking page
