# Tuzla Marina tobacco shop - backend regression tests (auth, settings, categories, products, orders, upload, qr, shop)
import io
import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
ADMIN_EMAIL = "cagandenizer88@gmail.com"
ADMIN_PW = "TuzlaMarina2026!"


@pytest.fixture(scope="module")
def token():
    r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PW})
    if r.status_code != 200:
        pytest.skip("login failed")
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def H(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="module")
def orig_settings(H):
    s = requests.get(f"{API}/admin/settings", headers=H).json()
    yield s
    # restore usable settings
    body = {**s, "is_open": True, "min_order": 0, "notification_email": ADMIN_EMAIL}
    requests.put(f"{API}/admin/settings", headers=H, json=body)


@pytest.fixture(scope="module")
def cat_prod(H):
    c = requests.post(f"{API}/admin/categories", headers=H, json={"name": "TEST_Cat", "sort": 99}).json()
    p = requests.post(f"{API}/admin/products", headers=H, json={"name": "TEST_Prod", "price": 50.5, "category_id": c["id"], "description": "d"}).json()
    yield c, p
    requests.delete(f"{API}/admin/products/{p['id']}", headers=H)
    requests.delete(f"{API}/admin/categories/{c['id']}", headers=H)


# --- Auth
class TestAuth:
    def test_login_ok(self):
        r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL.upper(), "password": ADMIN_PW})
        assert r.status_code == 200 and r.json()["access_token"]

    def test_login_bad(self):
        r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": "wrong"})
        assert r.status_code == 401

    def test_me(self, H):
        r = requests.get(f"{API}/auth/me", headers=H)
        assert r.status_code == 200 and r.json()["email"] == ADMIN_EMAIL and "password_hash" not in r.json()

    @pytest.mark.parametrize("path", ["/auth/me", "/admin/settings", "/admin/orders", "/admin/orders/stats", "/admin/products"])
    def test_no_token_401(self, path):
        assert requests.get(f"{API}{path}").status_code == 401

    def test_bad_token_401(self):
        assert requests.get(f"{API}/auth/me", headers={"Authorization": "Bearer xxx"}).status_code == 401


# --- Settings
class TestSettings:
    def test_public_hides_email(self, orig_settings):
        s = requests.get(f"{API}/settings").json()
        assert "notification_email" not in s and "is_open" in s and "min_order" in s

    def test_invalid_email(self, H, orig_settings):
        r = requests.put(f"{API}/admin/settings", headers=H, json={**orig_settings, "notification_email": "notanemail"})
        assert r.status_code == 400

    def test_update_persist(self, H, orig_settings):
        r = requests.put(f"{API}/admin/settings", headers=H, json={**orig_settings, "whatsapp": "+90 555 111 22 33", "notification_email": " CAGANDENIZER88@gmail.com "})
        assert r.status_code == 200
        g = requests.get(f"{API}/admin/settings", headers=H).json()
        assert g["whatsapp"] == "905551112233" and g["notification_email"] == ADMIN_EMAIL
        assert requests.get(f"{API}/settings").json()["whatsapp"] == "905551112233"


# --- Categories & products
class TestCatalog:
    def test_category_crud(self, H):
        c = requests.post(f"{API}/admin/categories", headers=H, json={"name": "TEST_C2", "sort": 5}).json()
        u = requests.put(f"{API}/admin/categories/{c['id']}", headers=H, json={"name": "TEST_C2b", "sort": 6})
        assert u.status_code == 200 and u.json()["name"] == "TEST_C2b"
        assert any(x["id"] == c["id"] and x["name"] == "TEST_C2b" for x in requests.get(f"{API}/categories").json())
        assert requests.delete(f"{API}/admin/categories/{c['id']}", headers=H).status_code == 200
        assert not any(x["id"] == c["id"] for x in requests.get(f"{API}/categories").json())
        assert requests.put(f"{API}/admin/categories/{c['id']}", headers=H, json={"name": "x"}).status_code == 404

    def test_category_delete_blocked(self, H, cat_prod):
        c, _ = cat_prod
        r = requests.delete(f"{API}/admin/categories/{c['id']}", headers=H)
        assert r.status_code == 400

    def test_product_public_and_update(self, H, cat_prod):
        c, p = cat_prod
        assert p["price"] == 50.5 and p["in_stock"] is True and "_id" not in p
        assert any(x["id"] == p["id"] for x in requests.get(f"{API}/products").json())
        u = requests.put(f"{API}/admin/products/{p['id']}", headers=H, json={"name": "TEST_Prod", "price": 60, "category_id": c["id"]})
        assert u.status_code == 200 and u.json()["price"] == 60

    def test_product_invalid(self, H, cat_prod):
        c, _ = cat_prod
        assert requests.post(f"{API}/admin/products", headers=H, json={"name": "TEST_x", "price": 0, "category_id": c["id"]}).status_code == 422
        assert requests.post(f"{API}/admin/products", headers=H, json={"name": "TEST_x", "price": 5, "category_id": "nope"}).status_code == 400

    def test_soft_delete(self, H, cat_prod):
        c, _ = cat_prod
        p = requests.post(f"{API}/admin/products", headers=H, json={"name": "TEST_Del", "price": 5, "category_id": c["id"]}).json()
        assert requests.delete(f"{API}/admin/products/{p['id']}", headers=H).status_code == 200
        assert not any(x["id"] == p["id"] for x in requests.get(f"{API}/products").json())
        assert requests.put(f"{API}/admin/products/{p['id']}", headers=H, json={"name": "TEST_Del", "price": 5, "category_id": c["id"]}).status_code == 404


