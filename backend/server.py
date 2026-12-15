import asyncio
import logging
import os
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, Literal, Optional

import bcrypt
import jwt
from bson import ObjectId
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, field_validator
from pymongo import ASCENDING, IndexModel
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALG = "HS256"
TOKEN_DAYS = 30

INDEXES: dict[str, list[IndexModel]] = {
    "users": [IndexModel([("email", ASCENDING)], name="email_unique", unique=True)],
    "checklist_items": [IndexModel([("company_id", ASCENDING), ("department", ASCENDING), ("order", ASCENDING)], name="company_dept_order")],
    "staff": [IndexModel([("company_id", ASCENDING), ("created_at", ASCENDING)], name="company_created")],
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
Department = Literal["keuken", "bediening"]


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


class User(BaseDocument):
    email: str
    password_hash: str
    company_id: PyObjectId
    created_at: str


class ChecklistItem(BaseDocument):
    company_id: PyObjectId
    department: Department
    title: str
    order: int


class Staff(BaseDocument):
    company_id: PyObjectId
    name: str
    department: Department
    created_at: str


class Signoff(BaseDocument):
    company_id: PyObjectId
    staff_id: PyObjectId
    item_id: PyObjectId
    signed_at: str
    signed_by: str


# ---------- Seed ----------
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


async def seed_checklist(company_id: str) -> None:
    docs = [
        ChecklistItem(company_id=company_id, department=dept, title=title, order=i).to_mongo()
        for dept, titles in STANDARD_CHECKLIST.items()
        for i, title in enumerate(titles)
    ]
    await db.checklist_items.insert_many(docs)


# ---------- Auth ----------
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def make_token(user_id: str, company_id: str) -> str:
    payload = {"sub": user_id, "cid": company_id, "exp": datetime.now(timezone.utc) + timedelta(days=TOKEN_DAYS)}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)


bearer = HTTPBearer(auto_error=False)


class CurrentUser(BaseModel):
    id: str
    email: str
    company_id: str
    company_name: str


async def get_current_user(creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer)) -> CurrentUser:
    if not creds:
        raise HTTPException(401, "Niet ingelogd")
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        raise HTTPException(401, "Sessie verlopen, log opnieuw in")
    doc = await db.users.find_one({"_id": ObjectId(payload["sub"])})
    if not doc:
        raise HTTPException(401, "Account niet gevonden")
    user = User.from_mongo(doc)
    company = Company.from_mongo(await db.companies.find_one({"_id": ObjectId(user.company_id)}))
    return CurrentUser(id=user.id, email=user.email, company_id=user.company_id, company_name=company.name)


class RegisterIn(BaseModel):
    company_name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)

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
    company = Company(name=body.company_name, created_at=now_iso())
    cid = str((await db.companies.insert_one(company.to_mongo())).inserted_id)
    pw_hash = bcrypt.hashpw(body.password.encode(), bcrypt.gensalt()).decode()
    user = User(email=email, password_hash=pw_hash, company_id=cid, created_at=now_iso())
    try:
        uid = str((await db.users.insert_one(user.to_mongo())).inserted_id)
    except Exception:
        await db.companies.delete_one({"_id": ObjectId(cid)})
        raise HTTPException(400, "Dit e-mailadres is al geregistreerd")
    await seed_checklist(cid)
    return AuthOut(token=make_token(uid, cid), user=CurrentUser(id=uid, email=email, company_id=cid, company_name=company.name))


@api.post("/auth/login", response_model=AuthOut)
async def login(body: LoginIn):
    doc = await db.users.find_one({"email": body.email.lower()})
    if not doc or not bcrypt.checkpw(body.password.encode(), doc["password_hash"].encode()):
        raise HTTPException(401, "Onjuist e-mailadres of wachtwoord")
    user = User.from_mongo(doc)
    company = Company.from_mongo(await db.companies.find_one({"_id": ObjectId(user.company_id)}))
    return AuthOut(
        token=make_token(user.id, user.company_id),
        user=CurrentUser(id=user.id, email=user.email, company_id=user.company_id, company_name=company.name),
    )


