import asyncio
import io
import logging
import os
import re
import uuid
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path
from typing import List, Literal, Optional
from zoneinfo import ZoneInfo

import bcrypt
import httpx
import jwt
import qrcode
import requests
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import HTMLResponse, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING, IndexModel, ReturnDocument
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]

JWT_SECRET = os.environ["JWT_SECRET"]
ADMIN_EMAIL = os.environ["ADMIN_EMAIL"].strip().lower()
ADMIN_PASSWORD = os.environ["ADMIN_PASSWORD"]
APP_NAME = os.environ["APP_NAME"]

# Email (Emergent managed)
EMAIL_BASE_URL = "https://integrations.emergentagent.com"
EMAIL_KEY = os.environ["EMERGENT_EMAIL_KEY"]
EMAIL_FROM_NAME = os.environ["EMAIL_FROM_NAME"]

# Push (Emergent managed)
PUSH_BASE_URL = "https://integrations.emergentagent.com"
PUSH_KEY = os.environ.get("EMERGENT_PUSH_KEY", "placeholder")
ORDER_CHANNEL = "siparis"
ORDER_SOUND = "siparis_alarm.wav"

# Object storage
STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
EMERGENT_KEY = os.environ["EMERGENT_LLM_KEY"]
storage_key: Optional[str] = None

INDEXES: dict[str, list[IndexModel]] = {
    "admins": [IndexModel([("email", ASCENDING)], name="email", unique=True)],
    "categories": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("sort", ASCENDING)], name="sort")],
    "products": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("category_id", ASCENDING)], name="category_id"),
        IndexModel([("deleted", ASCENDING), ("name", ASCENDING)], name="deleted_name"),
    ],
    "reports": [IndexModel([("date", ASCENDING)], name="date", unique=True)],
    "orders": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("order_no", ASCENDING)], name="order_no"),
        IndexModel([("status", ASCENDING), ("created_at", DESCENDING)], name="status_created"),
        IndexModel([("created_at", DESCENDING)], name="created_desc"),
    ],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


app = FastAPI()


@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}


