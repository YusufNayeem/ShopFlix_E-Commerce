"""main.py - the FastAPI application: every URL (endpoint) of the ShopFlix backend.

Roles:  customer (buys)  |  seller (manages own products, sees own sales)  |  admin (manages everything)
"""
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pymongo.errors import DuplicateKeyError

from database import contacts, create_indexes, orders, products, users
from schemas import ContactIn, LoginIn, OrderIn, ProductIn, RoleIn, SignupIn, StatusIn
from security import create_token, current_user, hash_password, require_role, verify_password

FREE_OVER = 2000   # same rule as the frontend: free delivery above this amount
DELIVERY = 100     # delivery charge otherwise
STATUSES = ["Processing", "Shipped", "Delivered", "Cancelled"]

# What the public may see of a product (never the seller's internal id)
PUBLIC_PRODUCT = {"_id": 0, "seller_id": 0}

seller_or_admin = require_role("seller", "admin")
admin_only = require_role("admin")


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_indexes()   # runs once when the server starts
    yield


app = FastAPI(title="ShopFlix API", lifespan=lifespan)

# CORS: lets the browser page (another address/port) call this API.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def block_private_files(request: Request, call_next):
    """The website files are served from the project folder, so hide the backend source and dot-files."""
    path = request.url.path
    if path.startswith("/backend") or "/." in path:
        return JSONResponse({"detail": "Not found"}, status_code=404)
    return await call_next(request)


@app.get("/", include_in_schema=False)
def home():
    return RedirectResponse("/homepage.html")


# ================================================================ helpers
def now():
    return datetime.now(timezone.utc)


def to_oid(text: str) -> ObjectId:
    try:
        return ObjectId(text)
    except (InvalidId, TypeError):
        raise HTTPException(status_code=404, detail="Not found")


def user_out(u):
    return {"name": u["name"], "email": u["email"], "role": u.get("role", "customer")}


def clean_line(line):
    """An order line without the internal seller_id (ObjectId cannot be sent as JSON)."""
    return {k: v for k, v in line.items() if k != "seller_id"}


def order_out(o):
    """The order as the CUSTOMER sees it."""
    return {
        "order_no": o["order_no"],
        "date": o["created_at"].strftime("%d %b %Y"),
        "items": [clean_line(i) for i in o["items"]],
        "subtotal": o["subtotal"],
        "discount": o["discount"],
        "shipping": o["shipping"],
        "total": o["total"],
        "payment_method": o["payment_method"],
        "status": o["status"],
        "address": o["address"],
    }


def calc_totals(subtotal: int, promo: str):
    discount = (subtotal + 5) // 10 if promo == "SHOP10" else 0   # 10%, rounded half-up
    free = subtotal == 0 or subtotal >= FREE_OVER or promo == "FREESHIP"
    shipping = 0 if free else DELIVERY
    return discount, shipping, subtotal - discount + shipping


def restore_stock(order):
    """Put the items of a cancelled order back into stock."""
    for line in order["items"]:
        products.update_one({"id": line["product_id"]}, {"$inc": {"stock": line["qty"]}})


def next_product_id():
    last = products.find_one({}, {"id": 1, "_id": 0}, sort=[("id", -1)])
    return (last["id"] if last else 0) + 1


# ================================================================ health
@app.get("/api/health")
def health():
    return {"status": "ok"}


# ================================================================ products (public)
@app.get("/api/products")
def list_products(cat: str = ""):
    query = {"cat": cat} if cat else {}
    return list(products.find(query, PUBLIC_PRODUCT).sort("id", 1))


@app.get("/api/products/{product_id}")
def get_product(product_id: int):
    p = products.find_one({"id": product_id}, PUBLIC_PRODUCT)
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    return p


# ================================================================ products (seller / admin)
def owned_product_or_error(product_id: int, user):
    """The product must exist, and the user must be its owner (or an admin)."""
    p = products.find_one({"id": product_id})
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    if user.get("role") != "admin" and p.get("seller_id") != user["_id"]:
        raise HTTPException(status_code=403, detail="This is not your product")
    return p


@app.post("/api/products", status_code=201)
def create_product(data: ProductIn, user=Depends(seller_or_admin)):
    doc = data.model_dump()
    doc["seller_id"] = user["_id"]
    doc["seller_name"] = user["name"]
    doc["created_at"] = now()
    for _ in range(5):
        doc["id"] = next_product_id()
        try:
            products.insert_one(doc)
            break
        except DuplicateKeyError:
            doc.pop("_id", None)
    else:
        raise HTTPException(status_code=500, detail="Could not create product. Please try again")
    doc.pop("_id", None)
    doc.pop("seller_id", None)
    return doc


@app.put("/api/products/{product_id}")
def update_product(product_id: int, data: ProductIn, user=Depends(seller_or_admin)):
    owned_product_or_error(product_id, user)
    products.update_one({"id": product_id}, {"$set": data.model_dump()})
    return products.find_one({"id": product_id}, PUBLIC_PRODUCT)


@app.delete("/api/products/{product_id}")
def delete_product(product_id: int, user=Depends(seller_or_admin)):
    owned_product_or_error(product_id, user)
    products.delete_one({"id": product_id})
    return {"ok": True}


