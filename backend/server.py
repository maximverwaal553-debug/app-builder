import asyncio
import base64
import io
import logging
import math
import os
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, Literal, Optional
from zoneinfo import ZoneInfo

import bcrypt
import jwt
from bson import ObjectId
from dotenv import load_dotenv
import uuid
import secrets
from html import escape

import requests
from fastapi import APIRouter, Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, field_validator
from pymongo import ASCENDING, IndexModel
from starlette.concurrency import run_in_threadpool
from starlette.middleware.cors import CORSMiddleware

from PIL import Image, ImageOps

from emailer import send_email
from push import register_push_device, send_push
from storage import APP_NAME, get_object, put_object

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALG = "HS256"
TOKEN_DAYS = 30

INDEXES: dict[str, list[IndexModel]] = {
    "users": [IndexModel([("email", ASCENDING)], name="email_unique", unique=True)],
    "departments": [IndexModel([("company_id", ASCENDING), ("order", ASCENDING)], name="company_order")],
    "checklist_items": [IndexModel([("company_id", ASCENDING), ("department_id", ASCENDING), ("order", ASCENDING)], name="company_deptid_order")],
    "staff": [
        IndexModel([("company_id", ASCENDING), ("created_at", ASCENDING)], name="company_created"),
        IndexModel([("company_id", ASCENDING), ("department_id", ASCENDING)], name="company_deptid"),
    ],
    "companies": [
        IndexModel([("invite_code", ASCENDING)], name="invite_code_unique", unique=True,
                   partialFilterExpression={"invite_code": {"$type": "string"}}),
    ],
    "join_attempts": [
        IndexModel([("key", ASCENDING), ("at", ASCENDING)], name="key_at"),
        IndexModel([("at", ASCENDING)], name="at_ttl", expireAfterSeconds=24 * 3600),
    ],
    "files": [IndexModel([("company_id", ASCENDING), ("storage_path", ASCENDING)], name="company_path")],
    "password_resets": [IndexModel([("user_id", ASCENDING), ("created_at", ASCENDING)], name="user_created")],
    "signoffs": [
        IndexModel([("company_id", ASCENDING), ("staff_id", ASCENDING), ("item_id", ASCENDING)], name="company_staff_item", unique=True),
    ],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logging.getLogger(__name__).error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


# ---------- Mongo helpers ----------
PyObjectId = Annotated[str, BeforeValidator(lambda v: str(v) if isinstance(v, ObjectId) else v)]


class BaseDocument(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    id: Optional[PyObjectId] = Field(default=None, alias="_id")

    @classmethod
    def from_mongo(cls, doc: dict):
        return cls.model_validate(doc)

    def to_mongo(self) -> dict:
        data = self.model_dump(by_alias=True, exclude={"id"})
        for k, v in list(data.items()):
            if k.endswith("_id") and isinstance(v, str) and ObjectId.is_valid(v):
                data[k] = ObjectId(v)
        return data


class Company(BaseDocument):
    name: str
    created_at: str
    background_path: Optional[str] = None
    logo_path: Optional[str] = None
    reminders: Optional[dict] = None
    invite_code: Optional[str] = None
    plan: Literal["free", "plan75", "unlimited"] = "free"


class User(BaseDocument):
    email: str
    password_hash: str
    company_id: PyObjectId
    created_at: str
    token_version: int = 0
    role: Literal["owner", "manager"] = "owner"
    name: str = ""
    removed_at: Optional[str] = None


class PasswordReset(BaseDocument):
    user_id: PyObjectId
    code_hash: str
    expires_at: str
    created_at: str
    attempts: int = 0
    used: bool = False


class Department(BaseDocument):
    company_id: PyObjectId
    name: str
    note: str = ""
    icon: str = "clipboard-list"
    color: int = 0
    order: int = 0
    created_at: str


class ChecklistItem(BaseDocument):
    company_id: PyObjectId
    department_id: PyObjectId
    title: str
    order: int


class Staff(BaseDocument):
    company_id: PyObjectId
    name: str
    department_id: PyObjectId
    created_at: str
    deleted_at: Optional[str] = None
    deleted_by: Optional[str] = None


class Signoff(BaseDocument):
    company_id: PyObjectId
    staff_id: PyObjectId
    item_id: PyObjectId
    signed_at: str
    signed_by: str
    signed_by_name: Optional[str] = None
    note: Optional[str] = None


class FileRecord(BaseDocument):
    company_id: PyObjectId
    storage_path: str
    original_filename: str
    content_type: str
    size: int
    is_deleted: bool = False
    created_at: str


# ---------- Departments: defaults + legacy migration ----------
DEPT_ICONS = {
    "chef-hat", "concierge-bell", "wine", "beer", "coffee", "glass-water", "soup", "pizza",
    "croissant", "cake-slice", "ice-cream-cone", "spray-can", "sparkles", "clipboard-list", "briefcase", "users",
}
PALETTE_SIZE = 6
DEFAULT_DEPARTMENTS = [("keuken", "Keuken", "chef-hat"), ("bediening", "Bediening", "concierge-bell")]
STANDARD_CHECKLIST: dict[str, list[str]] = {
    "keuken": [
        "Persoonlijke hygiëne en handen wassen volgens HACCP",
        "HACCP-principes en kritische controlepunten kennen",
        "Temperatuurregistratie koelingen en vriezers bijhouden",
        "Koelcel beheren volgens FIFO en etiketteren",
        "Allergenen kennen en kruisbesmetting voorkomen",
        "Messen veilig gebruiken, slijpen en opbergen",
        "Mise en place voorbereiden volgens receptuur",
        "Snijtechnieken: brunoise, julienne en chiffonade",
        "Kooktechnieken: braden, pocheren en garen",
        "Goederenontvangst controleren en opslaan",
        "Schoonmaakschema keuken uitvoeren en aftekenen",
        "Afwas en vaatwasser correct bedienen",
    ],
    "bediening": [
        "Gasten ontvangen en naar tafel begeleiden",
        "Tafel dekken volgens huisstijl",
        "Menukaart en gerechten uitleggen",
        "Allergenen uitleggen en doorgeven aan de keuken",
        "Bestelling opnemen in de kassa",
        "Dranken tappen en schenken",
        "Wijn presenteren, openen en serveren",
        "Gerechten serveren en tafels afruimen",
        "Afrekenen: pin, contant en splitsen",
        "Klachten professioneel afhandelen",
        "Reserveringen en telefoon aannemen",
        "Openings- en sluitingsprocedure uitvoeren",
    ],
}


def standard_key(name: str) -> Optional[str]:
    key = name.strip().lower()
    return key if key in STANDARD_CHECKLIST else None


async def add_standard_items(company_id: str, department_id: str, key: str) -> int:
    """Append standard items not yet present (case-insensitive title match). Returns number added."""
    query = {"company_id": ObjectId(company_id), "department_id": ObjectId(department_id)}
    existing = await db.checklist_items.find(query, {"title": 1, "order": 1}).to_list(1000)
    titles = {e["title"].strip().lower() for e in existing}
    order = max((e["order"] for e in existing), default=-1) + 1
    missing = [t for t in STANDARD_CHECKLIST[key] if t.lower() not in titles][: max(0, 200 - len(existing))]
    docs = [ChecklistItem(company_id=company_id, department_id=department_id, title=t, order=order + i).to_mongo() for i, t in enumerate(missing)]
    if docs:
        await db.checklist_items.insert_many(docs)
    return len(docs)


async def create_default_departments(company_id: str, seed_items: bool = False) -> dict[str, str]:
    ids: dict[str, str] = {}
    for i, (key, name, icon) in enumerate(DEFAULT_DEPARTMENTS):
        d = Department(company_id=company_id, name=name, icon=icon, color=i, order=i, created_at=now_iso())
        ids[key] = str((await db.departments.insert_one(d.to_mongo())).inserted_id)
        if seed_items:
            await add_standard_items(company_id, ids[key], key)
    return ids


async def migrate_legacy_departments() -> None:
    """Phase 1 stored department as 'keuken'/'bediening' strings; convert to per-company department docs."""
    for c in await db.companies.find({}, {"_id": 1}).to_list(None):
        cid = c["_id"]
        if await db.departments.count_documents({"company_id": cid}):
            continue
        ids = await create_default_departments(str(cid))
        for key, did in ids.items():
            change = {"$set": {"department_id": ObjectId(did)}, "$unset": {"department": ""}}
            await db.checklist_items.update_many({"company_id": cid, "department": key}, change)
            await db.staff.update_many({"company_id": cid, "department": key}, change)


# ---------- Auth ----------
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def make_token(user_id: str, company_id: str, pwv: int = 0) -> str:
    payload = {"sub": user_id, "cid": company_id, "pwv": pwv, "exp": datetime.now(timezone.utc) + timedelta(days=TOKEN_DAYS)}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)


bearer = HTTPBearer(auto_error=False)


class CurrentUser(BaseModel):
    id: str
    email: str
    company_id: str
    company_name: str
    role: Literal["owner", "manager"] = "owner"
    name: str = ""

    @property
    def display_name(self) -> str:
        return self.name or self.email.split("@")[0]


async def get_current_user(creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer)) -> CurrentUser:
    if not creds:
        raise HTTPException(401, "Niet ingelogd")
    return await user_from_token(creds.credentials)