api = APIRouter(prefix="/api")
bearer = HTTPBearer(auto_error=False)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---------------- Auth ----------------
def hash_pw(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def verify_pw(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except ValueError:
        return False


def issue_token(admin_id: str, email: str) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {"sub": admin_id, "email": email, "role": "admin", "iat": now, "exp": now + timedelta(days=60)},
        JWT_SECRET,
        algorithm="HS256",
    )


async def current_admin(creds: HTTPAuthorizationCredentials = Depends(bearer)) -> dict:
    if not creds:
        raise HTTPException(401, "Giriş gerekli")
    try:
        claims = jwt.decode(creds.credentials, JWT_SECRET, algorithms=["HS256"])
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Oturum geçersiz")
    if claims.get("role") != "admin":
        raise HTTPException(401, "Oturum geçersiz")
    admin = await db.admins.find_one({"id": claims.get("sub")}, {"_id": 0, "password_hash": 0})
    if not admin:
        raise HTTPException(401, "Oturum geçersiz")
    return admin


class LoginBody(BaseModel):
    email: str
    password: str


@api.post("/auth/login")
async def login(body: LoginBody):
    email = body.email.strip().lower()
    admin = await db.admins.find_one({"email": email})
    if not admin or not verify_pw(body.password, admin["password_hash"]):
        raise HTTPException(401, "E-posta veya şifre hatalı")
    return {"access_token": issue_token(admin["id"], email), "admin": {"id": admin["id"], "email": email}}


@api.get("/auth/me")
async def me(admin=Depends(current_admin)):
    return admin


# ---------------- Settings ----------------
DEFAULT_SETTINGS = {
    "shop_name": "Tuzla Marina Tobacco Shop",
    "notification_email": ADMIN_EMAIL,
    "min_order": 0.0,
    "delivery_fee": 0.0,
    "whatsapp": "",
    "is_open": True,
    "announcement": "Tuzla Marina içine kapına teslim",
    "daily_report": True,
}


class SettingsBody(BaseModel):
    shop_name: str = Field(min_length=1, max_length=80)
    notification_email: str = Field(min_length=3, max_length=120)
    min_order: float = Field(ge=0)
    delivery_fee: float = Field(ge=0)
    whatsapp: str = Field(default="", max_length=20)
    is_open: bool = True
    announcement: str = Field(default="", max_length=160)
    daily_report: bool = True


async def get_settings() -> dict:
    s = await db.settings.find_one({"key": "main"}, {"_id": 0, "key": 0})
    out = {**DEFAULT_SETTINGS, **(s or {})}
    wa = re.sub(r"\D", "", out.get("whatsapp") or "")
    if wa.startswith("0"):
        wa = "9" + wa
    elif len(wa) == 10 and wa.startswith("5"):
        wa = "90" + wa
    out["whatsapp"] = wa
    return out


@api.get("/settings")
async def public_settings():
    s = await get_settings()
    s.pop("notification_email", None)
    return s


@api.get("/admin/settings")
async def admin_settings(admin=Depends(current_admin)):
    return await get_settings()


@api.put("/admin/settings")
async def update_settings(body: SettingsBody, admin=Depends(current_admin)):
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", body.notification_email.strip()):
        raise HTTPException(400, "Geçerli bir e-posta girin")
    data = body.model_dump()
    data["notification_email"] = data["notification_email"].strip().lower()
    data["whatsapp"] = re.sub(r"\D", "", data["whatsapp"])
    if data["whatsapp"].startswith("0"):
        data["whatsapp"] = "9" + data["whatsapp"]  # 05xx -> 905xx (Türkiye)
    elif len(data["whatsapp"]) == 10 and data["whatsapp"].startswith("5"):
        data["whatsapp"] = "90" + data["whatsapp"]
    await db.settings.update_one({"key": "main"}, {"$set": data}, upsert=True)
    return await get_settings()


# ---------------- Categories ----------------
class CategoryBody(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    sort: int = 0


@api.get("/categories")
async def list_categories():
    return await db.categories.find({}, {"_id": 0}).sort("sort", 1).to_list(200)


@api.post("/admin/categories")
async def create_category(body: CategoryBody, admin=Depends(current_admin)):
    doc = {"id": str(uuid.uuid4()), "name": body.name.strip(), "sort": body.sort, "created_at": now_iso()}
    await db.categories.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.put("/admin/categories/{cid}")
async def update_category(cid: str, body: CategoryBody, admin=Depends(current_admin)):
    r = await db.categories.find_one_and_update(
        {"id": cid}, {"$set": {"name": body.name.strip(), "sort": body.sort}},
        projection={"_id": 0}, return_document=ReturnDocument.AFTER,
    )
    if not r:
        raise HTTPException(404, "Kategori bulunamadı")
    return r


@api.delete("/admin/categories/{cid}")
async def delete_category(cid: str, admin=Depends(current_admin)):
    count = await db.products.count_documents({"category_id": cid, "deleted": {"$ne": True}})
    if count:
        raise HTTPException(400, f"Bu kategoride {count} ürün var, önce ürünleri taşıyın")
    await db.categories.delete_one({"id": cid})
    return {"ok": True}


# ---------------- Products ----------------
class ProductBody(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=300)
    price: float = Field(gt=0)
    category_id: str
    image_path: Optional[str] = None
    in_stock: bool = True


def product_out(p: dict) -> dict:
    p.pop("_id", None)
    p["image_url"] = f"/api/files/{p['image_path']}" if p.get("image_path") else None
    return p


@api.get("/products")
async def list_products():
    items = await db.products.find({"deleted": {"$ne": True}}, {"_id": 0}).sort("name", 1).to_list(2000)
    return [product_out(p) for p in items]


@api.get("/admin/products")
async def admin_products(admin=Depends(current_admin)):
    return await list_products()


@api.post("/admin/products")
async def create_product(body: ProductBody, admin=Depends(current_admin)):
    if not await db.categories.find_one({"id": body.category_id}):
        raise HTTPException(400, "Kategori bulunamadı")
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "deleted": False, "created_at": now_iso()}
    await db.products.insert_one(doc)
    return product_out(doc)


@api.put("/admin/products/{pid}")
async def update_product(pid: str, body: ProductBody, admin=Depends(current_admin)):
    r = await db.products.find_one_and_update(
        {"id": pid, "deleted": {"$ne": True}}, {"$set": body.model_dump()},
        projection={"_id": 0}, return_document=ReturnDocument.AFTER,
    )
    if not r:
        raise HTTPException(404, "Ürün bulunamadı")
    return product_out(r)


class StockBody(BaseModel):
    in_stock: bool


@api.patch("/admin/products/{pid}/stock")
async def set_stock(pid: str, body: StockBody, admin=Depends(current_admin)):
    r = await db.products.find_one_and_update(
        {"id": pid}, {"$set": {"in_stock": body.in_stock}}, projection={"_id": 0}, return_document=ReturnDocument.AFTER,
    )
    if not r:
        raise HTTPException(404, "Ürün bulunamadı")
    return product_out(r)


@api.delete("/admin/products/{pid}")
async def delete_product(pid: str, admin=Depends(current_admin)):
    await db.products.update_one({"id": pid}, {"$set": {"deleted": True}})
    return {"ok": True}


# ---------------- Storage ----------------
def init_storage() -> str:
    global storage_key
    if storage_key:
        return storage_key
    resp = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": EMERGENT_KEY}, timeout=30)
    resp.raise_for_status()
    storage_key = resp.json()["storage_key"]
    return storage_key


def put_object(path: str, data: bytes, content_type: str) -> dict:
    global storage_key
    key = init_storage()
    resp = requests.put(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key, "Content-Type": content_type}, data=data, timeout=120)
    if resp.status_code == 503:
        storage_key = None
        key = init_storage()
        resp = requests.put(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key, "Content-Type": content_type}, data=data, timeout=120)
    resp.raise_for_status()
    return resp.json()


