"""database.py - connects Python to MongoDB Atlas and exposes the collections."""
import os

from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv()  # reads the .env file and puts its values in os.environ

MONGODB_URI = os.getenv("MONGODB_URI")
DB_NAME = os.getenv("DB_NAME", "shopflix")

if not MONGODB_URI:
    raise RuntimeError("MONGODB_URI is missing. Create a .env file (see .env.example).")

# One client is created for the whole app; pymongo manages a connection pool inside it.
client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
db = client[DB_NAME]

# Collections (like tables in SQL). MongoDB creates them automatically on first insert.
users = db["users"]
products = db["products"]
orders = db["orders"]
contacts = db["contacts"]


def create_indexes():
    """Indexes make searching fast. 'unique' makes MongoDB itself reject duplicates."""
    users.create_index("email", unique=True)
    products.create_index("id", unique=True)
    orders.create_index("order_no", unique=True)
    orders.create_index("user_id")
    orders.create_index("items.seller_id")
    products.create_index("seller_id")