def current_user(user: "User", company: "Company") -> CurrentUser:
    return CurrentUser(id=user.id, email=user.email, company_id=user.company_id, company_name=company.name, role=user.role, name=user.name)


async def require_owner_tasks(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    if user.role != "owner":
        raise HTTPException(403, "Alleen de hoofdgebruiker kan taken en afdelingen wijzigen")
    return user


async def require_staff_manager(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    if user.role == "owner":
        return user
    c = await db.companies.find_one({"_id": ObjectId(user.company_id)}, {"managers_manage_staff": 1})
    if not (c or {}).get("managers_manage_staff"):
        raise HTTPException(403, "Alleen de hoofdgebruiker kan medewerkers beheren")
    return user


async def require_owner(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    if user.role != "owner":
        raise HTTPException(403, "Alleen de eigenaar kan dit doen")
    return user


async def user_from_token(token: str) -> CurrentUser:
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        raise HTTPException(401, "Sessie verlopen, log opnieuw in")
    doc = await db.users.find_one({"_id": ObjectId(payload["sub"])})
    if not doc:
        raise HTTPException(401, "Account niet gevonden")
    user = User.from_mongo(doc)
    if user.removed_at:
        raise HTTPException(401, "Je hebt geen toegang meer tot deze zaak")
    if payload.get("pwv", 0) != user.token_version:
        raise HTTPException(401, "Sessie verlopen, log opnieuw in")
    company_doc = await db.companies.find_one({"_id": ObjectId(user.company_id)})
    if not company_doc:
        raise HTTPException(401, "Account niet gevonden")
    return current_user(user, Company.from_mongo(company_doc))


class RegisterIn(BaseModel):
    company_name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    name: str = Field(default="", max_length=80)

    @field_validator("company_name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Bedrijfsnaam is verplicht")
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class AuthOut(BaseModel):
    token: str
    user: CurrentUser


app = FastAPI()


@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}


api = APIRouter(prefix="/api")


@api.post("/auth/register", response_model=AuthOut)
async def register(body: RegisterIn):
    email = body.email.lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(400, "Dit e-mailadres is al geregistreerd")
    company = Company(name=body.company_name, created_at=now_iso(), invite_code=new_invite_code())
    company.id = cid = str((await db.companies.insert_one(company.to_mongo())).inserted_id)
    pw_hash = await run_in_threadpool(hash_pw, body.password)
    user = User(email=email, password_hash=pw_hash, company_id=cid, created_at=now_iso(), role="owner", name=body.name.strip())
    try:
        user.id = str((await db.users.insert_one(user.to_mongo())).inserted_id)
    except Exception:
        await db.companies.delete_one({"_id": ObjectId(cid)})
        raise HTTPException(400, "Dit e-mailadres is al geregistreerd")
    await create_default_departments(cid, seed_items=True)
    return AuthOut(token=make_token(user.id, cid), user=current_user(user, company))


# ---------- Team: invite code + leidinggevenden ----------
INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I to avoid typos; 32^8 ≈ 1.1e12 combinations
INVITE_LEN = 8
JOIN_WINDOW_MIN = 15
JOIN_MAX_FAILS_PER_IP = 5
JOIN_MAX_FAILS_PER_EMAIL = 5


def new_invite_code() -> str:
    return "".join(secrets.choice(INVITE_ALPHABET) for _ in range(INVITE_LEN))


def normalize_code(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


class JoinIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    code: str = Field(min_length=1, max_length=20)

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Naam is verplicht")
        return v


JOIN_MAX_FAILS_GLOBAL = 200  # across all clients per window: stops distributed guessing


def client_ip(request: Request) -> str:
    # The ingress sets X-Real-IP and appends the real peer to X-Forwarded-For; the first XFF entry is client-controlled.
    real = request.headers.get("x-real-ip", "").strip()
    if real:
        return real
    fwd = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
    return fwd[-1] if fwd else (request.client.host if request.client else "unknown")


@api.post("/auth/join", response_model=AuthOut)
async def join_company(body: JoinIn, request: Request):
    email = body.email.lower()
    keys = [f"ip:{client_ip(request)}", f"email:{email}"]
    since = datetime.now(timezone.utc) - timedelta(minutes=JOIN_WINDOW_MIN)
    keys.append("global")
    for key, limit in zip(keys, (JOIN_MAX_FAILS_PER_IP, JOIN_MAX_FAILS_PER_EMAIL, JOIN_MAX_FAILS_GLOBAL)):
        if await db.join_attempts.count_documents({"key": key, "at": {"$gt": since}}) >= limit:
            raise HTTPException(429, f"Te veel onjuiste pogingen. Probeer het over {JOIN_WINDOW_MIN} minuten opnieuw.")
    code = normalize_code(body.code)
    cdoc = await db.companies.find_one({"invite_code": code}) if len(code) == INVITE_LEN else None
    if not cdoc:
        now = datetime.now(timezone.utc)
        await db.join_attempts.insert_many([{"key": k, "at": now} for k in keys])
        raise HTTPException(400, "Deze uitnodigingscode klopt niet. Vraag de eigenaar om de juiste code.")
    company = Company.from_mongo(cdoc)
    existing = await db.users.find_one({"email": email})
    if existing and existing.get("removed_at") and str(existing["company_id"]) == company.id:
        # A removed leidinggevende re-joins with a valid code: restore the same account instead of duplicating it.
        u = User.from_mongo(existing)
        version = u.token_version + 1
        await db.users.update_one(
            {"_id": existing["_id"]},
            {"$set": {"removed_at": None, "name": body.name, "password_hash": await run_in_threadpool(hash_pw, body.password), "token_version": version}},
        )
        u.removed_at, u.name, u.token_version = None, body.name, version
        return AuthOut(token=make_token(u.id, company.id, version), user=current_user(u, company))
    if existing:
        raise HTTPException(400, "Dit e-mailadres is al geregistreerd")
    user = User(
        email=email, password_hash=await run_in_threadpool(hash_pw, body.password), company_id=company.id,
        created_at=now_iso(), role="manager", name=body.name,
    )
    try:
        user.id = str((await db.users.insert_one(user.to_mongo())).inserted_id)
    except Exception:
        raise HTTPException(400, "Dit e-mailadres is al geregistreerd")
    return AuthOut(token=make_token(user.id, company.id), user=current_user(user, company))


class MemberOut(BaseModel):
    id: str
    name: str
    email: str
    role: Literal["owner", "manager"]
    created_at: str


class TeamOut(BaseModel):
    invite_code: str
    members: list[MemberOut]


async def team_out(company_id: str) -> TeamOut:
    cid = ObjectId(company_id)
    company = Company.from_mongo(await db.companies.find_one({"_id": cid}))
    code = company.invite_code
    if not code:
        code = await set_new_invite_code(company_id)
    users = [User.from_mongo(d) for d in await db.users.find({"company_id": cid, "removed_at": None}).sort("created_at", 1).to_list(200)]
    users.sort(key=lambda u: (u.role != "owner", u.created_at))
    return TeamOut(
        invite_code=code,
        members=[MemberOut(id=u.id, name=u.name, email=u.email, role=u.role, created_at=u.created_at) for u in users],
    )


async def set_new_invite_code(company_id: str) -> str:
    for _ in range(5):
        code = new_invite_code()
        try:
            await db.companies.update_one({"_id": ObjectId(company_id)}, {"$set": {"invite_code": code}})
            return code
        except Exception:
            continue  # extremely unlikely collision with another company's code
    raise HTTPException(500, "Kon geen nieuwe code maken. Probeer het opnieuw.")


@api.get("/team", response_model=TeamOut)
async def get_team(user: CurrentUser = Depends(get_current_user)):
    # Every leidinggevende of the company may see and share the code; only the owner can change it or remove people.
    return await team_out(user.company_id)


@api.post("/team/code", response_model=TeamOut)
async def regenerate_code(user: CurrentUser = Depends(require_owner)):
    await set_new_invite_code(user.company_id)
    return await team_out(user.company_id)


@api.delete("/team/{member_id}", response_model=TeamOut)
async def remove_member(member_id: str, user: CurrentUser = Depends(require_owner)):
    if not ObjectId.is_valid(member_id):
        raise HTTPException(404, "Leidinggevende niet gevonden")
    doc = await db.users.find_one({"_id": ObjectId(member_id), "company_id": ObjectId(user.company_id), "role": "manager", "removed_at": None})
    if not doc:
        raise HTTPException(404, "Leidinggevende niet gevonden")
    await db.password_resets.delete_many({"user_id": doc["_id"]})
    # Soft remove: sessions end now (removed_at + token_version bump); restorable for RESTORE_DAYS.
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {"removed_at": now_iso()}, "$inc": {"token_version": 1}})
    return await team_out(user.company_id)


class MakeOwnerIn(BaseModel):
    password: str = Field(min_length=1, max_length=128)


@api.post("/team/{member_id}/make-owner", response_model=TeamOut)
async def make_owner(member_id: str, body: MakeOwnerIn, user: CurrentUser = Depends(require_owner)):
    """Transfer the Eigenaar role. A company lock prevents two concurrent transfers; the target is promoted only if it is
    still an active leidinggevende of this company, and the old owner is demoted right after (rolled back on failure)."""
    me = await db.users.find_one({"_id": ObjectId(user.id)})
    if not await run_in_threadpool(check_pw, body.password, me["password_hash"]):
        raise HTTPException(400, "Wachtwoord klopt niet")
    if not ObjectId.is_valid(member_id) or member_id == user.id:
        raise HTTPException(404, "Leidinggevende niet gevonden")
    cid = ObjectId(user.company_id)
    stale = (datetime.now(timezone.utc) - timedelta(seconds=60)).isoformat()
    lock = await db.companies.update_one(
        {"_id": cid, "$or": [{"owner_lock": None}, {"owner_lock": {"$lt": stale}}]}, {"$set": {"owner_lock": now_iso()}}
    )
    if not lock.modified_count:
        raise HTTPException(409, "Er wordt al een hoofdgebruiker overgedragen. Probeer het zo opnieuw.")
    try:
        promoted = await db.users.update_one(
            {"_id": ObjectId(member_id), "company_id": cid, "role": "manager", "removed_at": None}, {"$set": {"role": "owner"}}
        )
        if not promoted.modified_count:
            raise HTTPException(404, "Leidinggevende niet gevonden")
        demoted = await db.users.update_one({"_id": ObjectId(user.id), "company_id": cid, "role": "owner"}, {"$set": {"role": "manager"}})
        if not demoted.modified_count:
            await db.users.update_one({"_id": ObjectId(member_id)}, {"$set": {"role": "manager"}})
            raise HTTPException(409, "Overdragen is niet gelukt. Probeer het opnieuw.")
    finally:
        await db.companies.update_one({"_id": cid}, {"$set": {"owner_lock": None}})
    return await team_out(user.company_id)


@api.post("/team/{member_id}/restore", response_model=TeamOut)
async def restore_member(member_id: str, user: CurrentUser = Depends(require_owner)):
    doc = await db.users.find_one(
        {"_id": ObjectId(member_id), "company_id": ObjectId(user.company_id), "role": "manager", "removed_at": {"$gt": restore_cutoff()}}
    ) if ObjectId.is_valid(member_id) else None
    if not doc:
        raise HTTPException(404, "Deze leidinggevende kan niet meer worden teruggezet")
    # token_version stays bumped, so old sessions remain invalid until they log in again.
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {"removed_at": None}})
    return await team_out(user.company_id)