def get_object(path: str) -> tuple[bytes, str]:
    key = init_storage()
    resp = requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key}, timeout=60)
    resp.raise_for_status()
    return resp.content, resp.headers.get("Content-Type", "application/octet-stream")


@api.post("/admin/upload")
async def upload(file: UploadFile = File(...), admin=Depends(current_admin)):
    ctype = file.content_type or "image/jpeg"
    if not ctype.startswith("image/"):
        raise HTTPException(400, "Sadece görsel yüklenebilir")
    data = await file.read()
    if len(data) > 8 * 1024 * 1024:
        raise HTTPException(400, "Görsel 8MB'dan büyük olamaz")
    ext = (file.filename or "img.jpg").rsplit(".", 1)[-1].lower()
    if ext not in ("jpg", "jpeg", "png", "webp", "heic"):
        ext = "jpg"
    path = f"{APP_NAME}/products/{uuid.uuid4()}.{ext}"
    try:
        result = await run_in_threadpool(put_object, path, data, ctype)
    except requests.HTTPError as e:
        if e.response is not None and e.response.status_code == 402:
            raise HTTPException(402, "Depolama kredisi yetersiz")
        raise HTTPException(502, "Görsel yüklenemedi")
    await db.files.insert_one({"id": str(uuid.uuid4()), "storage_path": result["path"], "content_type": ctype, "created_at": now_iso()})
    return {"path": result["path"], "url": f"/api/files/{result['path']}"}


@api.get("/files/{path:path}")
async def serve_file(path: str):
    rec = await db.files.find_one({"storage_path": path}, {"_id": 0})
    if not rec:
        raise HTTPException(404, "Bulunamadı")
    try:
        data, ctype = await run_in_threadpool(get_object, path)
    except Exception:
        raise HTTPException(404, "Bulunamadı")
    return Response(content=data, media_type=rec.get("content_type") or ctype, headers={"Cache-Control": "public, max-age=604800"})


# ---------------- Push ----------------
_push_client = httpx.AsyncClient(base_url=PUSH_BASE_URL, headers={"X-Push-Key": PUSH_KEY}, timeout=10.0)


