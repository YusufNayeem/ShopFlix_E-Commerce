"""schemas.py - describes what JSON the API accepts. FastAPI validates automatically."""
import re
from typing import List, Literal

from pydantic import BaseModel, EmailStr, Field, field_validator


class SignupIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    email: EmailStr
    password: str = Field(min_length=6, max_length=72)  # bcrypt reads max 72 bytes
    # Anyone may sign up as customer or seller. "admin" is NOT allowed here on purpose:
    # an admin can only be created by seed.py or promoted by another admin.
    role: Literal["customer", "seller"] = "customer"


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)


class ContactIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    subject: str = Field(min_length=1, max_length=120)
    message: str = Field(min_length=10, max_length=2000)


class OrderItemIn(BaseModel):
    product_id: int
    qty: int = Field(ge=1, le=10)
    size: str = Field(default="", max_length=10)
    # NOTE: no price here on purpose - the server looks the price up itself.


class OrderIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    phone: str
    email: EmailStr
    address: str = Field(min_length=3, max_length=300)
    city: str = Field(min_length=1, max_length=40)
    payment_method: Literal["Cash on Delivery", "bKash", "Nagad", "Card"]
    promo: str = Field(default="", max_length=20)
    items: List[OrderItemIn] = Field(min_length=1, max_length=50)

    @field_validator("phone")
    @classmethod
    def check_phone(cls, v: str) -> str:
        v = v.strip()
        if not re.fullmatch(r"(\+?88)?01[3-9]\d{8}", v):
            raise ValueError("Enter a valid Bangladeshi phone number")
        return v


class ProductIn(BaseModel):
    """Used by sellers/admins to create or edit a product."""
    name: str = Field(min_length=2, max_length=80)
    price: int = Field(gt=0, le=10_000_000)
    old: int = Field(default=0, ge=0, le=10_000_000)      # old price (0 = no discount shown)
    cat: Literal["clothing", "watches", "shoes", "bags"]
    img: str = Field(min_length=8, max_length=500)         # image link
    badge: str = Field(default="", max_length=12)          # e.g. "New", "-20%"
    desc: str = Field(default="", max_length=1000)
    stock: int = Field(default=10, ge=0, le=100000)

    @field_validator("img")
    @classmethod
    def check_img(cls, v: str) -> str:
        v = v.strip()
        if not re.match(r"^https?://", v):
            raise ValueError("Image link must start with http:// or https://")
        return v


class RoleIn(BaseModel):
    role: Literal["customer", "seller", "admin"]


class StatusIn(BaseModel):
    status: Literal["Processing", "Shipped", "Delivered", "Cancelled"]