# --- Orders
class TestOrders:
    def _order(self, pid, qty=2, pay="cash"):
        return requests.post(f"{API}/orders", json={"items": [{"product_id": pid, "qty": qty}], "customer_name": "TEST_Musteri",
                                                    "phone": "05551112233", "address": "TEST Marina C blok 12", "note": "zil", "payment_method": pay})

    def test_flow(self, H, cat_prod, orig_settings):
        c, p = cat_prod
        requests.put(f"{API}/admin/products/{p['id']}", headers=H, json={"name": "TEST_Prod", "price": 60, "category_id": c["id"]})
        requests.put(f"{API}/admin/settings", headers=H, json={**orig_settings, "is_open": True, "min_order": 0, "delivery_fee": 10})
        r1 = self._order(p["id"])
        assert r1.status_code == 200, r1.text
        o1 = r1.json()
        assert o1["total"] == 130 and o1["status"] == "new"
        o2 = self._order(p["id"], 1, "card").json()
        assert o2["order_no"] == o1["order_no"] + 1
        assert requests.get(f"{API}/orders/{o1['id']}/status").json()["status"] == "new"
        lst = requests.get(f"{API}/admin/orders?status=new", headers=H).json()
        assert any(o["id"] == o1["id"] for o in lst) and all(o["status"] == "new" for o in lst)
        st = requests.get(f"{API}/admin/orders/stats", headers=H).json()
        assert st["new"] >= 2 and st["today_count"] >= 2
        d = requests.get(f"{API}/admin/orders/{o1['id']}", headers=H).json()
        assert d["seen"] is True and d["items"][0]["line_total"] == 120 and d["subtotal"] == 120
        for s in ["preparing", "on_the_way", "delivered"]:
            assert requests.patch(f"{API}/admin/orders/{o1['id']}/status", headers=H, json={"status": s}).json()["status"] == s
        assert requests.patch(f"{API}/admin/orders/{o1['id']}/status", headers=H, json={"status": "bad"}).status_code == 422
        # cancel test orders so they don't inflate owner's revenue stats
        requests.patch(f"{API}/admin/orders/{o1['id']}/status", headers=H, json={"status": "cancelled"})
        requests.patch(f"{API}/admin/orders/{o2['id']}/status", headers=H, json={"status": "cancelled"})
        assert requests.get(f"{API}/admin/orders/nope", headers=H).status_code == 404

    def test_min_order(self, H, cat_prod, orig_settings):
        _, p = cat_prod
        requests.put(f"{API}/admin/settings", headers=H, json={**orig_settings, "is_open": True, "min_order": 1000, "delivery_fee": 0})
        assert self._order(p["id"], 1).status_code == 400

    def test_closed(self, H, cat_prod, orig_settings):
        _, p = cat_prod
        requests.put(f"{API}/admin/settings", headers=H, json={**orig_settings, "is_open": False, "min_order": 0, "delivery_fee": 0})
        r = self._order(p["id"], 1)
        requests.put(f"{API}/admin/settings", headers=H, json={**orig_settings, "is_open": True, "min_order": 0})
        assert r.status_code == 400

    def test_out_of_stock(self, H, cat_prod, orig_settings):
        _, p = cat_prod
        requests.put(f"{API}/admin/settings", headers=H, json={**orig_settings, "is_open": True, "min_order": 0})
        s = requests.patch(f"{API}/admin/products/{p['id']}/stock", headers=H, json={"in_stock": False})
        assert s.status_code == 200 and s.json()["in_stock"] is False
        r = self._order(p["id"], 1)
        requests.patch(f"{API}/admin/products/{p['id']}/stock", headers=H, json={"in_stock": True})
        assert r.status_code == 400

    def test_validation(self, cat_prod):
        _, p = cat_prod
        r = requests.post(f"{API}/orders", json={"items": [], "customer_name": "A", "phone": "1", "address": "x", "payment_method": "btc"})
        assert r.status_code == 422


# --- Upload, files, QR, shop
class TestMisc:
    def test_upload_and_get(self, H):
        png = requests.get(f"{API}/qr.png", params={"data": "x"}).content
        r = requests.post(f"{API}/admin/upload", headers=H, files={"file": ("TEST_img.png", io.BytesIO(png), "image/png")})
        assert r.status_code == 200, r.text
        g = requests.get(f"{BASE_URL}{r.json()['url']}")
        assert g.status_code == 200 and g.content[:4] == b"\x89PNG"

    def test_upload_non_image(self, H):
        r = requests.post(f"{API}/admin/upload", headers=H, files={"file": ("a.txt", io.BytesIO(b"hi"), "text/plain")})
        assert r.status_code == 400

    def test_qr(self):
        r = requests.get(f"{API}/qr.png", params={"data": f"{API}/shop"})
        assert r.status_code == 200 and r.headers["content-type"] == "image/png"

    def test_shop_html(self):
        r = requests.get(f"{API}/shop")
        assert r.status_code == 200 and "text/html" in r.headers["content-type"] and "<html" in r.text.lower()