class RegisterPushBody(BaseModel):
    user_id: str
    platform: str
    device_token: str


@api.post("/register-push", status_code=201)
async def register_push(body: RegisterPushBody, admin=Depends(current_admin)):
    payload = {**body.model_dump(), "user_id": admin["id"]}
    resp = await _push_client.post("/api/v1/push/users/register", json=payload)
    if resp.status_code == 401:
        raise HTTPException(500, "EMERGENT_PUSH_KEY missing or invalid")
    if resp.status_code >= 500:
        raise HTTPException(502, "Push provider unavailable")
    resp.raise_for_status()
    return {"status": "registered"}


async def send_push(recipients: list[str], data: dict, idempotency_key: Optional[str] = None, _attempt: int = 0) -> None:
    if not recipients:
        return
    payload: dict = {"recipients": recipients[:100], "data": data}
    if idempotency_key:
        payload["$idempotency_key"] = idempotency_key
    resp = await _push_client.post("/api/v1/push/trigger", json=payload)
    if resp.status_code == 401:
        raise HTTPException(500, "EMERGENT_PUSH_KEY missing or invalid")
    code = resp.json().get("code", "") if resp.headers.get("content-type", "").startswith("application/json") else ""
    if code == "idempotency_key_in_progress" and idempotency_key and _attempt < 3:
        await asyncio.sleep(3)
        return await send_push(recipients, data, idempotency_key, _attempt + 1)
    if code in ("insufficient_credits", "integration_disabled", "daily_limit_reached"):
        logger.warning(f"Push paused: {code}")
        return
    if resp.status_code >= 500:
        raise HTTPException(502, "Push provider unavailable")
    resp.raise_for_status()


# ---------------- Email ----------------
def _assert_safe_email(subject: str, html: str) -> None:
    low = f"{subject}\n{html}".lower()
    if "<form" in low or "<input" in low:
        raise ValueError("No forms in email")
    for url in re.findall(r'(?:href|src)="([^"]+)"', html):
        u = url.lower()
        if u.startswith(("mailto:", "tel:", "#")):
            continue
        if not u.startswith("https://"):
            raise ValueError("Links must be https")


async def send_email(*, to: str, subject: str, html: str) -> Optional[str]:
    _assert_safe_email(subject, html)
    payload = {"to": [to], "subject": subject, "html": html, "from_name": EMAIL_FROM_NAME}
    async with httpx.AsyncClient(timeout=30) as c:
        resp = await c.post(f"{EMAIL_BASE_URL}/api/v1/email/send", headers={"X-Email-Key": EMAIL_KEY}, json=payload)
    if resp.status_code >= 400:
        logger.warning(f"Email send failed: {resp.status_code} {resp.text[:300]}")
        return None
    return resp.json().get("id")


PAYMENT_LABELS = {"cash": "Kapıda Nakit", "card": "Kapıda Kart"}


def fmt_tl(v: float) -> str:
    return f"{v:,.2f} ₺".replace(",", "X").replace(".", ",").replace("X", ".")


def order_email_html(o: dict) -> str:
    rows = "".join(
        f'<tr><td style="padding:6px 0;border-bottom:1px solid #eee">{escape(i["name"])} × {i["qty"]}</td>'
        f'<td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right">{fmt_tl(i["line_total"])}</td></tr>'
        for i in o["items"]
    )
    note = f'<p><strong>Not:</strong> {escape(o["note"])}</p>' if o.get("note") else ""
    return (
        '<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;color:#1C1917">'
        f'<h2 style="color:#3F6212;margin:0 0 12px">Yeni Sipariş #{o["order_no"]}</h2>'
        f'<p><strong>Müşteri:</strong> {escape(o["customer_name"])}<br><strong>Telefon:</strong> {escape(o["phone"])}<br>'
        f'<strong>Adres:</strong> {escape(o["address"])}<br><strong>Ödeme:</strong> {PAYMENT_LABELS[o["payment_method"]]}</p>'
        f'{note}<table role="presentation" width="100%" style="border-collapse:collapse">{rows}'
        f'<tr><td style="padding:6px 0">Teslimat</td><td style="text-align:right">{fmt_tl(o["delivery_fee"])}</td></tr>'
        f'<tr><td style="padding:8px 0"><strong>Toplam</strong></td><td style="text-align:right"><strong>{fmt_tl(o["total"])}</strong></td></tr></table>'
        f'<p style="font-size:12px;color:#888;margin-top:24px">Bu bildirim {escape(EMAIL_FROM_NAME)} sipariş sistemi tarafından gönderildi.</p>'
        "</td></tr></table>"
    )