class ProfileIn(BaseModel):
    name: str = Field(max_length=80)


@api.patch("/auth/me", response_model=CurrentUser)
async def update_profile(body: ProfileIn, user: CurrentUser = Depends(get_current_user)):
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"name": body.name.strip()}})
    return user.model_copy(update={"name": body.name.strip()})


async def migrate_roles() -> None:
    """Accounts from before multi-manager support each own their company."""
    await db.users.update_many({"role": {"$exists": False}}, {"$set": {"role": "owner"}})
    async for c in db.companies.find({"$or": [{"invite_code": None}, {"invite_code": {"$exists": False}}]}, {"_id": 1}):
        await set_new_invite_code(str(c["_id"]))


@api.post("/auth/login", response_model=AuthOut)
async def login(body: LoginIn):
    doc = await db.users.find_one({"email": body.email.lower()})
    if not doc or doc.get("removed_at") or not await run_in_threadpool(check_pw, body.password, doc["password_hash"]):
        raise HTTPException(401, "Onjuist e-mailadres of wachtwoord")
    user = User.from_mongo(doc)
    company = Company.from_mongo(await db.companies.find_one({"_id": ObjectId(user.company_id)}))
    return AuthOut(token=make_token(user.id, user.company_id, user.token_version), user=current_user(user, company))


@api.get("/auth/me", response_model=CurrentUser)
async def me(user: CurrentUser = Depends(get_current_user)):
    return user


# ---------- Password reset / change, account deletion ----------
RESET_MINUTES = 15
RESET_MAX_ATTEMPTS = 5
PasswordField = Annotated[str, Field(min_length=6, max_length=128)]


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    new_password: PasswordField


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: PasswordField


class DeleteAccountIn(BaseModel):
    password: str


BACKGROUND_TASKS: set[asyncio.Task] = set()


def check_pw(pw: str, hashed: str) -> bool:
    return bcrypt.checkpw(pw.encode(), hashed.encode())


def hash_pw(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def reset_email_html(code: str, company: str) -> str:
    c = escape(code)
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F5F1;padding:24px 0">'
        '<tr><td align="center">'
        '<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border-radius:12px;'
        'border:1px solid #E3DFD8;font-family:Arial,Helvetica,sans-serif;color:#1C1C1A">'
        '<tr><td style="background:#2E4F3B;padding:20px 24px;border-radius:12px 12px 0 0;color:#FFFFFF;font-size:18px;font-weight:bold">'
        'Horeca Checklijst</td></tr>'
        '<tr><td style="padding:24px">'
        f'<p style="margin:0 0 12px;font-size:16px">Hallo,</p>'
        f'<p style="margin:0 0 16px;font-size:15px;line-height:22px">Je hebt een nieuw wachtwoord aangevraagd voor het account van '
        f'<strong>{escape(company)}</strong>. Vul deze code in de app in:</p>'
        f'<p style="margin:0 0 16px;font-size:32px;letter-spacing:8px;font-weight:bold;color:#2E4F3B;text-align:center">{c}</p>'
        f'<p style="margin:0 0 8px;font-size:14px;color:#6B6B66">De code is {RESET_MINUTES} minuten geldig en kan één keer worden gebruikt.</p>'
        '<p style="margin:0;font-size:14px;color:#6B6B66">Heb je dit niet aangevraagd? Dan kun je deze e-mail negeren; je wachtwoord blijft ongewijzigd.</p>'
        '</td></tr>'
        '<tr><td style="padding:16px 24px;border-top:1px solid #E3DFD8;font-size:12px;color:#8E8E93">'
        'Verstuurd door Horeca Checklijst. Wij vragen nooit om je wachtwoord via e-mail.</td></tr>'
        '</table></td></tr></table>'
    )


@api.post("/auth/forgot-password")
async def forgot_password(body: ForgotIn):
    """Always returns the same response so it never reveals whether an account exists."""
    generic = {"ok": True, "message": "Als dit e-mailadres bij ons bekend is, ontvang je binnen enkele minuten een code."}
    doc = await db.users.find_one({"email": body.email.lower(), "removed_at": None})
    if doc:
        # Work happens in the background so response time never reveals whether an account exists.
        task = asyncio.create_task(issue_reset_code(User.from_mongo(doc)))
        BACKGROUND_TASKS.add(task)  # keep a strong reference so the email task is never garbage-collected
        task.add_done_callback(BACKGROUND_TASKS.discard)
    return generic


async def issue_reset_code(user: User) -> None:
    now = datetime.now(timezone.utc)
    uid = ObjectId(user.id)
    if await db.password_resets.find_one({"user_id": uid, "created_at": {"$gt": (now - timedelta(seconds=60)).isoformat()}}):
        return  # one email per minute per account
    if await db.password_resets.count_documents({"user_id": uid, "created_at": {"$gt": (now - timedelta(days=1)).isoformat()}}) >= 5:
        return  # daily cap per account
    code = f"{secrets.randbelow(1_000_000):06d}"
    await db.password_resets.update_many({"user_id": uid, "used": False}, {"$set": {"used": True}})
    reset = PasswordReset(
        user_id=user.id, code_hash=await run_in_threadpool(hash_pw, code), created_at=now_iso(),
        expires_at=(now + timedelta(minutes=RESET_MINUTES)).isoformat(),
    )
    reset.id = str((await db.password_resets.insert_one(reset.to_mongo())).inserted_id)
    company = await db.companies.find_one({"_id": ObjectId(user.company_id)}, {"name": 1})
    try:
        await send_email(
            to=[user.email], subject="Je code voor een nieuw wachtwoord",
            html=reset_email_html(code, company["name"] if company else ""), idempotency_key=f"pw-reset-{reset.id}",
        )
    except Exception as exc:
        logging.getLogger(__name__).warning("reset email not sent: %s", getattr(exc, "detail", type(exc).__name__))


