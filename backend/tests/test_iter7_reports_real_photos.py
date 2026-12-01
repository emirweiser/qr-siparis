# Iteration 7: date-range sales report, monthly profit email, real product photo lookup (Open Food Facts), photo refresh job, xlsx import w/ real photos
import io
import os
import random
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
USERNAME = "çağandeniz"
PW = "hamdier"
IST = timezone(timedelta(hours=3))


def fake_ip():
    return f"10.{random.randint(1, 250)}.{random.randint(1, 250)}.{random.randint(1, 250)}"


def today():
    return datetime.now(IST).date()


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
    state = {"cat": cats[0]["id"], "cat_name": cats[0]["name"], "products": [], "orders": [], "settings": settings}
    yield state
    for oid in state["orders"]:
        requests.patch(f"{API}/admin/orders/{oid}/status", headers=H, json={"status": "cancelled"})
    for pid in state["products"]:
        requests.delete(f"{API}/admin/products/{pid}", headers=H)


def report(H, s, e):
    return requests.get(f"{API}/admin/reports/sales", params={"start": s, "end": e}, headers=H)


# --- range sales report
class TestSalesReport:
    def test_auth_required(self):
        t = today().isoformat()
        assert report({}, t, t).status_code in (401, 403)

    def test_shape_week(self, H):
        t = today()
        r = report(H, (t - timedelta(days=6)).isoformat(), t.isoformat())
        assert r.status_code == 200, r.text
        d = r.json()
        for k in ["count", "revenue", "profit", "margin", "cash", "card", "avg", "vat", "days", "top_products", "categories"]:
            assert k in d, k
        assert len(d["days"]) == 7
        assert d["days"][0]["date"] == (t - timedelta(days=6)).isoformat() and d["days"][-1]["date"] == t.isoformat()
        assert round(d["cash"] + d["card"], 2) == d["revenue"]
        assert round(sum(x["revenue"] for x in d["days"]), 2) == d["revenue"]
        profits = [p["profit"] for p in d["top_products"]]
        assert profits == sorted(profits, reverse=True)

    def test_reversed_dates_swapped(self, H):
        t = today()
        a = report(H, t.isoformat(), (t - timedelta(days=3)).isoformat()).json()
        assert a["start"] == (t - timedelta(days=3)).isoformat() and a["end"] == t.isoformat() and len(a["days"]) == 4

    def test_too_long_range(self, H):
        r = report(H, "2024-01-01", "2025-06-01")
        assert r.status_code == 400 and "detail" in r.json()

    def test_366_ok(self, H):
        t = today()
        assert report(H, (t - timedelta(days=366)).isoformat(), t.isoformat()).status_code == 200

    def test_bad_format(self, H):
        r = report(H, "abc", "2025-01-01")
        assert r.status_code == 400, r.text
        r2 = report(H, "2025-13-45", "2025-01-01")
        assert r2.status_code == 400, r2.text

    def test_order_reflected_and_cancel_excluded(self, H, ctx):
        s = ctx["settings"]
        if not s.get("is_open", True):
            pytest.skip("shop closed")
        price = max(200, float(s.get("min_order") or 0) + 50)
        p = requests.post(f"{API}/admin/products", headers=H, json={
            "name": f"TEST_REP7_{uuid.uuid4().hex[:4]}", "price": price, "category_id": ctx["cat"],
            "in_stock": True, "cost_price": price - 70, "vat_rate": 20}).json()
        ctx["products"].append(p["id"])
        t = today().isoformat()
        before = report(H, t, t).json()
        r = requests.post(f"{API}/orders", headers={"X-Forwarded-For": fake_ip()}, json={
            "items": [{"product_id": p["id"], "qty": 2}], "customer_name": "TEST Rapor", "phone": "05551234567",
            "address": "TEST adres sokak 1", "payment_method": "card", "terms_accepted": True})
        assert r.status_code == 200, r.text
        o = r.json()
        ctx["orders"].append(o["id"])
        after = report(H, t, t).json()
        assert after["count"] == before["count"] + 1
        assert round(after["revenue"] - before["revenue"], 2) == round(o["total"], 2)
        assert round(after["card"] - before["card"], 2) == round(o["total"], 2)
        assert round(after["profit"] - before["profit"], 2) == 140
        tp = next((x for x in after["top_products"] if x["name"] == p["name"]), None)
        if len(after["top_products"]) < 15 or tp:
            assert tp and tp["qty"] == 2 and tp["profit"] == 140, after["top_products"]
        assert any(c["name"] == ctx["cat_name"] for c in after["categories"])
        requests.patch(f"{API}/admin/orders/{o['id']}/status", headers=H, json={"status": "cancelled"})
        after2 = report(H, t, t).json()
        assert after2["count"] == before["count"] and round(after2["revenue"], 2) == round(before["revenue"], 2)
        assert after2["cancelled"] == before.get("cancelled", 0) + 1