# ================================================================ auth
@app.post("/api/auth/signup", status_code=201)
def signup(data: SignupIn):
    doc = {
        "name": data.name.strip(),
        "email": data.email.lower(),
        "password_hash": hash_password(data.password),
        "role": data.role,
        "created_at": now(),
    }
    try:
        result = users.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="This e-mail is already registered")
    return {"token": create_token(result.inserted_id), "user": user_out(doc)}


@app.post("/api/auth/login")
def login(data: LoginIn):
    u = users.find_one({"email": data.email.lower()})
    # Same message for "no such e-mail" and "wrong password" so attackers learn nothing.
    if not u or not verify_password(data.password, u["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid e-mail or password")
    return {"token": create_token(u["_id"]), "user": user_out(u)}


@app.get("/api/auth/me")
def me(user=Depends(current_user)):
    return user_out(user)


# ================================================================ orders (customer)
@app.post("/api/orders", status_code=201)
def create_order(data: OrderIn, user=Depends(current_user)):
    if user.get("role", "customer") != "customer":
        raise HTTPException(status_code=403, detail="Only customer accounts can place orders")
    lines, subtotal = [], 0
    for it in data.items:
        p = products.find_one({"id": it.product_id}, {"_id": 0})
        if not p:
            raise HTTPException(status_code=400, detail=f"Product {it.product_id} does not exist")
        stock = p.get("stock", 0)
        if stock < it.qty:
            msg = f"{p['name']} is out of stock" if stock <= 0 else f"Only {stock} left of {p['name']}"
            raise HTTPException(status_code=400, detail=msg)
        subtotal += p["price"] * it.qty      # price comes from the DATABASE, not the browser
        lines.append({
            "product_id": p["id"], "name": p["name"], "img": p["img"],
            "price": p["price"], "qty": it.qty, "size": it.size,
            "seller_id": p.get("seller_id"),
        })

    promo = data.promo.strip().upper()
    if promo not in ("SHOP10", "FREESHIP"):
        promo = ""
    discount, shipping, total = calc_totals(subtotal, promo)

    # Take the items out of stock. The "$gte" condition makes the check + decrease ONE atomic step,
    # so two customers can never buy the last item at the same moment.
    taken = []
    for ln in lines:
        r = products.update_one(
            {"id": ln["product_id"], "stock": {"$gte": ln["qty"]}},
            {"$inc": {"stock": -ln["qty"]}},
        )
        if r.modified_count != 1:
            for t in taken:   # undo what we already took
                products.update_one({"id": t["product_id"]}, {"$inc": {"stock": t["qty"]}})
            raise HTTPException(status_code=400, detail=f"Not enough stock for {ln['name']}")
        taken.append(ln)

    doc = {
        "user_id": user["_id"],
        "items": lines,
        "subtotal": subtotal, "discount": discount, "shipping": shipping, "total": total,
        "promo": promo,
        "payment_method": data.payment_method,   # card numbers are NEVER stored
        "status": "Processing",
        "customer": {"name": data.name.strip(), "phone": data.phone, "email": data.email.lower()},
        "address": f"{data.address.strip()}, {data.city}",
        "created_at": now(),
    }
    for _ in range(5):   # retry in the very unlikely case of a duplicate order number
        doc["order_no"] = "SF" + f"{secrets.randbelow(10**7):07d}"
        try:
            orders.insert_one(doc)
            return order_out(doc)
        except DuplicateKeyError:
            doc.pop("_id", None)
    restore_stock({"items": lines})
    raise HTTPException(status_code=500, detail="Could not create order. Please try again")


@app.get("/api/orders")
def my_orders(user=Depends(current_user)):
    cursor = orders.find({"user_id": user["_id"]}).sort("created_at", -1)
    return [order_out(o) for o in cursor]


@app.patch("/api/orders/{order_no}/cancel")
def cancel_order(order_no: str, user=Depends(current_user)):
    o = orders.find_one({"order_no": order_no, "user_id": user["_id"]})  # only YOUR orders
    if not o:
        raise HTTPException(status_code=404, detail="Order not found")
    if o["status"] != "Processing":
        raise HTTPException(status_code=400, detail="Only orders in Processing can be cancelled")
    orders.update_one({"_id": o["_id"]}, {"$set": {"status": "Cancelled"}})
    restore_stock(o)
    o["status"] = "Cancelled"
    return order_out(o)


# ================================================================ contact form
@app.post("/api/contact", status_code=201)
def contact(data: ContactIn):
    contacts.insert_one({
        "name": data.name.strip(), "email": data.email.lower(),
        "subject": data.subject.strip(), "message": data.message.strip(),
        "created_at": now(),
    })
    return {"ok": True}


# ================================================================ SELLER dashboard
@app.get("/api/seller/products")
def seller_products(user=Depends(seller_or_admin)):
    return list(products.find({"seller_id": user["_id"]}, PUBLIC_PRODUCT).sort("id", -1))


@app.get("/api/seller/orders")
def seller_orders(user=Depends(seller_or_admin)):
    """Orders that contain at least one of MY products. I only see MY lines of each order."""
    result, units, revenue, count = [], 0, 0, 0
    for o in orders.find({"items.seller_id": user["_id"]}).sort("created_at", -1):
        mine = [clean_line(i) for i in o["items"] if i.get("seller_id") == user["_id"]]
        my_total = sum(i["price"] * i["qty"] for i in mine)
        result.append({
            "order_no": o["order_no"],
            "date": o["created_at"].strftime("%d %b %Y"),
            "status": o["status"],
            "customer": o["customer"]["name"],
            "phone": o["customer"]["phone"],
            "address": o["address"],
            "items": mine,
            "seller_total": my_total,
        })
        if o["status"] != "Cancelled":
            count += 1
            units += sum(i["qty"] for i in mine)
            revenue += my_total
    stats = {
        "products": products.count_documents({"seller_id": user["_id"]}),
        "orders": count, "units": units, "revenue": revenue,
    }
    return {"orders": result, "stats": stats}


# ================================================================ ADMIN dashboard
@app.get("/api/admin/stats")
def admin_stats(admin=Depends(admin_only)):
    revenue = 0
    by_status = {s: 0 for s in STATUSES}
    for o in orders.find({}, {"total": 1, "status": 1, "_id": 0}):
        by_status[o["status"]] = by_status.get(o["status"], 0) + 1
        if o["status"] != "Cancelled":
            revenue += o["total"]
    return {
        "users": users.count_documents({}),
        "customers": users.count_documents({"role": {"$nin": ["seller", "admin"]}}),
        "sellers": users.count_documents({"role": "seller"}),
        "admins": users.count_documents({"role": "admin"}),
        "products": products.count_documents({}),
        "orders": orders.count_documents({}),
        "revenue": revenue,
        "by_status": by_status,
        "messages": contacts.count_documents({}),
    }


@app.get("/api/admin/users")
def admin_users(admin=Depends(admin_only)):
    result = []
    for u in users.find().sort("created_at", -1):
        created = u.get("created_at")
        result.append({
            "id": str(u["_id"]), "name": u["name"], "email": u["email"],
            "role": u.get("role", "customer"),
            "joined": created.strftime("%d %b %Y") if created else "",
        })
    return result


@app.patch("/api/admin/users/{user_id}/role")
def admin_set_role(user_id: str, data: RoleIn, admin=Depends(admin_only)):
    oid = to_oid(user_id)
    if oid == admin["_id"]:
        raise HTTPException(status_code=400, detail="You cannot change your own role")
    r = users.update_one({"_id": oid}, {"$set": {"role": data.role}})
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    return {"ok": True}


@app.delete("/api/admin/users/{user_id}")
def admin_delete_user(user_id: str, admin=Depends(admin_only)):
    oid = to_oid(user_id)
    if oid == admin["_id"]:
        raise HTTPException(status_code=400, detail="You cannot delete your own account")
    r = users.delete_one({"_id": oid})
    if r.deleted_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    products.delete_many({"seller_id": oid})   # a deleted seller's products go too
    return {"ok": True}


@app.get("/api/admin/orders")
def admin_orders(admin=Depends(admin_only)):
    result = []
    for o in orders.find().sort("created_at", -1):
        result.append({
            "order_no": o["order_no"],
            "date": o["created_at"].strftime("%d %b %Y"),
            "status": o["status"],
            "customer": o["customer"]["name"],
            "phone": o["customer"]["phone"],
            "email": o["customer"]["email"],
            "address": o["address"],
            "payment_method": o["payment_method"],
            "total": o["total"],
            "items": [clean_line(i) for i in o["items"]],
        })
    return result


@app.patch("/api/admin/orders/{order_no}/status")
def admin_set_status(order_no: str, data: StatusIn, admin=Depends(admin_only)):
    o = orders.find_one({"order_no": order_no})
    if not o:
        raise HTTPException(status_code=404, detail="Order not found")
    if o["status"] == data.status:
        return {"ok": True}
    if o["status"] == "Cancelled":
        raise HTTPException(status_code=400, detail="A cancelled order cannot be reopened")
    if data.status == "Cancelled":
        restore_stock(o)
    orders.update_one({"_id": o["_id"]}, {"$set": {"status": data.status}})
    return {"ok": True}


@app.get("/api/admin/messages")
def admin_messages(admin=Depends(admin_only)):
    return [{
        "id": str(m["_id"]), "name": m["name"], "email": m["email"],
        "subject": m["subject"], "message": m["message"],
        "date": m["created_at"].strftime("%d %b %Y, %H:%M"),
    } for m in contacts.find().sort("created_at", -1)]


@app.delete("/api/admin/messages/{message_id}")
def admin_delete_message(message_id: str, admin=Depends(admin_only)):
    r = contacts.delete_one({"_id": to_oid(message_id)})
    if r.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Message not found")
    return {"ok": True}


# ================================================================ serve the website too
# Must stay LAST. Lets you open the whole site at http://127.0.0.1:8000/homepage.html
FRONTEND_DIR = Path(__file__).resolve().parent.parent
if (FRONTEND_DIR / "homepage.html").exists():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="site")