@api.post("/auth/reset-password", response_model=AuthOut)
async def reset_password(body: ResetIn):
    invalid = HTTPException(400, "Ongeldige of verlopen code. Vraag een nieuwe code aan.")
    doc = await db.users.find_one({"email": body.email.lower(), "removed_at": None})
    if not doc:
        raise invalid
    user = User.from_mongo(doc)
    rdoc = await db.password_resets.find_one({"user_id": ObjectId(user.id), "used": False}, sort=[("created_at", -1)])
    if not rdoc:
        raise invalid
    reset = PasswordReset.from_mongo(rdoc)
    if reset.expires_at < now_iso() or reset.attempts >= RESET_MAX_ATTEMPTS:
        raise invalid
    if not await run_in_threadpool(check_pw, body.code, reset.code_hash):
        await db.password_resets.update_one({"_id": ObjectId(reset.id)}, {"$inc": {"attempts": 1}})
        raise invalid
    await db.password_resets.update_one({"_id": ObjectId(reset.id)}, {"$set": {"used": True}})
    version = user.token_version + 1
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"password_hash": await run_in_threadpool(hash_pw, body.new_password), "token_version": version}})
    user.token_version = version
    company = Company.from_mongo(await db.companies.find_one({"_id": ObjectId(user.company_id)}))
    return AuthOut(token=make_token(user.id, user.company_id, version), user=current_user(user, company))


@api.post("/auth/change-password", response_model=AuthOut)
async def change_password(body: ChangePasswordIn, user: CurrentUser = Depends(get_current_user)):
    u = User.from_mongo(await db.users.find_one({"_id": ObjectId(user.id)}))
    if not await run_in_threadpool(check_pw, body.current_password, u.password_hash):
        raise HTTPException(400, "Je huidige wachtwoord klopt niet")
    version = u.token_version + 1
    await db.users.update_one({"_id": ObjectId(u.id)}, {"$set": {"password_hash": await run_in_threadpool(hash_pw, body.new_password), "token_version": version}})
    return AuthOut(token=make_token(u.id, u.company_id, version), user=user)


@api.delete("/account")
async def delete_account(body: DeleteAccountIn, user: CurrentUser = Depends(get_current_user)):
    u = User.from_mongo(await db.users.find_one({"_id": ObjectId(user.id)}))
    if not await run_in_threadpool(check_pw, body.password, u.password_hash):
        raise HTTPException(400, "Wachtwoord klopt niet")
    if u.role == "owner":
        await purge_company(user.company_id)
    else:
        # A leidinggevende only removes their own login; the company and its data stay.
        await db.password_resets.delete_many({"user_id": ObjectId(u.id)})
        await db.users.delete_one({"_id": ObjectId(u.id)})
    return {"ok": True}


async def purge_company(company_id: str) -> None:
    """Delete a company and all of its data. The storage service has no delete API, so file records are
    soft-deleted: the objects become unreachable through the app."""
    cid = ObjectId(company_id)
    user_ids = [d["_id"] for d in await db.users.find({"company_id": cid}, {"_id": 1}).to_list(100)]
    await db.signoffs.delete_many({"company_id": cid})
    await db.checklist_items.delete_many({"company_id": cid})
    await db.staff.delete_many({"company_id": cid})
    await db.departments.delete_many({"company_id": cid})
    await db.files.update_many({"company_id": cid}, {"$set": {"is_deleted": True, "deleted_at": now_iso()}})
    await db.password_resets.delete_many({"user_id": {"$in": user_ids}})
    await db.users.delete_many({"company_id": cid})
    await db.companies.delete_one({"_id": cid})


# ---------- Departments ----------
class DepartmentIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    icon: Optional[str] = None

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Naam is verplicht")
        return v


class DepartmentPatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=40)
    note: Optional[str] = Field(default=None, max_length=600)
    icon: Optional[str] = None

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        v = v.strip()
        if not v:
            raise ValueError("Naam is verplicht")
        return v


class DepartmentOut(BaseModel):
    id: str
    name: str
    note: str
    icon: str
    color: int
    order: int
    item_count: int = 0
    staff_count: int = 0
    has_standard: bool = False


def dept_out(d: Department, item_count: int = 0, staff_count: int = 0) -> DepartmentOut:
    return DepartmentOut(
        id=d.id, name=d.name, note=d.note, icon=d.icon, color=d.color, order=d.order,
        item_count=item_count, staff_count=staff_count, has_standard=standard_key(d.name) is not None,
    )


def check_icon(icon: Optional[str]) -> None:
    if icon is not None and icon not in DEPT_ICONS:
        raise HTTPException(422, "Onbekend pictogram")


async def company_departments(cid: str) -> list[Department]:
    docs = await db.departments.find({"company_id": ObjectId(cid)}).sort([("order", 1), ("created_at", 1)]).to_list(200)
    return [Department.from_mongo(d) for d in docs]


async def get_own_department(did: str, cid: str) -> Department:
    if not ObjectId.is_valid(did):
        raise HTTPException(404, "Afdeling niet gevonden")
    doc = await db.departments.find_one({"_id": ObjectId(did), "company_id": ObjectId(cid)})
    if not doc:
        raise HTTPException(404, "Afdeling niet gevonden")
    return Department.from_mongo(doc)


async def count_by(collection, cid: str, field: str) -> dict[str, int]:
    match = {"company_id": ObjectId(cid)}
    if collection == "staff":
        match["deleted_at"] = None  # soft-deleted staff never count
    rows = await db[collection].aggregate([
        {"$match": match},
        {"$group": {"_id": f"${field}", "n": {"$sum": 1}}},
    ]).to_list(1000)
    return {str(r["_id"]): r["n"] for r in rows}


@api.get("/departments", response_model=list[DepartmentOut])
async def list_departments(user: CurrentUser = Depends(get_current_user)):
    items = await count_by("checklist_items", user.company_id, "department_id")
    staff = await count_by("staff", user.company_id, "department_id")
    return [dept_out(d, items.get(d.id, 0), staff.get(d.id, 0)) for d in await company_departments(user.company_id)]


@api.post("/departments", response_model=DepartmentOut)
async def create_department(body: DepartmentIn, user: CurrentUser = Depends(require_owner_tasks)):
    check_icon(body.icon)
    existing = await company_departments(user.company_id)
    if len(existing) >= 20:
        raise HTTPException(400, "Je kunt maximaal 20 afdelingen aanmaken")
    if any(d.name.lower() == body.name.lower() for d in existing):
        raise HTTPException(400, "Er bestaat al een afdeling met deze naam")
    d = Department(
        company_id=user.company_id, name=body.name, icon=body.icon or "clipboard-list",
        color=len(existing) % PALETTE_SIZE, order=(max((x.order for x in existing), default=-1) + 1), created_at=now_iso(),
    )
    d.id = str((await db.departments.insert_one(d.to_mongo())).inserted_id)
    return dept_out(d)


@api.get("/departments/{dept_id}", response_model=DepartmentOut)
async def get_department(dept_id: str, user: CurrentUser = Depends(get_current_user)):
    d = await get_own_department(dept_id, user.company_id)
    cid = ObjectId(user.company_id)
    return dept_out(
        d,
        await db.checklist_items.count_documents({"company_id": cid, "department_id": ObjectId(d.id)}),
        await db.staff.count_documents({"company_id": cid, "department_id": ObjectId(d.id), "deleted_at": None}),
    )


@api.patch("/departments/{dept_id}", response_model=DepartmentOut)
async def update_department(dept_id: str, body: DepartmentPatch, user: CurrentUser = Depends(require_owner_tasks)):
    d = await get_own_department(dept_id, user.company_id)
    check_icon(body.icon)
    changes = body.model_dump(exclude_none=True)
    if "note" in changes:
        changes["note"] = changes["note"].strip()
    if "name" in changes:
        others = [x for x in await company_departments(user.company_id) if x.id != d.id]
        if any(x.name.lower() == changes["name"].lower() for x in others):
            raise HTTPException(400, "Er bestaat al een afdeling met deze naam")
    if changes:
        await db.departments.update_one({"_id": ObjectId(d.id), "company_id": ObjectId(user.company_id)}, {"$set": changes})
    return await get_department(dept_id, user)


@api.delete("/departments/{dept_id}")
async def delete_department(dept_id: str, user: CurrentUser = Depends(require_owner_tasks)):
    d = await get_own_department(dept_id, user.company_id)
    cid, did = ObjectId(user.company_id), ObjectId(d.id)
    staff_count = await db.staff.count_documents({"company_id": cid, "department_id": did, "deleted_at": None})
    if staff_count:
        word = "is nog 1 medewerker" if staff_count == 1 else f"zijn nog {staff_count} medewerkers"
        raise HTTPException(
            409,
            f"Er {word} gekoppeld aan {d.name}. Verplaats ze eerst naar een andere afdeling (via hun profiel) of verwijder ze.",
        )
    item_ids = [i["_id"] for i in await db.checklist_items.find({"company_id": cid, "department_id": did}, {"_id": 1}).to_list(1000)]
    if item_ids:
        await db.signoffs.delete_many({"company_id": cid, "item_id": {"$in": item_ids}})
    await db.checklist_items.delete_many({"company_id": cid, "department_id": did})
    await db.departments.delete_one({"_id": did, "company_id": cid})
    return {"ok": True}