async def notify_new_order(o: dict) -> None:
    settings = await get_settings()
    try:
        await send_email(to=settings["notification_email"], subject=f"Yeni Sipariş #{o['order_no']} - {fmt_tl(o['total'])}", html=order_email_html(o))
    except Exception as e:
        logger.warning(f"Email failed (non-blocking): {e}")
    try:
        admins = await db.admins.find({}, {"_id": 0, "id": 1}).to_list(20)
        await send_push(
            recipients=[a["id"] for a in admins],
            data={
                "title": f"🛎 Yeni Sipariş #{o['order_no']}",
                "message": f"{o['customer_name']} • {fmt_tl(o['total'])} • {PAYMENT_LABELS[o['payment_method']]}",
                "action_url": f"/order/{o['id']}",
                "channel_id": ORDER_CHANNEL,
                "sound": ORDER_SOUND,
            },
            idempotency_key=f"order-{o['id']}",
        )
    except Exception as e:
        logger.warning(f"Push failed (non-blocking): {e}")


# ---------------- Orders ----------------
class OrderItemIn(BaseModel):
    product_id: str
    qty: int = Field(ge=1, le=99)


class OrderIn(BaseModel):
    items: List[OrderItemIn] = Field(min_length=1, max_length=60)
    customer_name: str = Field(min_length=2, max_length=80)
    phone: str = Field(min_length=7, max_length=20)
    address: str = Field(min_length=5, max_length=400)
    note: str = Field(default="", max_length=400)
    payment_method: Literal["cash", "card"]


ORDER_STATUSES = ["new", "preparing", "on_the_way", "delivered", "cancelled"]


async def next_order_no() -> int:
    r = await db.counters.find_one_and_update({"key": "order_no"}, {"$inc": {"value": 1}}, upsert=True, return_document=ReturnDocument.AFTER)
    return 1000 + r["value"]


@api.post("/orders")
async def create_order(body: OrderIn):
    settings = await get_settings()
    if not settings["is_open"]:
        raise HTTPException(400, "Dükkan şu an sipariş almıyor")
    ids = list({i.product_id for i in body.items})
    prods = {p["id"]: p for p in await db.products.find({"id": {"$in": ids}, "deleted": {"$ne": True}}, {"_id": 0}).to_list(100)}
    items = []
    for i in body.items:
        p = prods.get(i.product_id)
        if not p:
            raise HTTPException(400, "Sepetteki bir ürün artık mevcut değil")
        if not p.get("in_stock", True):
            raise HTTPException(400, f"{p['name']} şu an stokta yok")
        items.append({"product_id": p["id"], "name": p["name"], "price": p["price"], "qty": i.qty, "line_total": round(p["price"] * i.qty, 2)})
    subtotal = round(sum(i["line_total"] for i in items), 2)
    if subtotal < settings["min_order"]:
        raise HTTPException(400, f"Minimum sipariş tutarı {fmt_tl(settings['min_order'])}")
    fee = float(settings["delivery_fee"])
    order = {
        "id": str(uuid.uuid4()),
        "order_no": await next_order_no(),
        "items": items,
        "subtotal": subtotal,
        "delivery_fee": fee,
        "total": round(subtotal + fee, 2),
        "customer_name": body.customer_name.strip(),
        "phone": body.phone.strip(),
        "address": body.address.strip(),
        "note": body.note.strip(),
        "payment_method": body.payment_method,
        "status": "new",
        "seen": False,
        "created_at": now_iso(),
    }
    await db.orders.insert_one(order)
    order.pop("_id", None)
    asyncio.create_task(notify_new_order(dict(order)))
    return {"id": order["id"], "order_no": order["order_no"], "total": order["total"], "status": order["status"]}


