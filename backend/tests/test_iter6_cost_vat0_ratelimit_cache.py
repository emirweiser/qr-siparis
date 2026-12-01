# Iteration 6: cost_price (admin-only), KDV %0, Excel Alış Fiyatı import, profit stats, rate limits, public cache invalidation, concurrency
import os
import random
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
USERNAME = "çağandeniz"
PW = "hamdier"


def fake_ip():
    return f"10.{random.randint(1, 250)}.{random.randint(1, 250)}.{random.randint(1, 250)}"


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/auth/login", json={"login": USERNAME, "password": PW}, headers={"X-Forwarded-For": fake_ip()})
    if r.status_code != 200:
        pytest.skip(f"login failed {r.status_code} {r.text}")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx(H):
    cats = requests.get(f"{API}/categories").json()
    settings = requests.get(f"{API}/settings").json()
    state = {"cat": cats[0]["id"], "products": [], "orders": [], "settings": settings}
    yield state
    for oid in state["orders"]:
        requests.patch(f"{API}/admin/orders/{oid}/status", headers=H, json={"status": "cancelled"})
    for pid in state["products"]:
        requests.delete(f"{API}/admin/products/{pid}", headers=H)


def mk(H, ctx, **kw):
    body = {"name": f"TEST_C6_{uuid.uuid4().hex[:5]}", "price": 200, "category_id": ctx["cat"], **kw}
    r = requests.post(f"{API}/admin/products", headers=H, json=body)
    if r.status_code == 200:
        ctx["products"].append(r.json()["id"])
    return r


# --- cost_price admin-only + KDV 0
class TestCostPriceVat0:
    def test_create_with_cost_vat0(self, H, ctx):
        r = mk(H, ctx, cost_price=120.5, vat_rate=0)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["cost_price"] == 120.5 and d["vat_rate"] == 0
        ctx["p"] = d

    def test_admin_list_has_cost(self, H, ctx):
        items = requests.get(f"{API}/admin/products", headers=H).json()
        p = next(i for i in items if i["id"] == ctx["p"]["id"])
        assert p["cost_price"] == 120.5 and p["vat_rate"] == 0

    def test_public_products_hide_cost(self, ctx):
        items = requests.get(f"{API}/products").json()
        p = next(i for i in items if i["id"] == ctx["p"]["id"])
        assert "cost_price" not in p and p["vat_rate"] == 0
        assert all("cost_price" not in i for i in items)

    def test_update_cost_and_cache_invalidation(self, H, ctx):
        pid = ctx["p"]["id"]
        requests.get(f"{API}/products")  # prime cache
        body = {"name": ctx["p"]["name"], "price": 250, "category_id": ctx["cat"], "cost_price": 150, "vat_rate": 0}
        r = requests.put(f"{API}/admin/products/{pid}", headers=H, json=body)
        assert r.status_code == 200 and r.json()["cost_price"] == 150
        pub = next(i for i in requests.get(f"{API}/products").json() if i["id"] == pid)
        assert pub["price"] == 250, "public cache not invalidated after admin write"
        adm = next(i for i in requests.get(f"{API}/admin/products", headers=H).json() if i["id"] == pid)
        assert adm["cost_price"] == 150

    def test_negative_cost_rejected(self, H, ctx):
        assert mk(H, ctx, cost_price=-1).status_code == 422

    def test_settings_cache_invalidation_category(self, H, ctx):
        requests.get(f"{API}/categories")
        name = f"TEST_CAT_{uuid.uuid4().hex[:4]}"
        r = requests.post(f"{API}/admin/categories", headers=H, json={"name": name})
        assert r.status_code == 200, r.text
        cid = r.json()["id"]
        try:
            assert any(c["id"] == cid for c in requests.get(f"{API}/categories").json())
        finally:
            requests.delete(f"{API}/admin/categories/{cid}", headers=H)