# ---------- Checklist items ----------
class ItemIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)

    @field_validator("title")
    @classmethod
    def strip_title(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Omschrijving is verplicht")
        return v


class ItemOrderIn(BaseModel):
    item_ids: list[str]


class ChecklistItemOut(BaseModel):
    id: str
    department_id: str
    title: str
    order: int


def item_out(i: ChecklistItem) -> ChecklistItemOut:
    return ChecklistItemOut(id=i.id, department_id=i.department_id, title=i.title, order=i.order)


async def department_items(cid: str, did: str) -> list[ChecklistItem]:
    docs = await db.checklist_items.find({"company_id": ObjectId(cid), "department_id": ObjectId(did)}).sort("order", 1).to_list(1000)
    return [ChecklistItem.from_mongo(d) for d in docs]


async def get_own_item(item_id: str, cid: str) -> ChecklistItem:
    if not ObjectId.is_valid(item_id):
        raise HTTPException(404, "Taak niet gevonden")
    doc = await db.checklist_items.find_one({"_id": ObjectId(item_id), "company_id": ObjectId(cid)})
    if not doc:
        raise HTTPException(404, "Taak niet gevonden")
    return ChecklistItem.from_mongo(doc)


@api.get("/departments/{dept_id}/items", response_model=list[ChecklistItemOut])
async def list_items(dept_id: str, user: CurrentUser = Depends(get_current_user)):
    d = await get_own_department(dept_id, user.company_id)
    return [item_out(i) for i in await department_items(user.company_id, d.id)]


@api.post("/departments/{dept_id}/items", response_model=ChecklistItemOut)
async def create_item(dept_id: str, body: ItemIn, user: CurrentUser = Depends(require_owner_tasks)):
    d = await get_own_department(dept_id, user.company_id)
    items = await department_items(user.company_id, d.id)
    if len(items) >= 200:
        raise HTTPException(400, "Maximaal 200 taken per afdeling")
    i = ChecklistItem(company_id=user.company_id, department_id=d.id, title=body.title, order=(max((x.order for x in items), default=-1) + 1))
    i.id = str((await db.checklist_items.insert_one(i.to_mongo())).inserted_id)
    return item_out(i)


@api.patch("/items/{item_id}", response_model=ChecklistItemOut)
async def update_item(item_id: str, body: ItemIn, user: CurrentUser = Depends(require_owner_tasks)):
    i = await get_own_item(item_id, user.company_id)
    await db.checklist_items.update_one({"_id": ObjectId(i.id), "company_id": ObjectId(user.company_id)}, {"$set": {"title": body.title}})
    i.title = body.title
    return item_out(i)


@api.delete("/items/{item_id}")
async def delete_item(item_id: str, user: CurrentUser = Depends(require_owner_tasks)):
    i = await get_own_item(item_id, user.company_id)
    cid = ObjectId(user.company_id)
    await db.signoffs.delete_many({"company_id": cid, "item_id": ObjectId(i.id)})
    await db.checklist_items.delete_one({"_id": ObjectId(i.id), "company_id": cid})
    return {"ok": True}


@api.post("/departments/{dept_id}/items/standard")
async def add_standard(dept_id: str, user: CurrentUser = Depends(require_owner_tasks)):
    d = await get_own_department(dept_id, user.company_id)
    key = standard_key(d.name)
    if not key:
        raise HTTPException(400, "Standaardtaken zijn alleen beschikbaar voor Keuken en Bediening")
    return {"added": await add_standard_items(user.company_id, d.id, key)}


@api.put("/departments/{dept_id}/items/order", response_model=list[ChecklistItemOut])
async def reorder_items(dept_id: str, body: ItemOrderIn, user: CurrentUser = Depends(require_owner_tasks)):
    d = await get_own_department(dept_id, user.company_id)
    items = await department_items(user.company_id, d.id)
    if sorted(body.item_ids) != sorted(i.id for i in items):
        raise HTTPException(400, "De volgorde komt niet overeen met de taken van deze afdeling")
    cid = ObjectId(user.company_id)
    for pos, iid in enumerate(body.item_ids):
        await db.checklist_items.update_one({"_id": ObjectId(iid), "company_id": cid}, {"$set": {"order": pos}})
    return [item_out(i) for i in await department_items(user.company_id, d.id)]


# ---------- Staff ----------
class StaffIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    department_id: str

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Naam is verplicht")
        return v


class StaffPatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    department_id: Optional[str] = None

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        v = v.strip()
        if not v:
            raise ValueError("Naam is verplicht")
        return v


class StaffOut(BaseModel):
    id: str
    name: str
    department_id: str
    created_at: str
    completed: int
    total: int
    percent: int
    completed_at: Optional[str] = None  # date of the last sign-off once 100% is reached


class StaffItemOut(BaseModel):
    id: str
    title: str
    order: int
    signed_off: bool
    signed_at: Optional[str] = None
    signed_by: Optional[str] = None
    signed_by_name: Optional[str] = None
    note: Optional[str] = None


class StaffDetailOut(StaffOut):
    department: DepartmentOut
    items: list[StaffItemOut]


class ToggleIn(BaseModel):
    checked: bool


def pct(done: int, total: int) -> int:
    return round(done * 100 / total) if total else 0


async def item_ids_by_dept(cid: str) -> dict[str, set[str]]:
    result: dict[str, set[str]] = {d.id: set() for d in await company_departments(cid)}
    for doc in await db.checklist_items.find({"company_id": ObjectId(cid)}, {"_id": 1, "department_id": 1}).to_list(10000):
        result.setdefault(str(doc["department_id"]), set()).add(str(doc["_id"]))
    return result


async def staff_list_out(cid: str) -> list[StaffOut]:
    staff = [Staff.from_mongo(d) for d in await db.staff.find({"company_id": ObjectId(cid), "deleted_at": None}).sort("created_at", 1).to_list(5000)]
    ids_by_dept = await item_ids_by_dept(cid)
    signoffs = [Signoff.from_mongo(d) for d in await db.signoffs.find({"company_id": ObjectId(cid)}).to_list(100000)]
    done_by_staff: dict[str, dict[str, str]] = {}
    for s in signoffs:
        done_by_staff.setdefault(s.staff_id, {})[s.item_id] = s.signed_at
    out = []
    for s in staff:
        valid = ids_by_dept.get(s.department_id, set())
        mine = {k: v for k, v in done_by_staff.get(s.id, {}).items() if k in valid}
        done = len(mine)
        completed_at = max(mine.values()) if valid and done == len(valid) else None
        out.append(StaffOut(
            id=s.id, name=s.name, department_id=s.department_id, created_at=s.created_at, completed=done,
            total=len(valid), percent=pct(done, len(valid)), completed_at=completed_at,
        ))
    return out


async def get_own_staff(staff_id: str, cid: str) -> Staff:
    if not ObjectId.is_valid(staff_id):
        raise HTTPException(404, "Medewerker niet gevonden")
    doc = await db.staff.find_one({"_id": ObjectId(staff_id), "company_id": ObjectId(cid), "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Medewerker niet gevonden")
    return Staff.from_mongo(doc)


async def staff_detail_out(s: Staff, cid: str) -> StaffDetailOut:
    dept = await get_own_department(s.department_id, cid)
    items = await department_items(cid, dept.id)
    signoffs = {
        so.item_id: so
        for so in (Signoff.from_mongo(d) for d in await db.signoffs.find({"company_id": ObjectId(cid), "staff_id": ObjectId(s.id)}).to_list(1000))
    }
    out_items = [
        StaffItemOut(
            id=i.id, title=i.title, order=i.order, signed_off=i.id in signoffs,
            signed_at=signoffs[i.id].signed_at if i.id in signoffs else None,
            signed_by=signoffs[i.id].signed_by if i.id in signoffs else None,
            signed_by_name=(signoffs[i.id].signed_by_name or signoffs[i.id].signed_by.split("@")[0]) if i.id in signoffs else None,
            note=signoffs[i.id].note if i.id in signoffs else None,
        )
        for i in items
    ]
    done = sum(1 for i in out_items if i.signed_off)
    completed_at = max(i.signed_at for i in out_items if i.signed_at) if items and done == len(items) else None
    return StaffDetailOut(
        id=s.id, name=s.name, department_id=s.department_id, created_at=s.created_at, completed=done, total=len(items),
        completed_at=completed_at,
        percent=pct(done, len(items)),
        department=dept_out(dept, len(items), await db.staff.count_documents({"company_id": ObjectId(cid), "department_id": ObjectId(dept.id), "deleted_at": None})),
        items=out_items,
    )


@api.get("/staff", response_model=list[StaffOut])
async def list_staff(user: CurrentUser = Depends(get_current_user)):
    return await staff_list_out(user.company_id)


# ---------- Plan & staff limit ----------
PLANS = {
    "free": {"label": "Gratis plan", "limit": 39},
    "plan75": {"label": "Plan 75", "limit": 74},
    "unlimited": {"label": "Plan Onbeperkt", "limit": None},
}
PRODUCTS = [  # one-time (non-consumable) purchases; ids must match App Store Connect / Google Play / payment provider
    {"id": "plan75", "plan": "plan75", "title": "Plan 75", "price": "€10", "description": "Tot 74 medewerkers, eenmalige aankoop", "from": ["free"]},
    {"id": "unlimited", "plan": "unlimited", "title": "Plan Onbeperkt", "price": "€15", "description": "Onbeperkt medewerkers, eenmalige aankoop", "from": ["free"]},
    {"id": "upgrade_unlimited", "plan": "unlimited", "title": "Upgrade naar Onbeperkt", "price": "€5", "description": "Van Plan 75 naar Onbeperkt (samen €15)", "from": ["plan75"]},
]


async def company_plan(company_id: str) -> str:
    doc = await db.companies.find_one({"_id": ObjectId(company_id)}, {"plan": 1})
    return (doc or {}).get("plan") or "free"


async def active_staff_count(company_id: str) -> int:
    return await db.staff.count_documents({"company_id": ObjectId(company_id), "deleted_at": None})


async def ensure_staff_capacity(company_id: str) -> None:
    """Server-side limit: companies already over it keep their staff but cannot add/restore more."""
    plan = await company_plan(company_id)
    limit = PLANS[plan]["limit"]
    if limit is not None and await active_staff_count(company_id) >= limit:
        raise HTTPException(402, f"Je {PLANS[plan]['label'].lower() if plan == 'free' else PLANS[plan]['label']} heeft ruimte voor {limit} medewerkers.")


class ProductOut(BaseModel):
    id: str
    title: str
    price: str
    description: str


class PlanOut(BaseModel):
    plan: Literal["free", "plan75", "unlimited"]
    label: str
    limit: Optional[int]
    active_staff: int
    can_purchase: bool
    products: list[ProductOut]


@api.get("/plan", response_model=PlanOut)
async def get_plan(user: CurrentUser = Depends(get_current_user)):
    plan = await company_plan(user.company_id)
    return PlanOut(
        plan=plan, label=PLANS[plan]["label"], limit=PLANS[plan]["limit"], active_staff=await active_staff_count(user.company_id),
        can_purchase=True,  # every leidinggevende may upgrade; the plan belongs to the company
        products=[ProductOut(**{k: p[k] for k in ("id", "title", "price", "description")}) for p in PRODUCTS if plan in p["from"]],
    )


PLAN_RANK = {"free": 0, "plan75": 1, "unlimited": 2}


async def set_company_plan(company_id: str, plan: str, source: str) -> None:
    """Single place that changes a company's plan (purchase verification or the admin script)."""
    if plan not in PLANS:
        raise ValueError(f"unknown plan {plan}")
    await db.companies.update_one(
        {"_id": ObjectId(company_id)}, {"$set": {"plan": plan, "plan_source": source, "plan_updated_at": now_iso()}}
    )


async def verify_purchases_with_provider(company_id: str) -> Optional[str]:
    """Ask the payment provider which products this company (app user id = company id) owns; return the best plan.
    Not connected yet: App Store / Google Play via RevenueCat will be plugged in here."""
    raise HTTPException(501, "Upgraden via de App Store en Google Play komt binnenkort beschikbaar.")


@api.post("/plan/verify", response_model=PlanOut)
async def verify_plan(user: CurrentUser = Depends(get_current_user)):
    """Called by the app after a purchase or 'Aankopen herstellen'. The plan is only raised after server-side verification."""
    verified = await verify_purchases_with_provider(user.company_id)
    current = await company_plan(user.company_id)
    if verified and PLAN_RANK[verified] > PLAN_RANK[current]:
        await set_company_plan(user.company_id, verified, "purchase")
    return await get_plan(user)


@api.post("/staff", response_model=StaffOut)
async def create_staff(body: StaffIn, user: CurrentUser = Depends(require_staff_manager)):
    d = await get_own_department(body.department_id, user.company_id)
    await ensure_staff_capacity(user.company_id)
    s = Staff(company_id=user.company_id, name=body.name, department_id=d.id, created_at=now_iso())
    s.id = str((await db.staff.insert_one(s.to_mongo())).inserted_id)
    total = len((await item_ids_by_dept(user.company_id)).get(d.id, set()))
    return StaffOut(id=s.id, name=s.name, department_id=d.id, created_at=s.created_at, completed=0, total=total, percent=0)


@api.get("/staff/{staff_id}", response_model=StaffDetailOut)
async def get_staff(staff_id: str, user: CurrentUser = Depends(get_current_user)):
    return await staff_detail_out(await get_own_staff(staff_id, user.company_id), user.company_id)


@api.patch("/staff/{staff_id}", response_model=StaffDetailOut)
async def update_staff(staff_id: str, body: StaffPatch, user: CurrentUser = Depends(require_staff_manager)):
    s = await get_own_staff(staff_id, user.company_id)
    changes: dict = {}
    if body.name is not None:
        changes["name"] = body.name
    if body.department_id is not None:
        changes["department_id"] = ObjectId((await get_own_department(body.department_id, user.company_id)).id)
    if changes:
        await db.staff.update_one({"_id": ObjectId(s.id), "company_id": ObjectId(user.company_id)}, {"$set": changes})
    return await get_staff(staff_id, user)


@api.delete("/staff/{staff_id}")
async def delete_staff(staff_id: str, user: CurrentUser = Depends(require_staff_manager)):
    s = await get_own_staff(staff_id, user.company_id)
    # Soft delete: sign-offs stay so the person can be restored within RESTORE_DAYS.
    await db.staff.update_one(
        {"_id": ObjectId(s.id), "company_id": ObjectId(user.company_id)}, {"$set": {"deleted_at": now_iso(), "deleted_by": user.display_name}}
    )
    return {"ok": True}


class RestoreStaffIn(BaseModel):
    department_id: Optional[str] = None


@api.post("/staff/{staff_id}/restore", response_model=StaffOut)
async def restore_staff(staff_id: str, body: RestoreStaffIn, user: CurrentUser = Depends(require_staff_manager)):
    cid = ObjectId(user.company_id)
    doc = await db.staff.find_one({"_id": ObjectId(staff_id), "company_id": cid, "deleted_at": {"$ne": None}}) if ObjectId.is_valid(staff_id) else None
    if not doc or Staff.from_mongo(doc).deleted_at < restore_cutoff():
        raise HTTPException(404, "Deze medewerker kan niet meer worden teruggezet")
    s = Staff.from_mongo(doc)
    await ensure_staff_capacity(user.company_id)
    changes: dict = {"deleted_at": None, "deleted_by": None}
    if body.department_id:
        changes["department_id"] = ObjectId((await get_own_department(body.department_id, user.company_id)).id)
    elif not await db.departments.find_one({"_id": ObjectId(s.department_id), "company_id": cid}):
        raise HTTPException(409, "De afdeling van deze medewerker bestaat niet meer. Kies een afdeling.")
    await db.staff.update_one({"_id": ObjectId(s.id), "company_id": cid}, {"$set": changes})
    return next(r for r in await staff_list_out(user.company_id) if r.id == s.id)


# ---------- Recent verwijderd (30 days) ----------
RESTORE_DAYS = 30


def restore_cutoff() -> str:
    return (datetime.now(timezone.utc) - timedelta(days=RESTORE_DAYS)).isoformat()


def days_left(deleted_at: str) -> int:
    expires = datetime.fromisoformat(deleted_at) + timedelta(days=RESTORE_DAYS)
    return max(0, math.ceil((expires - datetime.now(timezone.utc)).total_seconds() / 86400))


class TrashStaffOut(BaseModel):
    id: str
    name: str
    department_id: str
    department_name: Optional[str] = None
    deleted_at: str
    deleted_by: Optional[str] = None
    days_left: int


class TrashMemberOut(BaseModel):
    id: str
    name: str
    email: str
    deleted_at: str
    days_left: int


class TrashOut(BaseModel):
    staff: list[TrashStaffOut]
    members: list[TrashMemberOut]


@api.get("/trash", response_model=TrashOut)
async def get_trash(user: CurrentUser = Depends(get_current_user)):
    await purge_expired(user.company_id)
    cid, cutoff = ObjectId(user.company_id), restore_cutoff()
    depts = {d.id: d.name for d in await company_departments(user.company_id)}
    staff = [Staff.from_mongo(d) for d in await db.staff.find({"company_id": cid, "deleted_at": {"$gt": cutoff}}).sort("deleted_at", -1).to_list(500)]
    members: list[TrashMemberOut] = []
    if user.role == "owner":  # only the owner sees removed leidinggevenden
        for d in await db.users.find({"company_id": cid, "removed_at": {"$gt": cutoff}}).sort("removed_at", -1).to_list(200):
            u = User.from_mongo(d)
            members.append(TrashMemberOut(id=u.id, name=u.name, email=u.email, deleted_at=u.removed_at, days_left=days_left(u.removed_at)))
    return TrashOut(
        staff=[
            TrashStaffOut(
                id=s.id, name=s.name, department_id=s.department_id, department_name=depts.get(s.department_id),
                deleted_at=s.deleted_at, deleted_by=s.deleted_by, days_left=days_left(s.deleted_at),
            )
            for s in staff
        ],
        members=members,
    )


async def purge_expired(company_id: str) -> None:
    """Permanently delete this company's people that have been in 'Recent verwijderd' longer than RESTORE_DAYS.
    Runs only when a leidinggevende of the company opens 'Recent verwijderd' (no automatic background deletion);
    expired entries are already hidden and can't be restored because every query filters on the cutoff."""
    cutoff, cid = restore_cutoff(), ObjectId(company_id)
    for d in await db.staff.find({"company_id": cid, "deleted_at": {"$ne": None, "$lt": cutoff}}, {"_id": 1, "company_id": 1}).to_list(1000):
        await db.signoffs.delete_many({"company_id": d["company_id"], "staff_id": d["_id"]})
        await db.staff.delete_one({"_id": d["_id"]})
    for d in await db.users.find({"company_id": cid, "removed_at": {"$ne": None, "$lt": cutoff}, "role": "manager"}, {"_id": 1}).to_list(1000):
        await db.password_resets.delete_many({"user_id": d["_id"]})
        await db.users.delete_one({"_id": d["_id"]})


@api.put("/staff/{staff_id}/items/{item_id}", response_model=StaffDetailOut)
async def toggle_item(staff_id: str, item_id: str, body: ToggleIn, user: CurrentUser = Depends(get_current_user)):
    s = await get_own_staff(staff_id, user.company_id)
    cid = ObjectId(user.company_id)
    if not ObjectId.is_valid(item_id) or not await db.checklist_items.find_one(
        {"_id": ObjectId(item_id), "company_id": cid, "department_id": ObjectId(s.department_id)}
    ):
        raise HTTPException(404, "Taak niet gevonden")
    key = {"company_id": cid, "staff_id": ObjectId(s.id), "item_id": ObjectId(item_id)}
    if body.checked:
        so = Signoff(company_id=user.company_id, staff_id=s.id, item_id=item_id, signed_at=now_iso(), signed_by=user.email, signed_by_name=user.display_name)
        await db.signoffs.update_one(key, {"$setOnInsert": so.to_mongo()}, upsert=True)
    else:
        await db.signoffs.delete_one(key)
    return await staff_detail_out(s, user.company_id)


class NoteIn(BaseModel):
    note: str = Field(max_length=300)


@api.put("/staff/{staff_id}/items/{item_id}/note", response_model=StaffDetailOut)
async def set_signoff_note(staff_id: str, item_id: str, body: NoteIn, user: CurrentUser = Depends(get_current_user)):
    s = await get_own_staff(staff_id, user.company_id)
    if not ObjectId.is_valid(item_id):
        raise HTTPException(404, "Taak niet gevonden")
    note = body.note.strip() or None
    res = await db.signoffs.update_one(
        {"company_id": ObjectId(user.company_id), "staff_id": ObjectId(s.id), "item_id": ObjectId(item_id)}, {"$set": {"note": note}}
    )
    if not res.matched_count:
        raise HTTPException(400, "Teken de taak eerst af om een notitie toe te voegen")
    return await staff_detail_out(s, user.company_id)


# ---------- Overview ----------
class DeptStats(BaseModel):
    id: str
    name: str
    icon: str
    color: int
    staff_count: int
    item_count: int
    percent: int
    completed_staff: int


class OverviewOut(BaseModel):
    company_name: str
    total_staff: int
    overall_percent: int
    departments: list[DeptStats]


@api.get("/overview", response_model=OverviewOut)
async def overview(user: CurrentUser = Depends(get_current_user)):
    staff = await staff_list_out(user.company_id)
    ids_by_dept = await item_ids_by_dept(user.company_id)
    depts = []
    for d in await company_departments(user.company_id):
        rows = [r for r in staff if r.department_id == d.id]
        done, total = sum(r.completed for r in rows), sum(r.total for r in rows)
        depts.append(DeptStats(
            id=d.id, name=d.name, icon=d.icon, color=d.color, staff_count=len(rows), item_count=len(ids_by_dept.get(d.id, set())),
            percent=pct(done, total), completed_staff=sum(1 for r in rows if r.total and r.completed == r.total),
        ))
    return OverviewOut(
        company_name=user.company_name,
        total_staff=len(staff),
        overall_percent=pct(sum(r.completed for r in staff), sum(r.total for r in staff)),
        departments=depts,
    )


# ---------- Settings: background photo, logo, reminders ----------
IMAGE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
MAX_IMAGE_BYTES = 10 * 1024 * 1024
IMAGE_KINDS = {"background": ("background_path", "backgrounds"), "logo": ("logo_path", "logos")}


class ReminderSettings(BaseModel):
    enabled: bool = False
    frequency: Literal["daily", "weekly"] = "weekly"
    weekday: int = Field(default=0, ge=0, le=6)  # 0 = maandag
    time: str = Field(default="09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    timezone: str = "Europe/Amsterdam"

    @field_validator("timezone")
    @classmethod
    def valid_tz(cls, v: str) -> str:
        try:
            ZoneInfo(v)
        except Exception:
            raise ValueError("Onbekende tijdzone")
        return v


class SettingsOut(BaseModel):
    company_name: str
    email: str
    name: str = ""
    role: Literal["owner", "manager"] = "owner"
    background_url: Optional[str] = None
    logo_url: Optional[str] = None
    reminders: ReminderSettings
    managers_manage_staff: bool = False


async def settings_out(user: CurrentUser) -> SettingsOut:
    company = Company.from_mongo(await db.companies.find_one({"_id": ObjectId(user.company_id)}))
    return SettingsOut(
        company_name=company.name, email=user.email, name=user.name, role=user.role,
        managers_manage_staff=bool((await db.companies.find_one({"_id": ObjectId(user.company_id)}, {"managers_manage_staff": 1}) or {}).get("managers_manage_staff")),
        background_url=f"/api/files/{company.background_path}" if company.background_path else None,
        logo_url=f"/api/files/{company.logo_path}" if company.logo_path else None,
        reminders=ReminderSettings(**company.reminders) if company.reminders else ReminderSettings(),
    )


class StaffPermissionIn(BaseModel):
    managers_manage_staff: bool


@api.put("/settings/staff-permission", response_model=SettingsOut)
async def set_staff_permission(body: StaffPermissionIn, user: CurrentUser = Depends(require_owner)):
    await db.companies.update_one({"_id": ObjectId(user.company_id)}, {"$set": {"managers_manage_staff": body.managers_manage_staff}})
    return await settings_out(user)


@api.get("/settings", response_model=SettingsOut)
async def get_settings(user: CurrentUser = Depends(get_current_user)):
    return await settings_out(user)


async def store_company_image(kind: str, file: UploadFile, user: CurrentUser) -> SettingsOut:
    field, folder = IMAGE_KINDS[kind]
    content_type = (file.content_type or "").lower()
    if content_type not in IMAGE_TYPES:
        raise HTTPException(415, "Kies een afbeelding (JPG, PNG of WEBP)")
    data = await file.read()
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "De afbeelding is te groot (maximaal 10 MB)")
    path = f"{APP_NAME}/{folder}/{user.company_id}/{uuid.uuid4()}.{IMAGE_TYPES[content_type]}"
    try:
        result = await run_in_threadpool(put_object, path, data, content_type)
    except requests.HTTPError as exc:
        code = exc.response.status_code if exc.response is not None else 0
        logging.getLogger(__name__).error("%s upload failed: %s", kind, code)
        if code == 402:
            raise HTTPException(402, "Opslag is tijdelijk niet beschikbaar. Probeer het later opnieuw.")
        raise HTTPException(502, "Uploaden mislukt. Probeer het later opnieuw.")
    except Exception as exc:
        logging.getLogger(__name__).error("%s upload failed: %s", kind, type(exc).__name__)
        raise HTTPException(502, "Uploaden mislukt. Probeer het later opnieuw.")
    rec = FileRecord(
        company_id=user.company_id, storage_path=result["path"], original_filename=file.filename or kind,
        content_type=content_type, size=result.get("size", len(data)), created_at=now_iso(),
    )
    await db.files.insert_one(rec.to_mongo())
    await clear_company_image(kind, user.company_id)
    await db.companies.update_one({"_id": ObjectId(user.company_id)}, {"$set": {field: result["path"]}})
    return await settings_out(user)


async def clear_company_image(kind: str, company_id: str) -> None:
    field, _ = IMAGE_KINDS[kind]
    cid = ObjectId(company_id)
    old = await db.companies.find_one({"_id": cid}, {field: 1})
    if old and old.get(field):
        await db.files.update_one({"company_id": cid, "storage_path": old[field]}, {"$set": {"is_deleted": True}})
    await db.companies.update_one({"_id": cid}, {"$set": {field: None}})


@api.post("/settings/background", response_model=SettingsOut)
async def upload_background(file: UploadFile = File(...), user: CurrentUser = Depends(require_owner)):
    return await store_company_image("background", file, user)


@api.delete("/settings/background", response_model=SettingsOut)
async def remove_background(user: CurrentUser = Depends(require_owner)):
    await clear_company_image("background", user.company_id)
    return await settings_out(user)


@api.post("/settings/logo", response_model=SettingsOut)
async def upload_logo(file: UploadFile = File(...), user: CurrentUser = Depends(require_owner)):
    return await store_company_image("logo", file, user)


@api.delete("/settings/logo", response_model=SettingsOut)
async def remove_logo(user: CurrentUser = Depends(require_owner)):
    await clear_company_image("logo", user.company_id)
    return await settings_out(user)


@api.get("/settings/logo/data-uri")
async def logo_data_uri(user: CurrentUser = Depends(get_current_user)):
    """The certificate PDF is rendered offline on the phone, so it gets the logo inline."""
    company = Company.from_mongo(await db.companies.find_one({"_id": ObjectId(user.company_id)}))
    if not company.logo_path:
        return {"data_uri": None}
    doc = await db.files.find_one({"company_id": ObjectId(user.company_id), "storage_path": company.logo_path, "is_deleted": False})
    if not doc:
        return {"data_uri": None}
    try:
        data, _ = await run_in_threadpool(get_object, company.logo_path)
    except Exception:
        raise HTTPException(502, "Logo kon niet worden geladen")
    try:
        faded = await run_in_threadpool(fade_logo, data)
    except Exception:
        raise HTTPException(422, "Logo kon niet worden verwerkt")
    return {"data_uri": f"data:image/jpeg;base64,{base64.b64encode(faded).decode()}"}


WATERMARK_STRENGTH = 0.08  # ~8% logo, 92% white: it covers the full page behind the text


def fade_logo(data: bytes) -> bytes:
    """Pre-fade the logo onto white so the certificate never depends on CSS opacity/transparency in the phone's PDF renderer."""
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(data)))
    img.thumbnail((1400, 1400))
    rgba = img.convert("RGBA")
    white = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
    flat = Image.alpha_composite(white, rgba).convert("RGB")
    faded = Image.blend(Image.new("RGB", flat.size, (255, 255, 255)), flat, WATERMARK_STRENGTH)
    out = io.BytesIO()
    faded.save(out, "JPEG", quality=85)
    return out.getvalue()


