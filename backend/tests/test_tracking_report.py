# Iteration 2: order tracking (track by no+phone, public status), daily report send, daily_report setting
import os
from datetime import datetime
from zoneinfo import ZoneInfo
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
ADMIN_EMAIL = "cagandenizer88@gmail.com"
ADMIN_PW = "TuzlaMarina2026!"
PII = ("phone", "address", "customer_name", "note", "_id")
CREATED = []


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PW})
    if r.status_code != 200:
        pytest.skip("login failed")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def setup(H):
    s = requests.get(f"{API}/admin/settings", headers=H).json()
    requests.put(f"{API}/admin/settings", headers=H, json={**s, "is_open": True, "min_order": 0, "delivery_fee": 0})
    prods = [p for p in requests.get(f"{API}/products").json() if p.get("in_stock", True)]
    assert len(prods) >= 2
    yield prods
    for oid in CREATED:
        requests.patch(f"{API}/admin/orders/{oid}/status", headers=H, json={"status": "cancelled"})
    requests.put(f"{API}/admin/settings", headers=H, json={**s, "is_open": True, "min_order": 0, "delivery_fee": 0,
                                                            "whatsapp": "", "notification_email": ADMIN_EMAIL, "daily_report": True})


def make_order(pid, qty=1, pay="cash", phone="0532 111 22 33"):
    r = requests.post(f"{API}/orders", json={"items": [{"product_id": pid, "qty": qty}], "customer_name": "TEST_Track",
                                            "phone": phone, "address": "TEST_ iskele A-12", "payment_method": pay})
    assert r.status_code == 200, r.text
    CREATED.append(r.json()["id"])
    return r.json()


# --- Tracking
class TestTracking:
    def test_track_ok_last4(self, setup):
        o = make_order(setup[0]["id"], 2)
        for ph in ("2233", "05321112233", "+90 532 111 22 33"):
            r = requests.get(f"{API}/orders/track", params={"order_no": o["order_no"], "phone": ph})
            assert r.status_code == 200, (ph, r.text)
            d = r.json()
            assert d["id"] == o["id"] and d["status"] == "new" and d["total"] == o["total"]
            assert not any(k in d for k in PII)
            assert d["items"][0]["qty"] == 2 and d["payment_method"] == "cash" and d["created_at"]

    def test_track_wrong_phone_404(self, setup):
        o = make_order(setup[0]["id"])
        r = requests.get(f"{API}/orders/track", params={"order_no": o["order_no"], "phone": "9999"})
        assert r.status_code == 404 and isinstance(r.json()["detail"], str)

    def test_track_wrong_no_404(self):
        r = requests.get(f"{API}/orders/track", params={"order_no": 99999999, "phone": "2233"})
        assert r.status_code == 404

    def test_track_validation(self):
        assert requests.get(f"{API}/orders/track", params={"order_no": 1001, "phone": "12"}).status_code == 422
        assert requests.get(f"{API}/orders/track", params={"phone": "2233"}).status_code == 422
        # 4+ chars but <4 digits
        assert requests.get(f"{API}/orders/track", params={"order_no": 1001, "phone": "ab-1"}).status_code == 404

    def test_status_by_id(self, H, setup):
        o = make_order(setup[1]["id"], 1, "card")
        requests.patch(f"{API}/admin/orders/{o['id']}/status", headers=H, json={"status": "on_the_way"})
        r = requests.get(f"{API}/orders/{o['id']}/status")
        assert r.status_code == 200
        d = r.json()
        for k in ("items", "total", "status", "payment_method", "created_at", "order_no"):
            assert k in d
        assert d["status"] == "on_the_way" and d["payment_method"] == "card"
        assert not any(k in d for k in PII)

    def test_status_404(self):
        assert requests.get(f"{API}/orders/nonexistent-id/status").status_code == 404


# --- Settings daily_report
class TestDailyReportSetting:
    def test_toggle_persist(self, H, setup):
        s = requests.get(f"{API}/admin/settings", headers=H).json()
        assert "daily_report" in s
        r = requests.put(f"{API}/admin/settings", headers=H, json={**s, "daily_report": False})
        assert r.status_code == 200
        assert requests.get(f"{API}/admin/settings", headers=H).json()["daily_report"] is False
        requests.put(f"{API}/admin/settings", headers=H, json={**s, "daily_report": True})
        assert requests.get(f"{API}/admin/settings", headers=H).json()["daily_report"] is True


# --- Report send (single real email)
class TestReport:
    def test_requires_auth(self):
        assert requests.post(f"{API}/admin/report/send").status_code == 401

    def test_send_report(self, H, setup):
        p1, p2 = setup[0], setup[1]
        make_order(p1["id"], 5, "cash")
        make_order(p2["id"], 1, "card")
        c = make_order(p2["id"], 40, "cash")
        requests.patch(f"{API}/admin/orders/{c['id']}/status", headers=H, json={"status": "cancelled"})
        r = requests.post(f"{API}/admin/report/send", headers=H)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["sent"] is True and d["to"] == ADMIN_EMAIL
        # cross-check against today's orders
        start = datetime.now(ZoneInfo("Europe/Istanbul")).replace(hour=0, minute=0, second=0, microsecond=0)
        allo = requests.get(f"{API}/admin/orders", headers=H, params={"limit": 500}).json()
        today = [o for o in allo if datetime.fromisoformat(o["created_at"]) >= start]
        valid = [o for o in today if o["status"] != "cancelled"]
        assert d["count"] == len(valid)
        assert d["cancelled"] == len(today) - len(valid) and d["cancelled"] >= 1
        assert abs(d["revenue"] - round(sum(o["total"] for o in valid), 2)) < 0.01
        assert abs(d["cash"] + d["card"] - d["revenue"]) < 0.01
        assert abs(d["avg"] - round(d["revenue"] / d["count"], 2)) < 0.01
        assert len(d["top"]) <= 5
        qtys = [t["qty"] for t in d["top"]]
        assert qtys == sorted(qtys, reverse=True)
        # cancelled 40 qty must not inflate p2 top entry
        p2_top = next((t for t in d["top"] if t["name"] == p2["name"]), None)
        if p2_top:
            exp = sum(i["qty"] for o in valid for i in o["items"] if i["name"] == p2["name"])
            assert p2_top["qty"] == exp