PUBLIC_ORDER_FIELDS = {"_id": 0, "id": 1, "order_no": 1, "status": 1, "total": 1, "items": 1, "payment_method": 1, "created_at": 1, "updated_at": 1, "delivery_fee": 1}


@api.get("/orders/track")
async def track_order(order_no: int = Query(..., ge=1), phone: str = Query(..., min_length=4, max_length=20)):
    digits = re.sub(r"\D", "", phone)
    o = await db.orders.find_one({"order_no": order_no}, {**PUBLIC_ORDER_FIELDS, "phone": 1})
    if not o or len(digits) < 4 or not re.sub(r"\D", "", o.get("phone", "")).endswith(digits[-4:]):
        raise HTTPException(404, "Bu numara ve telefonla sipariş bulunamadı")
    o.pop("phone", None)
    return o


@api.get("/orders/{oid}/status")
async def public_order_status(oid: str):
    o = await db.orders.find_one({"id": oid}, PUBLIC_ORDER_FIELDS)
    if not o:
        raise HTTPException(404, "Sipariş bulunamadı")
    return o


@api.get("/admin/orders")
async def admin_orders(status: Optional[str] = None, limit: int = Query(100, ge=1, le=500), admin=Depends(current_admin)):
    q = {"status": status} if status in ORDER_STATUSES else {}
    return await db.orders.find(q, {"_id": 0}).sort("created_at", -1).limit(limit).to_list(limit)


@api.get("/admin/orders/stats")
async def order_stats(admin=Depends(current_admin)):
    start = datetime.now(ZoneInfo("Europe/Istanbul")).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc).isoformat()
    new_count = await db.orders.count_documents({"status": "new"})
    today = await db.orders.find({"created_at": {"$gte": start}, "status": {"$ne": "cancelled"}}, {"_id": 0, "total": 1}).to_list(2000)
    return {"new": new_count, "today_count": len(today), "today_total": round(sum(o["total"] for o in today), 2)}


IST = ZoneInfo("Europe/Istanbul")


async def build_daily_report(day) -> dict:
    start = datetime(day.year, day.month, day.day, tzinfo=IST)
    end = start + timedelta(days=1)
    orders = await db.orders.find(
        {"created_at": {"$gte": start.astimezone(timezone.utc).isoformat(), "$lt": end.astimezone(timezone.utc).isoformat()}}, {"_id": 0}
    ).to_list(5000)
    valid = [o for o in orders if o["status"] != "cancelled"]
    top: dict[str, dict] = {}
    for o in valid:
        for i in o["items"]:
            t = top.setdefault(i["name"], {"name": i["name"], "qty": 0, "total": 0.0})
            t["qty"] += i["qty"]
            t["total"] += i["line_total"]
    return {
        "date": day.isoformat(),
        "count": len(valid),
        "cancelled": len(orders) - len(valid),
        "revenue": round(sum(o["total"] for o in valid), 2),
        "cash": round(sum(o["total"] for o in valid if o["payment_method"] == "cash"), 2),
        "card": round(sum(o["total"] for o in valid if o["payment_method"] == "card"), 2),
        "avg": round(sum(o["total"] for o in valid) / len(valid), 2) if valid else 0,
        "top": sorted(top.values(), key=lambda x: (-x["qty"], -x["total"]))[:5],
    }