@api.put("/settings/reminders", response_model=SettingsOut)
async def update_reminders(body: ReminderSettings, user: CurrentUser = Depends(get_current_user)):
    await db.companies.update_one({"_id": ObjectId(user.company_id)}, {"$set": {"reminders": body.model_dump()}})
    return await settings_out(user)


# ---------- Reminders: push via Emergent relay ----------
class PushRegisterIn(BaseModel):
    platform: Literal["ios", "android"]
    device_token: str = Field(min_length=10, max_length=4096)


@api.post("/push/register", status_code=201)
async def push_register(body: PushRegisterIn, user: CurrentUser = Depends(get_current_user)):
    # user_id comes from the session, never from the client.
    await register_push_device(user.id, body.platform, body.device_token)
    return {"status": "registered"}


async def untrained_count(company_id: str) -> tuple[int, int]:
    rows = await staff_list_out(company_id)
    return sum(1 for r in rows if not r.completed_at), len(rows)


def reminder_message(untrained: int) -> str:
    if untrained == 1:
        return "1 medewerker is nog niet volledig opgeleid – ga verder met de inwerklijsten."
    return f"{untrained} medewerkers zijn nog niet volledig opgeleid – ga verder met de inwerklijsten."


async def send_company_reminder(company_id: str, slot: Optional[str] = None) -> str:
    untrained, total = await untrained_count(company_id)
    if total == 0:
        return "no_staff"
    if untrained == 0:
        return "all_trained"
    users = [str(u["_id"]) for u in await db.users.find({"company_id": ObjectId(company_id), "removed_at": None}, {"_id": 1}).to_list(100)]
    await send_push(
        users,
        {"title": "Horeca Checklijst", "message": reminder_message(untrained), "action_url": "/personeel"},
        idempotency_key=f"reminder-{company_id}-{slot}" if slot else None,
    )
    return "sent"


