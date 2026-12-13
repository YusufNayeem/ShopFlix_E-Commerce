"""seed.py - run (python seed.py) to put products + demo accounts in MongoDB. Safe to run many times."""
from datetime import datetime, timezone

from database import create_indexes, products, users
from security import hash_password

PRODUCTS = [
    {"id": 1, "name": "Nike Sports Shoe", "price": 15000, "old": 0, "cat": "shoes",
     "img": "https://static.nike.com/a/images/t_PDP_936_v1/f_auto,q_auto:eco/a13c263c-12b7-499f-9f77-848cd0600cf4/NIKE+INTERACT+RUN.png", "badge": "Hot"},
    {"id": 2, "name": "Gucci G-Timeless Quartz", "price": 50000, "old": 0, "cat": "watches",
     "img": "https://cdn.shopify.com/s/files/1/0721/9897/9877/files/YA1264232-1_24b09015-3c14-4648-821d-29ca8d51c713.jpg?v=1733845662", "badge": "New"},
    {"id": 3, "name": "Chanel Timeless Heart Bag", "price": 799999, "old": 0, "cat": "bags",
     "img": "https://pub-4dbfc253526e4886afcf59000520da9c.r2.dev/2024/05/4571_Chanel_TimelessHeart_Large_White_S_2F_S-768x768.jpg", "badge": ""},
    {"id": 4, "name": "Calvin Klein T-shirt", "price": 1500, "old": 1875, "cat": "clothing",
     "img": "https://www.theodosiadismens.gr/wp-content/uploads/2025/02/J30J327473-yaf-1.png", "badge": "-20%"},
    {"id": 5, "name": "Chanel Eau De Parfum", "price": 25000, "old": 0, "cat": "bags",
     "img": "https://www.chanel.com/images/w_0.51,h_0.51,c_crop/q_auto:good,f_auto,fl_lossy,dpr_1.1/w_1920/n-5-eau-de-parfum-spray-3-4fl-oz--packshot-default-125530-9564912943134.jpg", "badge": ""},
    {"id": 6, "name": "Chanel Paris Les Eaux", "price": 28000, "old": 0, "cat": "bags",
     "img": "https://www.woolworths.co.za/images/elasticera/products/hero/2023-08-22/506259534_125ML_hero.jpg", "badge": "New"},
    {"id": 7, "name": "Adidas Sports Shoe", "price": 15000, "old": 0, "cat": "shoes",
     "img": "https://img2.ans-media.com/i/840x1260/SS23-OBU0KM-99X_F1.webp?v=1732045578", "badge": "Hot"},
    {"id": 8, "name": "Puma Sports Shoe", "price": 20000, "old": 0, "cat": "shoes",
     "img": "https://www.golfposer.com/media/catalog/product/p/u/puma-golf-shoes-gs-x-efekt-black-2024-37920702-1-front.jpg", "badge": ""},
    {"id": 9, "name": "Woodland Boots", "price": 15000, "old": 16700, "cat": "shoes",
     "img": "https://img.drz.lazcdn.com/static/bd/p/e209c63614c4fb71ac68df20eaf1d47a.jpg_720x720q80.jpg", "badge": "-10%"},
]

def make_user(name, email, password, role):
    """Create the user if missing. If it exists, reset its role AND password to the demo values,
    so these three demo accounts always work after running this file."""
    fields = {"name": name, "password_hash": hash_password(password), "role": role}
    result = users.update_one(
        {"email": email},
        {"$set": fields, "$setOnInsert": {"created_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    print(("Created" if result.upserted_id else "Reset  ") + f" {role:8} {email} / {password}")
    return users.find_one({"email": email})


if __name__ == "__main__":
    create_indexes()

    make_user("Demo User", "demo@shopflix.com", "123456", "customer")
    make_user("ShopFlix Admin", "admin@shopflix.com", "admin123", "admin")
    seller = make_user("ShopFlix Official", "seller@shopflix.com", "seller123", "seller")

    for p in PRODUCTS:
        # insert the product only if it does not exist yet (never overwrite a seller's edits)
        products.update_one({"id": p["id"]}, {"$setOnInsert": p}, upsert=True)
        # fill in the newer fields only where they are missing
        extra = {
            "stock": 50,
            "desc": f"Original {p['name']}. Carefully checked before it leaves our store, "
                    "with fast delivery and a 7-day easy return policy.",
            "seller_id": seller["_id"],
            "seller_name": seller["name"],
            "created_at": datetime.now(timezone.utc),
        }
        for field, value in extra.items():
            products.update_one({"id": p["id"], field: {"$exists": False}}, {"$set": {field: value}})
    print(f"Products in database: {products.count_documents({})}")
    print("Seeding finished.")