import { storage } from "@/src/utils/storage";
import { uploadForm } from "@/src/utils/upload";

export const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL as string;
export const API = `${BACKEND_URL}/api`;
export const SHOP_URL = `${API}/shop`;
export const TOKEN_KEY = "auth_token";

let memToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setToken(t: string | null) {
  memToken = t;
}
export const getToken = () => memToken;
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}
export async function loadToken() {
  memToken = await storage.secureGet<string | null>(TOKEN_KEY, null);
  return memToken;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(memToken ? { Authorization: `Bearer ${memToken}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/auth/login") onUnauthorized?.();
  if (!res.ok) {
    const d = (data as any)?.detail;
    throw new Error(typeof d === "string" ? d : "Bir hata oluştu");
  }
  return data as T;
}

export async function uploadImage(asset: { uri: string; fileName?: string | null; mimeType?: string | null }) {
  const res = await uploadForm(`${API}/admin/upload`, {
    headers: memToken ? { Authorization: `Bearer ${memToken}` } : undefined,
    files: { file: { uri: asset.uri, name: asset.fileName ?? "urun.jpg", mimeType: asset.mimeType ?? "image/jpeg" } },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "Görsel yüklenemedi");
  return data as { path: string; url: string };
}

export const fileUrl = (u?: string | null) => (u ? `${BACKEND_URL}${u}` : null);

export const tl = (v: number) =>
  `${(Number(v) || 0).toLocaleString("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ₺`;

export type Category = { id: string; name: string; sort: number };
export type Product = {
  id: string;
  name: string;
  description: string;
  price: number;
  category_id: string;
  image_path: string | null;
  image_url: string | null;
  in_stock: boolean;
  stock_qty: number | null;
  barcode: string | null;
  vat_rate: number;
  cost_price?: number | null;
};
export type OrderStatus = "new" | "preparing" | "on_the_way" | "delivered" | "cancelled";
export type Order = {
  id: string;
  order_no: number;
  items: { product_id: string; name: string; price: number; qty: number; line_total: number; barcode?: string | null; vat_rate?: number; packed?: number }[];
  subtotal: number;
  vat_total?: number;
  delivery_fee: number;
  total: number;
  customer_name: string;
  phone: string;
  address: string;
  note: string;
  payment_method: "cash" | "card";
  status: OrderStatus;
  seen: boolean;
  created_at: string;
};
export type Settings = {
  shop_name: string;
  notification_email: string;
  min_order: number;
  delivery_fee: number;
  whatsapp: string;
  is_open: boolean;
  announcement: string;
  daily_report: boolean;
  hero_title: string;
  banner_path: string | null;
  banner_url?: string | null;
};

export type AiPhotoResult = {
  original: { path: string; url: string };
  cleaned: { path: string; url: string } | null;
  suggestion: { name: string; description: string; category_id: string | null; price: number | null } | null;
};

export async function aiProductPhoto(asset: { uri: string; fileName?: string | null; mimeType?: string | null }) {
  const res = await uploadForm(`${API}/admin/ai/product-photo`, {
    headers: memToken ? { Authorization: `Bearer ${memToken}` } : undefined,
    files: { file: { uri: asset.uri, name: asset.fileName ?? "urun.jpg", mimeType: asset.mimeType ?? "image/jpeg" } },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "Yapay zeka işlemi başarısız");
  return data as AiPhotoResult;
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  new: "Yeni",
  preparing: "Hazırlanıyor",
  on_the_way: "Yolda",
  delivered: "Teslim Edildi",
  cancelled: "İptal",
};
export const PAYMENT_LABELS = { cash: "Kapıda Nakit", card: "Kapıda Kart" };
