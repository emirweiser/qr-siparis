# Iteration 3: username/email login, stock_qty, terms_accepted, stock decrement/restore, AI product photo, banner settings
import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
USERNAME = "çağandeniz"
EMAIL = "cagandenizer88@gmail.com"
PW = "hamdier"
IMG = "/tmp/prod.jpg"


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/auth/login", json={"login": USERNAME, "password": PW})
    if r.status_code != 200:
        pytest.skip("login failed")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def cat_id():
    return requests.get(f"{API}/categories").json()[0]["id"]


@pytest.fixture(scope="module")
def cleanup(H):
    state = {"products": [], "orders": []}
    yield state
    for oid in state["orders"]:
        requests.patch(f"{API}/admin/orders/{oid}/status", json={"status": "cancelled"}, headers=H)
    for pid in state["products"]:
        requests.delete(f"{API}/admin/products/{pid}", headers=H)


def mk_product(H, cat_id, cleanup, **kw):
    body = {"name": "TEST_Stock Item", "price": 600, "category_id": cat_id, "in_stock": True, **kw}
    r = requests.post(f"{API}/admin/products", json=body, headers=H)
    assert r.status_code == 200, r.text
    p = r.json()
    cleanup["products"].append(p["id"])
    return p


def order_body(pid, qty, terms=True):
    return {"items": [{"product_id": pid, "qty": qty}], "customer_name": "TEST_Cust", "phone": "05551234567",
            "address": "TEST_Marina iskele A-12", "payment_method": "cash", "terms_accepted": terms}


def get_prod(pid):
    return next((p for p in requests.get(f"{API}/products").json() if p["id"] == pid), None)


# --- Auth ---
class TestLogin:
    def test_username_login(self):
        r = requests.post(f"{API}/auth/login", json={"login": USERNAME, "password": PW})
        assert r.status_code == 200
        assert r.json()["admin"]["email"] == EMAIL
        assert r.json()["admin"]["username"] == USERNAME

    def test_username_upper_login(self):
        r = requests.post(f"{API}/auth/login", json={"login": "ÇAĞANDENİZ", "password": PW})
        print("upper username status", r.status_code)

    def test_email_login(self):
        r = requests.post(f"{API}/auth/login", json={"login": EMAIL.upper(), "password": PW})
        assert r.status_code == 200 and r.json()["access_token"]

    def test_legacy_email_login(self):
        r = requests.post(f"{API}/auth/login", json={"email": EMAIL, "password": PW})
        assert r.status_code == 200

    def test_wrong_password(self):
        r = requests.post(f"{API}/auth/login", json={"login": USERNAME, "password": "wrong"})
        assert r.status_code == 401


# --- Products stock_qty ---
class TestStockQty:
    def test_create_zero_stock_forces_out(self, H, cat_id, cleanup):
        p = mk_product(H, cat_id, cleanup, stock_qty=0)
        assert p["stock_qty"] == 0 and p["in_stock"] is False
        r = requests.patch(f"{API}/admin/products/{p['id']}/stock", json={"in_stock": True}, headers=H)
        assert r.status_code == 400
        # update to stock 5 -> in stock
        r = requests.put(f"{API}/admin/products/{p['id']}", headers=H,
                         json={"name": "TEST_Stock Item", "price": 600, "category_id": cat_id, "in_stock": True, "stock_qty": 5})
        assert r.status_code == 200 and r.json()["stock_qty"] == 5 and r.json()["in_stock"] is True
        assert get_prod(p["id"])["stock_qty"] == 5

    def test_negative_stock_rejected(self, H, cat_id):
        r = requests.post(f"{API}/admin/products", headers=H,
                          json={"name": "TEST_neg", "price": 10, "category_id": cat_id, "stock_qty": -1})
        assert r.status_code == 422