@api.post("/reminders/test")
async def test_reminder(user: CurrentUser = Depends(get_current_user)):
    try:
        status = await send_company_reminder(user.company_id)
    except HTTPException as exc:
        return {"status": "error", "message": exc.detail}
    except Exception as exc:
        logging.getLogger(__name__).warning("test reminder failed: %s", exc)
        return {"status": "error", "message": "Versturen mislukt"}
    untrained, _ = await untrained_count(user.company_id)
    messages = {
        "sent": "Testherinnering verstuurd.",
        "no_staff": "Geen herinnering: je hebt nog geen medewerkers.",
        "all_trained": "Geen herinnering nodig: iedereen is volledig opgeleid.",
    }
    return {"status": status, "message": messages[status], "preview": reminder_message(untrained) if untrained else None}


def reminder_slot(r: ReminderSettings, now_utc: datetime) -> Optional[str]:
    """Return a unique slot id if a reminder is due now (within 30 min after the chosen time), else None."""
    local = now_utc.astimezone(ZoneInfo(r.timezone))
    if r.frequency == "weekly" and local.weekday() != r.weekday:
        return None
    hh, mm = map(int, r.time.split(":"))
    due = local.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if not (due <= local < due + timedelta(minutes=30)):
        return None
    return f"{r.frequency}-{local.date().isoformat()}"


