# Iteration 4: Excel/CSV product import (POST /api/admin/import + GET /api/admin/import/{id})
import io
import os
import time
import pytest
import requests
import openpyxl

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
USERNAME = "çağandeniz"
PW = "hamdier"
NEW_CAT = "TEST_ImpCat"


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/auth/login", json={"login": USERNAME, "password": PW})
    if r.status_code != 200:
        pytest.skip("login failed")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def cleanup(H):
    state = {"products": set(), "categories": set()}
    yield state
    for pid in state["products"]:
        requests.delete(f"{API}/admin/products/{pid}", headers=H)
    for cid in state["categories"]:
        requests.delete(f"{API}/admin/categories/{cid}", headers=H)


def wait_job(H, jid, timeout=240):
    end = time.time() + timeout
    j = None
    while time.time() < end:
        j = requests.get(f"{API}/admin/import/{jid}", headers=H).json()
        if j.get("status") == "done":
            return j
        time.sleep(3)
    return j


def products_by_name(H, name):
    items = requests.get(f"{API}/admin/products", headers=H).json()
    return [p for p in items if p["name"].lower() == name.lower()]


def xlsx_bytes(rows):
    wb = openpyxl.Workbook()
    ws = wb.active
    for r in rows:
        ws.append(r)
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


# --- auth / validation ---
def test_import_no_auth_401():
    r = requests.post(f"{API}/admin/import", files={"file": ("a.csv", b"Urun Adi,Stok\nX,1\n", "text/csv")}, data={"gen_images": "0"})
    assert r.status_code == 401
    assert requests.get(f"{API}/admin/import/abc").status_code == 401


def test_import_bad_file_400(H):
    r = requests.post(f"{API}/admin/import", files={"file": ("bad.xlsx", b"not an excel file at all", "application/octet-stream")}, data={"gen_images": "0"}, headers=H)
    assert r.status_code == 400
    assert "detail" in r.json()


def test_import_empty_rows_400(H):
    r = requests.post(f"{API}/admin/import", files={"file": ("e.csv", "Ürün Adı,Stok\n".encode(), "text/csv")}, data={"gen_images": "0"}, headers=H)
    assert r.status_code == 400


def test_import_unknown_job_404(H):
    assert requests.get(f"{API}/admin/import/does-not-exist", headers=H).status_code == 404


# --- CSV import, gen_images=0: new products, estimated price, new category, update existing ---
def test_csv_import_create_update_category(H, cleanup):
    cats = requests.get(f"{API}/categories").json()
    existing = requests.post(f"{API}/admin/products", headers=H, json={
        "name": "TEST_Import Existing", "price": 600, "category_id": cats[0]["id"], "in_stock": True, "stock_qty": 1}).json()
    cleanup["products"].add(existing["id"])

    csv = ("Ürün Adı;Stok;Fiyat;Kategori\n"
           "TEST_Import Alpha Sigara;5;123,50;TEST_ImpCat\n"
           "TEST_Import Beta Bira;0;;TEST_ImpCat\n"
           "test_import existing;9;;\n")
    r = requests.post(f"{API}/admin/import", files={"file": ("p.csv", csv.encode(), "text/csv")}, data={"gen_images": "0"}, headers=H)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "running" and d["total"] == 3 and d["id"]
    j = wait_job(H, d["id"], timeout=120)
    assert j["status"] == "done", j
    assert j["processed"] == 3
    print("RESULTS", j["results"])

    all_cats = requests.get(f"{API}/categories").json()
    newcats = [c for c in all_cats if c["name"] == NEW_CAT]
    for c in newcats:
        cleanup["categories"].add(c["id"])

    a = products_by_name(H, "TEST_Import Alpha Sigara")
    b = products_by_name(H, "TEST_Import Beta Bira")
    e = products_by_name(H, "TEST_Import Existing")
    for p in a + b:
        cleanup["products"].add(p["id"])

    assert len(a) == 1 and len(b) == 1
    assert a[0]["stock_qty"] == 5 and a[0]["in_stock"] is True and a[0]["price"] == 123.5
    assert a[0].get("price_estimated") is False
    assert b[0]["stock_qty"] == 0 and b[0]["in_stock"] is False
    assert b[0]["price"] > 1 and b[0].get("price_estimated") is True, b[0]
    assert a[0]["image_path"] is None
    # existing updated, not duplicated, price kept
    assert len(e) == 1, e
    assert e[0]["stock_qty"] == 9 and e[0]["price"] == 600
    # new category created once and assigned
    assert len(newcats) == 1, f"duplicate categories created: {newcats}"
    assert a[0]["category_id"] == newcats[0]["id"] and b[0]["category_id"] == newcats[0]["id"]


# --- XLSX import with AI image generation (single row, credits) ---
def test_xlsx_import_with_ai_image(H, cleanup):
    name = "TEST Coca-Cola 330ml Kutu"
    data = xlsx_bytes([["Ürün Adı", "Stok"], [name, 12]])
    r = requests.post(f"{API}/admin/import", files={"file": ("p.xlsx", data, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
                      data={"gen_images": "1"}, headers=H)
    assert r.status_code == 200, r.text
    j = wait_job(H, r.json()["id"], timeout=240)
    assert j["status"] == "done", j
    print("RESULTS", j["results"])
    p = products_by_name(H, name)
    for x in p:
        cleanup["products"].add(x["id"])
    assert len(p) == 1
    p = p[0]
    print("PRODUCT", {k: p.get(k) for k in ("price", "category_id", "description", "image_url", "stock_qty")})
    assert p["stock_qty"] == 12 and p["price"] > 1 and p["category_id"]
    assert p["image_url"], "image not generated"
    img = requests.get(f"{BASE_URL}{p['image_url']}")
    assert img.status_code == 200 and img.headers.get("content-type", "").startswith("image/")
    open("/tmp/import_gen.jpg", "wb").write(img.content)