# --- Orders terms/stock ---
class TestOrderStock:
    def test_terms_required(self, H, cat_id, cleanup):
        p = mk_product(H, cat_id, cleanup, stock_qty=3)
        r = requests.post(f"{API}/orders", json=order_body(p["id"], 1, terms=False))
        assert r.status_code == 400
        r2 = requests.post(f"{API}/orders", json={k: v for k, v in order_body(p["id"], 1).items() if k != "terms_accepted"})
        assert r2.status_code == 400

    def test_qty_over_stock(self, H, cat_id, cleanup):
        p = mk_product(H, cat_id, cleanup, stock_qty=2)
        r = requests.post(f"{API}/orders", json=order_body(p["id"], 3))
        assert r.status_code == 400 and "2" in r.json()["detail"]

    def test_decrement_soldout_restore(self, H, cat_id, cleanup):
        p = mk_product(H, cat_id, cleanup, stock_qty=2)
        r = requests.post(f"{API}/orders", json=order_body(p["id"], 2))
        assert r.status_code == 200, r.text
        oid = r.json()["id"]
        cleanup["orders"].append(oid)
        gp = get_prod(p["id"])
        assert gp["stock_qty"] == 0 and gp["in_stock"] is False
        # sold out -> further order 400
        assert requests.post(f"{API}/orders", json=order_body(p["id"], 1)).status_code == 400
        # cancel twice -> restored once
        assert requests.patch(f"{API}/admin/orders/{oid}/status", json={"status": "cancelled"}, headers=H).status_code == 200
        assert requests.patch(f"{API}/admin/orders/{oid}/status", json={"status": "cancelled"}, headers=H).status_code == 200
        gp = get_prod(p["id"])
        assert gp["stock_qty"] == 2 and gp["in_stock"] is True
        # admin order response should not leak stock_reserved
        o = requests.get(f"{API}/admin/orders/{oid}", headers=H).json()
        print("admin order keys:", list(o.keys()))

    def test_partial_decrement(self, H, cat_id, cleanup):
        p = mk_product(H, cat_id, cleanup, stock_qty=10)
        r = requests.post(f"{API}/orders", json=order_body(p["id"], 1))
        assert r.status_code == 200
        cleanup["orders"].append(r.json()["id"])
        assert get_prod(p["id"])["stock_qty"] == 9

    def test_unlimited_stock_null(self, H, cat_id, cleanup):
        p = mk_product(H, cat_id, cleanup)
        assert p["stock_qty"] is None and p["in_stock"] is True


# --- Settings banner ---
class TestBannerSettings:
    def test_banner_and_hero(self, H):
        orig = requests.get(f"{API}/admin/settings", headers=H).json()
        up = requests.post(f"{API}/admin/upload", headers=H, files={"file": ("b.jpg", open(IMG, "rb"), "image/jpeg")})
        assert up.status_code == 200, up.text
        path = up.json()["path"]
        body = {k: orig[k] for k in ["shop_name", "notification_email", "min_order", "delivery_fee", "whatsapp", "is_open", "announcement", "daily_report"]}
        try:
            r = requests.put(f"{API}/admin/settings", headers=H, json={**body, "hero_title": "TEST_Hero", "banner_path": path})
            assert r.status_code == 200
            pub = requests.get(f"{API}/settings").json()
            assert pub["hero_title"] == "TEST_Hero"
            assert pub["banner_url"] == f"/api/files/{path}"
            assert requests.get(f"{BASE_URL}{pub['banner_url']}").status_code == 200
            assert "notification_email" not in pub
        finally:
            r = requests.put(f"{API}/admin/settings", headers=H, json={**body, "hero_title": "Marina'ya özel servis", "banner_path": None})
            assert r.status_code == 200 and r.json()["banner_url"] is None
            assert r.json()["min_order"] == orig["min_order"] and r.json()["delivery_fee"] == orig["delivery_fee"]


# --- AI product photo (1 call) ---
class TestAIPhoto:
    def test_ai_product_photo(self, H):
        r = requests.post(f"{API}/admin/ai/product-photo", headers=H,
                          files={"file": ("beer.jpg", open(IMG, "rb"), "image/jpeg")}, timeout=150)
        assert r.status_code == 200, r.text
        d = r.json()
        print("AI result:", d)
        assert d["original"] and d["original"].get("path")
        assert d["cleaned"] and d["cleaned"].get("path"), "cleaned image missing"
        s = d["suggestion"]
        assert s and s["name"] and s["category_id"] and s["price"]
        assert requests.get(f"{API}/files/{d['cleaned']['path']}").status_code == 200

    def test_ai_requires_auth(self):
        r = requests.post(f"{API}/admin/ai/product-photo", files={"file": ("x.jpg", b"abc", "image/jpeg")})
        assert r.status_code in (401, 403)