async def reminder_tick() -> None:
    now = datetime.now(timezone.utc)
    async for c in db.companies.find({"reminders.enabled": True}, {"_id": 1, "reminders": 1, "reminder_last_slot": 1}):
        try:
            r = ReminderSettings(**c["reminders"])
            slot = reminder_slot(r, now)
            if not slot or c.get("reminder_last_slot") == slot:
                continue
            # Claim the slot atomically so a restart or second worker never double-sends.
            claimed = await db.companies.update_one(
                {"_id": c["_id"], "reminder_last_slot": {"$ne": slot}}, {"$set": {"reminder_last_slot": slot}}
            )
            if claimed.modified_count:
                try:
                    status = await send_company_reminder(str(c["_id"]), slot)
                except Exception:
                    # Release the claim so the next tick (still inside the 30-min window) retries.
                    await db.companies.update_one({"_id": c["_id"], "reminder_last_slot": slot}, {"$set": {"reminder_last_slot": None}})
                    raise
                logging.getLogger(__name__).info("reminder %s for %s: %s", slot, c["_id"], status)
        except Exception as exc:
            logging.getLogger(__name__).warning("reminder failed for %s: %s", c["_id"], exc)


async def reminder_loop() -> None:
    while True:
        await reminder_tick()
        await asyncio.sleep(60)


# expo-image on web renders a plain <img> that cannot send headers, so also accept ?auth=<token>.
@api.get("/files/{path:path}")
async def download_file(path: str, auth: Optional[str] = Query(None), creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer)):
    token = creds.credentials if creds else auth
    if not token:
        raise HTTPException(401, "Niet ingelogd")
    user = await user_from_token(token)
    doc = await db.files.find_one({"storage_path": path, "company_id": ObjectId(user.company_id), "is_deleted": False})
    if not doc:
        raise HTTPException(404, "Bestand niet gevonden")
    rec = FileRecord.from_mongo(doc)
    try:
        data, _ = await run_in_threadpool(get_object, path)
    except Exception:
        raise HTTPException(502, "Bestand kon niet worden geladen")
    return Response(content=data, media_type=rec.content_type, headers={"Cache-Control": "private, max-age=31536000, immutable"})


from legal import router as legal_router  # noqa: E402

api.include_router(legal_router)
app.include_router(api)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")


@app.on_event("startup")
async def start_index_build():
    await migrate_legacy_departments()
    await migrate_roles()
    app.state.index_task = asyncio.create_task(ensure_indexes())
    app.state.reminder_task = asyncio.create_task(reminder_loop())


@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.index_task.cancel()
    app.state.reminder_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