def report_email_html(r: dict) -> str:
    d = datetime.fromisoformat(r["date"]).strftime("%d.%m.%Y")
    top_rows = "".join(
        f'<tr><td style="padding:6px 0;border-bottom:1px solid #eee">{n}. {escape(t["name"])}</td>'
        f'<td style="padding:6px 0;border-bottom:1px solid #eee;text-align:center">{t["qty"]} adet</td>'
        f'<td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right">{fmt_tl(t["total"])}</td></tr>'
        for n, t in enumerate(r["top"], 1)
    ) or '<tr><td style="padding:6px 0;color:#888">Bugün satış yok</td></tr>'
    box = 'style="background:#F5F5F4;border-radius:12px;padding:12px 16px;text-align:center"'
    return (
        '<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;color:#1C1917">'
        f'<h2 style="color:#3F6212;margin:0 0 4px">Günlük Rapor</h2><p style="margin:0 0 16px;color:#78716C">{d}</p>'
        '<table role="presentation" width="100%" cellspacing="8"><tr>'
        f'<td {box}><div style="font-size:22px;font-weight:bold;color:#3F6212">{r["count"]}</div><div style="font-size:12px;color:#78716C">Sipariş</div></td>'
        f'<td {box}><div style="font-size:22px;font-weight:bold;color:#3F6212">{fmt_tl(r["revenue"])}</div><div style="font-size:12px;color:#78716C">Ciro</div></td>'
        f'<td {box}><div style="font-size:22px;font-weight:bold;color:#3F6212">{fmt_tl(r["avg"])}</div><div style="font-size:12px;color:#78716C">Ort. Sepet</div></td>'
        '</tr></table>'
        f'<p style="margin:16px 0 4px">Kapıda Nakit: <strong>{fmt_tl(r["cash"])}</strong> &nbsp;•&nbsp; Kapıda Kart: <strong>{fmt_tl(r["card"])}</strong> &nbsp;•&nbsp; İptal: <strong>{r["cancelled"]}</strong></p>'
        f'<h3 style="margin:20px 0 8px">En Çok Satanlar</h3><table role="presentation" width="100%" style="border-collapse:collapse">{top_rows}</table>'
        f'<p style="font-size:12px;color:#888;margin-top:24px">Bu rapor {escape(EMAIL_FROM_NAME)} sipariş sistemi tarafından gönderildi.</p>'
        "</td></tr></table>"
    )


async def send_daily_report(day) -> dict:
    r = await build_daily_report(day)
    settings = await get_settings()
    d = datetime.fromisoformat(r["date"]).strftime("%d.%m.%Y")
    email_id = await send_email(to=settings["notification_email"], subject=f"Günlük Rapor {d} - {r['count']} sipariş, {fmt_tl(r['revenue'])}", html=report_email_html(r))
    return {**r, "sent": bool(email_id), "to": settings["notification_email"]}


REPORT_HOUR, REPORT_MINUTE = 23, 45


async def daily_report_loop() -> None:
    while True:
        try:
            now = datetime.now(IST)
            if (now.hour, now.minute) >= (REPORT_HOUR, REPORT_MINUTE):
                settings = await get_settings()
                key = now.date().isoformat()
                if settings.get("daily_report", True):
                    lock_until = (datetime.now(timezone.utc) + timedelta(minutes=3)).isoformat()
                    try:
                        claim = await db.reports.find_one_and_update(
                            {"date": key, "sent": {"$ne": True}, "$or": [{"locked_until": {"$exists": False}}, {"locked_until": {"$lt": now_iso()}}]},
                            {"$set": {"locked_until": lock_until}, "$setOnInsert": {"date": key, "created_at": now_iso()}},
                            upsert=True, return_document=ReturnDocument.AFTER,
                        )
                    except DuplicateKeyError:
                        claim = None  # already sent or another worker holds the lock
                    if claim:
                        res = await send_daily_report(now.date())
                        await db.reports.update_one({"date": key}, {"$set": {"sent": res["sent"], "count": res["count"], "revenue": res["revenue"]}})
        except Exception as e:
            logger.warning(f"Daily report loop error: {e}")
        await asyncio.sleep(60)


@api.post("/admin/report/send")
async def send_report_now(admin=Depends(current_admin)):
    res = await send_daily_report(datetime.now(IST).date())
    if not res["sent"]:
        raise HTTPException(502, "Rapor e-postası gönderilemedi")
    return res


@api.get("/admin/orders/{oid}")
async def admin_order(oid: str, admin=Depends(current_admin)):
    o = await db.orders.find_one_and_update({"id": oid}, {"$set": {"seen": True}}, projection={"_id": 0}, return_document=ReturnDocument.AFTER)
    if not o:
        raise HTTPException(404, "Sipariş bulunamadı")
    return o


