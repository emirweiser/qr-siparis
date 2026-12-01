# Iteration 5: product barcode + KDV, by-barcode lookup, bulk-delete, order VAT snapshot, packing scan, Excel Barkod/KDV import
import io
import os
import time
import uuid
import pytest
import requests
import openpyxl

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
USERNAME = "çağandeniz"
PW = "hamdier"
SFX = uuid.uuid4().hex[:6]
BC1 = f"869{SFX}001"
BC2 = f"869{SFX}002"


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/auth/login", json={"login": USERNAME, "password": PW})
    if r.status_code != 200:
        pytest.skip("login failed")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx(H):
    cats = requests.get(f"{API}/categories").json()
    state = {"cat": cats[0]["id"], "products": [], "orders": []}
    yield state
    for oid in state["orders"]:
        requests.patch(f"{API}/admin/orders/{oid}/status", headers=H, json={"status": "cancelled"})
    for pid in state["products"]:
        requests.delete(f"{API}/admin/products/{pid}", headers=H)


def mk(H, ctx, **kw):
    body = {"name": f"TEST_BC_{uuid.uuid4().hex[:5]}", "price": 300, "category_id": ctx["cat"], **kw}
    r = requests.post(f"{API}/admin/products", headers=H, json=body)
    if r.status_code == 200:
        ctx["products"].append(r.json()["id"])
    return r


# --- product barcode / vat
class TestProductBarcodeVat:
    def test_create_with_barcode_vat(self, H, ctx):
        r = mk(H, ctx, barcode=f" {BC1} ", vat_rate=10)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["barcode"] == BC1 and d["vat_rate"] == 10
        ctx["p1"] = d

    @pytest.mark.parametrize("v", [5, 18, 100, -1])
    def test_invalid_vat(self, H, ctx, v):
        assert mk(H, ctx, vat_rate=v).status_code == 400

    def test_duplicate_barcode_create(self, H, ctx):
        assert mk(H, ctx, barcode=BC1).status_code == 400

    def test_update_barcode_vat_and_dup(self, H, ctx):
        p2 = mk(H, ctx, barcode=BC2, vat_rate=1).json()
        ctx["p2"] = p2
        # dup on update
        r = requests.put(f"{API}/admin/products/{p2['id']}", headers=H, json={"name": p2["name"], "price": 300, "category_id": ctx["cat"], "barcode": BC1, "vat_rate": 1})
        assert r.status_code == 400
        # same own barcode ok, vat change
        r = requests.put(f"{API}/admin/products/{p2['id']}", headers=H, json={"name": p2["name"], "price": 300, "category_id": ctx["cat"], "barcode": BC2, "vat_rate": 20})
        assert r.status_code == 200 and r.json()["vat_rate"] == 20 and r.json()["barcode"] == BC2

    def test_by_barcode(self, H, ctx):
        r = requests.get(f"{API}/admin/products/by-barcode/{BC1}", headers=H)
        assert r.status_code == 200 and r.json()["id"] == ctx["p1"]["id"]
        assert requests.get(f"{API}/admin/products/by-barcode/000NOPE{SFX}", headers=H).status_code == 404
        assert requests.get(f"{API}/admin/products/by-barcode/{BC1}").status_code == 401

    def test_public_hides_barcode(self, ctx):
        items = requests.get(f"{API}/products").json()
        mine = [p for p in items if p["id"] == ctx["p1"]["id"]]
        assert mine and "barcode" not in mine[0] and mine[0]["vat_rate"] == 10
        assert all("barcode" not in p for p in items)