@api.get("/auth/me", response_model=CurrentUser)
async def me(user: CurrentUser = Depends(get_current_user)):
    return user


# ---------- Checklist ----------
class ChecklistItemOut(BaseModel):
    id: str
    department: Department
    title: str
    order: int


async def company_items(cid: str, department: Optional[str] = None) -> list[ChecklistItem]:
    q: dict = {"company_id": ObjectId(cid)}
    if department:
        q["department"] = department
    docs = await db.checklist_items.find(q).sort([("department", 1), ("order", 1)]).to_list(1000)
    return [ChecklistItem.from_mongo(d) for d in docs]


@api.get("/checklist", response_model=list[ChecklistItemOut])
async def get_checklist(department: Optional[Department] = None, user: CurrentUser = Depends(get_current_user)):
    return [ChecklistItemOut(id=i.id, department=i.department, title=i.title, order=i.order) for i in await company_items(user.company_id, department)]


# ---------- Staff ----------
class StaffIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    department: Department

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Naam is verplicht")
        return v


class StaffOut(BaseModel):
    id: str
    name: str
    department: Department
    created_at: str
    completed: int
    total: int
    percent: int


class StaffItemOut(BaseModel):
    id: str
    title: str
    order: int
    signed_off: bool
    signed_at: Optional[str] = None
    signed_by: Optional[str] = None


class StaffDetailOut(StaffOut):
    items: list[StaffItemOut]


class ToggleIn(BaseModel):
    checked: bool


def pct(done: int, total: int) -> int:
    return round(done * 100 / total) if total else 0


async def item_ids_by_dept(cid: str) -> dict[str, set[str]]:
    result: dict[str, set[str]] = {"keuken": set(), "bediening": set()}
    for i in await company_items(cid):
        result[i.department].add(i.id)
    return result


async def staff_list_out(cid: str) -> list[StaffOut]:
    staff = [Staff.from_mongo(d) for d in await db.staff.find({"company_id": ObjectId(cid)}).sort("created_at", 1).to_list(5000)]
    ids_by_dept = await item_ids_by_dept(cid)
    signoffs = [Signoff.from_mongo(d) for d in await db.signoffs.find({"company_id": ObjectId(cid)}).to_list(100000)]
    done_by_staff: dict[str, set[str]] = {}
    for s in signoffs:
        done_by_staff.setdefault(s.staff_id, set()).add(s.item_id)
    out = []
    for s in staff:
        valid = ids_by_dept[s.department]
        done = len(done_by_staff.get(s.id, set()) & valid)
        out.append(StaffOut(id=s.id, name=s.name, department=s.department, created_at=s.created_at, completed=done, total=len(valid), percent=pct(done, len(valid))))
    return out


async def get_own_staff(staff_id: str, cid: str) -> Staff:
    if not ObjectId.is_valid(staff_id):
        raise HTTPException(404, "Medewerker niet gevonden")
    doc = await db.staff.find_one({"_id": ObjectId(staff_id), "company_id": ObjectId(cid)})
    if not doc:
        raise HTTPException(404, "Medewerker niet gevonden")
    return Staff.from_mongo(doc)


async def staff_detail_out(s: Staff, cid: str) -> StaffDetailOut:
    items = await company_items(cid, s.department)
    signoffs = {
        so.item_id: so
        for so in (Signoff.from_mongo(d) for d in await db.signoffs.find({"company_id": ObjectId(cid), "staff_id": ObjectId(s.id)}).to_list(1000))
    }
    out_items = [
        StaffItemOut(
            id=i.id, title=i.title, order=i.order, signed_off=i.id in signoffs,
            signed_at=signoffs[i.id].signed_at if i.id in signoffs else None,
            signed_by=signoffs[i.id].signed_by if i.id in signoffs else None,
        )
        for i in items
    ]
    done = sum(1 for i in out_items if i.signed_off)
    return StaffDetailOut(id=s.id, name=s.name, department=s.department, created_at=s.created_at, completed=done, total=len(items), percent=pct(done, len(items)), items=out_items)