# --- order snapshot hides cost publicly + profit stats
class TestOrderProfit:
    def test_order_and_profit(self, H, ctx):
        s = ctx["settings"]
        if not s.get("is_open", True):
            pytest.skip("shop closed")
        price = max(200, float(s.get("min_order") or 0) + 50)
        p = mk(H, ctx, price=price, cost_price=price - 80, vat_rate=0).json()
        before = requests.get(f"{API}/admin/orders/stats", headers=H).json()
        assert "today_profit" in before and "today_margin" in before
        r = requests.post(f"{API}/orders", headers={"X-Forwarded-For": fake_ip()}, json={
            "items": [{"product_id": p["id"], "qty": 2}], "customer_name": "TEST Kar", "phone": "05551234567",
            "address": "TEST adres sokak 1", "payment_method": "cash", "terms_accepted": True})
        assert r.status_code == 200, r.text
        o = r.json()
        ctx["orders"].append(o["id"])
        after = requests.get(f"{API}/admin/orders/stats", headers=H).json()
        assert round(after["today_profit"] - before["today_profit"], 2) == 160, (before, after)
        assert after["today_margin"] is not None
        # public status / track should not expose cost
        st = requests.get(f"{API}/orders/{o['id']}/status").json()
        assert all("cost_price" not in i for i in st["items"]), st
        tr = requests.get(f"{API}/orders/track", params={"order_no": o["order_no"], "phone": "4567"}, headers={"X-Forwarded-For": fake_ip()})
        assert tr.status_code == 200 and all("cost_price" not in i for i in tr.json()["items"])
        # admin order has cost snapshot + vat 0
        ad = requests.get(f"{API}/admin/orders/{o['id']}", headers=H).json()
        assert ad["items"][0]["cost_price"] == price - 80 and ad["items"][0]["vat_rate"] == 0
        assert ad["vat_total"] == 0
        # cancel -> profit removed
        requests.patch(f"{API}/admin/orders/{o['id']}/status", headers=H, json={"status": "cancelled"})
        after2 = requests.get(f"{API}/admin/orders/stats", headers=H).json()
        assert round(after["today_profit"] - after2["today_profit"], 2) == 160


# --- Excel/CSV import with Alış Fiyatı + KDV 0
class TestImportCost:
    def test_csv_import_cost_vat0(self, H, ctx):
        n1, n2 = f"TEST_IMP6_{uuid.uuid4().hex[:4]}", f"TEST_IMP6_{uuid.uuid4().hex[:4]}"
        cats = requests.get(f"{API}/categories").json()
        csv = f"Ürün Adı;Stok;Fiyat;Kategori;KDV;Alış Fiyatı\n{n1};5;300;{cats[0]['name']};0;180,5\n{n2};3;100;{cats[0]['name']};%0;\n"
        r = requests.post(f"{API}/admin/import", files={"file": ("c.csv", csv.encode(), "text/csv")}, data={"gen_images": "0"}, headers=H)
        assert r.status_code == 200, r.text
        jid = r.json().get("job_id") or r.json().get("id")
        end = time.time() + 60
        while time.time() < end:
            j = requests.get(f"{API}/admin/import/{jid}", headers=H).json()
            if j.get("status") == "done":
                break
            time.sleep(2)
        items = requests.get(f"{API}/admin/products", headers=H).json()
        a = [i for i in items if i["name"] == n1]
        b = [i for i in items if i["name"] == n2]
        ctx["products"] += [i["id"] for i in a + b]
        assert a and b, j
        assert a[0]["cost_price"] == 180.5 and a[0]["vat_rate"] == 0, a[0]
        assert b[0]["vat_rate"] == 0 and b[0].get("cost_price") is None, b[0]


# --- rate limits
class TestRateLimits:
    def test_login_rate_limit(self):
        ip = fake_ip()
        codes = [requests.post(f"{API}/auth/login", json={"login": "TEST_nouser", "password": "x"}, headers={"X-Forwarded-For": ip}).status_code for _ in range(11)]
        assert codes[:10].count(429) == 0, codes
        r = requests.post(f"{API}/auth/login", json={"login": "TEST_nouser", "password": "x"}, headers={"X-Forwarded-For": ip})
        assert codes[10] == 429 and r.status_code == 429, codes
        assert "Çok fazla" in r.json()["detail"]

    def test_order_rate_limit(self, ctx):
        ip = fake_ip()
        body = {"items": [{"product_id": "nope", "qty": 1}], "customer_name": "TEST RL", "phone": "05550000000",
                "address": "TEST adres 123", "payment_method": "cash", "terms_accepted": False}
        codes = [requests.post(f"{API}/orders", json=body, headers={"X-Forwarded-For": ip}).status_code for _ in range(7)]
        assert 429 not in codes[:6] and codes[6] == 429, codes


# --- concurrency: 60 simultaneous GETs
class TestConcurrency:
    def test_60_concurrent(self):
        urls = [f"{API}/products", f"{API}/categories", f"{API}/settings"] * 20
        t = time.time()
        with ThreadPoolExecutor(60) as ex:
            codes = list(ex.map(lambda u: requests.get(u, timeout=30).status_code, urls))
        print(f"60 concurrent GETs in {time.time() - t:.2f}s")
        assert codes.count(200) == 60, codes

    def test_404_json(self):
        r = requests.get(f"{API}/orders/does-not-exist/status")
        assert r.status_code == 404 and "detail" in r.json()
