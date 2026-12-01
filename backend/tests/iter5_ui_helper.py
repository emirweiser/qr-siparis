# Helper for iter5 UI tests: create TEST_ barcode products + an order; cleanup by ids. usage: python iter5_ui_helper.py create | cleanup <oid> <pid...>
import json
import os
import sys
import uuid
import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
tok = requests.post(f"{API}/auth/login", json={"login": "çağandeniz", "password": "hamdier"}).json()["access_token"]
H = {"Authorization": f"Bearer {tok}"}
if sys.argv[1] == "create":
    cat = requests.get(f"{API}/categories").json()[0]["id"]
    s = uuid.uuid4().hex[:5]
    out = {"bc_a": f"7700{s}1", "bc_b": f"7700{s}2", "bc_c": f"7700{s}3"}
    for k, n, bc, v in [("a", "TEST_UI Barkod A", out["bc_a"], 10), ("b", "TEST_UI Barkod B", out["bc_b"], 20),
                        ("c", "TEST_UI Silinecek C", out["bc_c"], 20), ("d", "TEST_UI Silinecek D", None, 1)]:
        out[k] = requests.post(f"{API}/admin/products", headers=H, json={"name": n, "price": 300, "category_id": cat, "barcode": bc, "vat_rate": v}).json()["id"]
    o = requests.post(f"{API}/orders", json={"items": [{"product_id": out["a"], "qty": 2}, {"product_id": out["b"], "qty": 1}], "customer_name": "TEST_UI Paket",
                                             "phone": "05551112233", "address": "TEST Marina", "note": "", "payment_method": "cash", "terms_accepted": True}).json()
    out["order"] = o["id"]
    print(json.dumps(out))
elif sys.argv[1] == "cleanup":
    print("cancel", requests.patch(f"{API}/admin/orders/{sys.argv[2]}/status", headers=H, json={"status": "cancelled"}).status_code)
    for pid in sys.argv[3:]:
        print("delete", pid, requests.delete(f"{API}/admin/products/{pid}", headers=H).status_code)