@api.get("/staff", response_model=list[StaffOut])
async def list_staff(user: CurrentUser = Depends(get_current_user)):
    return await staff_list_out(user.company_id)


@api.post("/staff", response_model=StaffOut)
async def create_staff(body: StaffIn, user: CurrentUser = Depends(get_current_user)):
    s = Staff(company_id=user.company_id, name=body.name, department=body.department, created_at=now_iso())
    s.id = str((await db.staff.insert_one(s.to_mongo())).inserted_id)
    total = len((await item_ids_by_dept(user.company_id))[s.department])
    return StaffOut(id=s.id, name=s.name, department=s.department, created_at=s.created_at, completed=0, total=total, percent=0)


@api.get("/staff/{staff_id}", response_model=StaffDetailOut)
async def get_staff(staff_id: str, user: CurrentUser = Depends(get_current_user)):
    return await staff_detail_out(await get_own_staff(staff_id, user.company_id), user.company_id)


@api.delete("/staff/{staff_id}")
async def delete_staff(staff_id: str, user: CurrentUser = Depends(get_current_user)):
    s = await get_own_staff(staff_id, user.company_id)
    await db.signoffs.delete_many({"company_id": ObjectId(user.company_id), "staff_id": ObjectId(s.id)})
    await db.staff.delete_one({"_id": ObjectId(s.id), "company_id": ObjectId(user.company_id)})
    return {"ok": True}


@api.put("/staff/{staff_id}/items/{item_id}", response_model=StaffDetailOut)
async def toggle_item(staff_id: str, item_id: str, body: ToggleIn, user: CurrentUser = Depends(get_current_user)):
    s = await get_own_staff(staff_id, user.company_id)
    cid = ObjectId(user.company_id)
    if not ObjectId.is_valid(item_id) or not await db.checklist_items.find_one({"_id": ObjectId(item_id), "company_id": cid, "department": s.department}):
        raise HTTPException(404, "Checklistonderdeel niet gevonden")
    key = {"company_id": cid, "staff_id": ObjectId(s.id), "item_id": ObjectId(item_id)}
    if body.checked:
        so = Signoff(company_id=user.company_id, staff_id=s.id, item_id=item_id, signed_at=now_iso(), signed_by=user.email)
        await db.signoffs.update_one(key, {"$setOnInsert": so.to_mongo()}, upsert=True)
    else:
        await db.signoffs.delete_one(key)
    return await staff_detail_out(s, user.company_id)


# ---------- Overview ----------
class DeptStats(BaseModel):
    staff_count: int
    percent: int
    completed_staff: int


class OverviewOut(BaseModel):
    company_name: str
    total_staff: int
    overall_percent: int
    keuken: DeptStats
    bediening: DeptStats


@api.get("/overview", response_model=OverviewOut)
async def overview(user: CurrentUser = Depends(get_current_user)):
    staff = await staff_list_out(user.company_id)

    def stats(rows: list[StaffOut]) -> DeptStats:
        done = sum(r.completed for r in rows)
        total = sum(r.total for r in rows)
        return DeptStats(staff_count=len(rows), percent=pct(done, total), completed_staff=sum(1 for r in rows if r.total and r.completed == r.total))

    return OverviewOut(
        company_name=user.company_name,
        total_staff=len(staff),
        overall_percent=pct(sum(r.completed for r in staff), sum(r.total for r in staff)),
        keuken=stats([r for r in staff if r.department == "keuken"]),
        bediening=stats([r for r in staff if r.department == "bediening"]),
    )


app.include_router(api)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")


@app.on_event("startup")
async def start_index_build():
    app.state.index_task = asyncio.create_task(ensure_indexes())


@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
