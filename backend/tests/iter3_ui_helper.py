# Helper for UI tests: create/cleanup TEST_ product with limited stock. usage: python iter3_ui_helper.py create|cleanup <pid> [order_ids...]
import os
import sys
import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
tok = requests.post(f"{API}/auth/login", json={"login": "çağandeniz", "password": "hamdier"}).json()["access_token"]
H = {"Authorization": f"Bearer {tok}"}
if sys.argv[1] == "create":
    cat = requests.get(f"{API}/categories").json()[0]["id"]
    p = requests.post(f"{API}/admin/products", headers=H, json={"name": "TEST_UI Stoklu Ürün", "price": 600, "category_id": cat, "stock_qty": 3, "description": "TEST"}).json()
    print(p["id"])
elif sys.argv[1] == "cleanup":
    for oid in sys.argv[3:]:
        print("cancel", oid, requests.patch(f"{API}/admin/orders/{oid}/status", headers=H, json={"status": "cancelled"}).status_code)
    print("delete", requests.delete(f"{API}/admin/products/{sys.argv[2]}", headers=H).status_code)
elif sys.argv[1] == "orders":
    for o in requests.get(f"{API}/admin/orders?limit=5", headers=H).json():
        print(o["id"], o["order_no"], o["customer_name"], o["status"])