class StatusBody(BaseModel):
    status: Literal["new", "preparing", "on_the_way", "delivered", "cancelled"]


@api.patch("/admin/orders/{oid}/status")
async def update_order_status(oid: str, body: StatusBody, admin=Depends(current_admin)):
    o = await db.orders.find_one_and_update(
        {"id": oid}, {"$set": {"status": body.status, "updated_at": now_iso()}}, projection={"_id": 0}, return_document=ReturnDocument.AFTER,
    )
    if not o:
        raise HTTPException(404, "Sipariş bulunamadı")
    return o


# ---------------- QR + Storefront ----------------
@api.get("/qr.png")
async def qr_png(data: str = Query(..., max_length=500)):
    img = qrcode.make(data, box_size=12, border=2)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return Response(content=buf.getvalue(), media_type="image/png")


STOREFRONT_FILE = ROOT_DIR / "storefront.html"


@api.get("/shop", response_class=HTMLResponse)
async def storefront():
    return HTMLResponse(STOREFRONT_FILE.read_text(encoding="utf-8"))


app.include_router(api)
app.add_middleware(CORSMiddleware, allow_credentials=False, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


# ---------------- Seed ----------------
DEFAULT_CATEGORIES = ["Alkol", "Sigara", "Puro & Tütün", "Cips", "Kuruyemiş", "İçecek", "Atıştırmalık"]


async def seed() -> None:
    admin = await db.admins.find_one({"email": ADMIN_EMAIL})
    if not admin:
        await db.admins.insert_one({"id": str(uuid.uuid4()), "email": ADMIN_EMAIL, "password_hash": hash_pw(ADMIN_PASSWORD), "role": "admin", "created_at": now_iso()})
    elif not verify_pw(ADMIN_PASSWORD, admin["password_hash"]):
        await db.admins.update_one({"email": ADMIN_EMAIL}, {"$set": {"password_hash": hash_pw(ADMIN_PASSWORD)}})
    if await db.categories.count_documents({}) == 0:
        cats = [{"id": str(uuid.uuid4()), "name": n, "sort": i, "created_at": now_iso()} for i, n in enumerate(DEFAULT_CATEGORIES)]
        await db.categories.insert_many(cats)
        by = {c["name"]: c["id"] for c in cats}
        samples = [
            ("Efes Pilsen 50cl", "Kutu bira", 85, "Alkol"),
            ("Tuborg Gold 50cl", "Kutu bira", 90, "Alkol"),
            ("Yeni Rakı 70cl", "Geleneksel rakı", 1250, "Alkol"),
            ("Marlboro Red", "Sigara paketi", 105, "Sigara"),
            ("Camel Yellow", "Sigara paketi", 95, "Sigara"),
            ("Lay's Klasik Büyük", "Patates cipsi", 55, "Cips"),
            ("Doritos Nacho", "Mısır cipsi", 55, "Cips"),
            ("Karışık Kuruyemiş 200g", "Fındık, badem, fıstık", 140, "Kuruyemiş"),
            ("Antep Fıstığı 150g", "Kavrulmuş", 180, "Kuruyemiş"),
            ("Coca-Cola 1L", "Soğuk içecek", 50, "İçecek"),
            ("Soda 6'lı", "Maden suyu", 60, "İçecek"),
        ]
        await db.products.insert_many([
            {"id": str(uuid.uuid4()), "name": n, "description": d, "price": float(p), "category_id": by[c], "image_path": None, "in_stock": True, "deleted": False, "created_at": now_iso()}
            for n, d, p, c in samples
        ])


@app.on_event("startup")
async def startup():
    app.state.index_task = asyncio.create_task(ensure_indexes())
    app.state.report_task = asyncio.create_task(daily_report_loop())
    try:
        await seed()
    except Exception as e:
        logger.error(f"Seed failed: {e}")
    try:
        await run_in_threadpool(init_storage)
    except Exception as e:
        logger.error(f"Storage init failed: {e}")


@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.report_task.cancel()
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