# --- order vat + packing scan
class TestOrderPacking:
    def test_order_vat_and_scan(self, H, ctx):
        p1, p2 = ctx["p1"], ctx["p2"]  # p1 vat10, p2 vat20, both 300 TL
        r = requests.post(f"{API}/orders", json={"items": [{"product_id": p1["id"], "qty": 2}, {"product_id": p2["id"], "qty": 1}],
                                                  "customer_name": "TEST_Paket", "phone": "05551112233", "address": "TEST Marina C 1",
                                                  "note": "", "payment_method": "cash", "terms_accepted": True})
        assert r.status_code == 200, r.text
        o = r.json()
        ctx["orders"].append(o["id"])
        o = requests.get(f"{API}/admin/orders/{o['id']}", headers=H).json()  # POST returns minimal payload
        exp = round(600 * 10 / 110 + 300 * 20 / 120, 2)
        assert abs(o["vat_total"] - exp) < 0.02, (o["vat_total"], exp)
        it = {i["product_id"]: i for i in o["items"]}
        assert it[p1["id"]]["barcode"] == BC1 and it[p1["id"]]["vat_rate"] == 10 and it[p1["id"]]["packed"] == 0
        oid = o["id"]
        u = f"{API}/admin/orders/{oid}/scan"
        r = requests.post(u, headers=H, json={"code": BC1}).json()
        assert r["packed"] == 1 and r["qty"] == 2 and r["complete"] is False
        r = requests.post(u, headers=H, json={"code": BC1}).json()
        assert r["packed"] == 2 and r["complete"] is False
        over = requests.post(u, headers=H, json={"code": BC1})
        assert over.status_code == 400
        assert requests.post(u, headers=H, json={"code": f"999{SFX}"}).status_code == 404
        # manual adjust
        r = requests.post(u, headers=H, json={"product_id": p1["id"], "delta": -1}).json()
        assert r["packed"] == 1
        r = requests.post(u, headers=H, json={"product_id": p1["id"], "delta": 1}).json()
        assert r["packed"] == 2
        r = requests.post(u, headers=H, json={"code": BC2}).json()
        assert r["complete"] is True
        d = requests.get(f"{API}/admin/orders/{oid}", headers=H).json()
        assert all(i["packed"] == i["qty"] for i in d["items"])
        assert requests.post(u, json={"code": BC2}).status_code == 401
        assert requests.post(f"{API}/admin/orders/nope-{SFX}/scan", headers=H, json={"code": BC2}).status_code == 404
        assert requests.post(u, headers=H, json={"product_id": p1["id"], "delta": 2}).status_code == 422
        st = requests.patch(f"{API}/admin/orders/{oid}/status", headers=H, json={"status": "on_the_way"}).json()
        assert st["status"] == "on_the_way"


# --- bulk delete
class TestBulkDelete:
    def test_bulk_delete(self, H, ctx):
        a = mk(H, ctx).json()
        b = mk(H, ctx).json()
        r = requests.post(f"{API}/admin/products/bulk-delete", headers=H, json={"ids": [a["id"], b["id"]]})
        assert r.status_code == 200 and r.json()["deleted"] == 2
        ids = {p["id"] for p in requests.get(f"{API}/admin/products", headers=H).json()}
        assert a["id"] not in ids and b["id"] not in ids
        assert requests.post(f"{API}/admin/products/bulk-delete", headers=H, json={"ids": []}).status_code == 422
        assert requests.post(f"{API}/admin/products/bulk-delete", json={"ids": [a["id"]]}).status_code == 401


# --- Excel import Barkod/KDV
def xlsx(rows):
    wb = openpyxl.Workbook()
    ws = wb.active
    for r in rows:
        ws.append(r)
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


def wait_job(H, jid, timeout=120):
    end = time.time() + timeout
    j = None
    while time.time() < end:
        j = requests.get(f"{API}/admin/import/{jid}", headers=H).json()
        if j.get("status") == "done":
            return j
        time.sleep(2)
    return j


class TestImportBarcodeVat:
    def test_import(self, H, ctx):
        bc3 = f"869{SFX}003"
        cat_name = next(c["name"] for c in requests.get(f"{API}/categories").json() if c["id"] == ctx["cat"])
        new_name = f"TEST_Imp_{SFX}"
        rows = [["Ürün Adı", "Fiyat", "Kategori", "Barkod", "KDV"],
                [new_name, 120, cat_name, bc3, 0.2],
                ["TEST_RenamedByBarcode", 333, cat_name, BC2, 10],
                [ctx["p1"]["name"], 444, cat_name, None, 20]]
        r = requests.post(f"{API}/admin/import", headers=H, files={"file": ("t.xlsx", xlsx(rows), "application/octet-stream")}, data={"gen_images": "0"})
        assert r.status_code == 200, r.text
        jid = r.json().get("job_id") or r.json().get("id")
        j = wait_job(H, jid)
        print(j)
        assert j and j["status"] == "done"
        n = requests.get(f"{API}/admin/products/by-barcode/{bc3}", headers=H)
        assert n.status_code == 200, "new product with barcode not created"
        np = n.json()
        ctx["products"].append(np["id"])
        assert np["vat_rate"] == 20 and np["name"] == new_name
        p2 = requests.get(f"{API}/admin/products/by-barcode/{BC2}", headers=H).json()
        assert p2["id"] == ctx["p2"]["id"] and p2["price"] == 333 and p2["vat_rate"] == 10
        p1 = requests.get(f"{API}/admin/products/by-barcode/{BC1}", headers=H).json()
        assert p1["price"] == 444 and p1["vat_rate"] == 20
