"""security.py - password hashing (bcrypt) and login tokens (JWT)."""
import datetime as dt
import os

import bcrypt
import jwt
from bson import ObjectId
from bson.errors import InvalidId
from dotenv import load_dotenv
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from database import users

load_dotenv()

JWT_SECRET = os.getenv("JWT_SECRET", "dev-only-secret-change-me")
ALGORITHM = "HS256"
TOKEN_DAYS = 7

bearer = HTTPBearer(auto_error=False)  # reads the "Authorization: Bearer <token>" header


def hash_password(password: str) -> str:
    """Turn '123456' into a salted one-way hash. The real password is never stored."""
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed.encode("utf-8"))
    except ValueError:
        return False


def create_token(user_id) -> str:
    """Make a signed token that says 'this is user X' and expires after 7 days."""
    payload = {
        "sub": str(user_id),
        "exp": dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=TOKEN_DAYS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=ALGORITHM)


def current_user(creds: HTTPAuthorizationCredentials = Depends(bearer)):
    """Dependency: put it in a route to make that route login-only."""
    if creds is None:
        raise HTTPException(status_code=401, detail="Please log in first")
    try:
        data = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[ALGORITHM])
        user = users.find_one({"_id": ObjectId(data["sub"])})
    except (jwt.PyJWTError, InvalidId, KeyError):
        raise HTTPException(status_code=401, detail="Session expired. Please log in again")
    if not user:
        raise HTTPException(status_code=401, detail="Account not found")
    return user


def require_role(*roles):
    """Use like:  user = Depends(require_role("admin"))  -> only admins get in (else 403)."""
    def checker(user=Depends(current_user)):
        if user.get("role", "customer") not in roles:
            raise HTTPException(status_code=403, detail="You do not have permission to do this")
        return user
    return checker