# --- monthly email (called once)
class TestMonthlyEmail:
    def test_send_monthly(self, H):
        r = requests.post(f"{API}/admin/report/monthly/send", headers=H)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["sent"] is True and "@" in d["to"], d

    def test_monthly_auth(self):
        assert requests.post(f"{API}/admin/report/monthly/send").status_code in (401, 403)


# --- real photo lookup
class TestFindPhoto:
    @pytest.mark.parametrize("name", ["Efes Pilsen 50cl", "Doritos Nacho"])
    def test_real_photo_found(self, H, name):
        r = requests.post(f"{API}/admin/find-photo", headers=H, json={"name": name}, timeout=60)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["url"].startswith("/api/files/") and d["path"]
        img = requests.get(f"{BASE_URL}{d['url']}")
        assert img.status_code == 200 and img.headers.get("content-type", "").startswith("image/") and len(img.content) > 2000

    def test_nonsense_404(self, H):
        r = requests.post(f"{API}/admin/find-photo", headers=H, json={"name": "qzxv wplmk trrqz"}, timeout=60)
        assert r.status_code == 404, r.text
        assert "bulunamadı" in r.json()["detail"]

    def test_validation(self, H):
        assert requests.post(f"{API}/admin/find-photo", headers=H, json={"name": "a"}).status_code == 422
        assert requests.post(f"{API}/admin/find-photo", json={"name": "Efes"}).status_code in (401, 403)


# --- xlsx import with real photo lookup (gen_images=1)
class TestImportRealPhoto:
    def test_xlsx_import_real_photo(self, H, ctx):
        from openpyxl import Workbook
        name = f"TEST Efes Pilsen 50cl"
        wb = Workbook()
        ws = wb.active
        ws.append(["Ürün Adı", "Stok", "Fiyat", "Kategori"])
        ws.append([name, 5, 95, ctx["cat_name"]])
        buf = io.BytesIO()
        wb.save(buf)
        r = requests.post(f"{API}/admin/import", headers=H, data={"gen_images": "1"},
                          files={"file": ("t.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")})
        assert r.status_code == 200, r.text
        jid = r.json()["id"]
        end, j = time.time() + 120, {}
        while time.time() < end:
            j = requests.get(f"{API}/admin/import/{jid}", headers=H).json()
            if j.get("status") == "done":
                break
            time.sleep(3)
        assert j.get("status") == "done", j
        items = requests.get(f"{API}/admin/products", headers=H).json()
        found = [i for i in items if i["name"] == name]
        ctx["products"] += [i["id"] for i in found]
        assert found, j
        print("import result:", j["results"], found[0].get("image_path"), found[0].get("image_source"))
        assert found[0].get("image_path") and found[0].get("image_source") == "web", (j["results"], found[0])


# --- refresh photos job (run once)
class TestRefreshPhotos:
    def test_refresh_job(self, H):
        r = requests.post(f"{API}/admin/products/refresh-photos", headers=H, timeout=30)
        if r.status_code == 400:
            pytest.skip(f"no products to refresh: {r.text}")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["status"] == "running" and d["total"] > 0
        end, j, prev = time.time() + 240, {}, -1
        while time.time() < end:
            j = requests.get(f"{API}/admin/import/{d['id']}", headers=H).json()
            if j.get("status") == "done":
                break
            time.sleep(5)
        print("refresh job:", j.get("status"), j.get("processed"), "/", j.get("total"),
              sum(1 for x in j.get("results", []) if x["action"] == "gerçek fotoğraf eklendi"), "found")
        assert j.get("status") == "done" and j["processed"] == j["total"], j
