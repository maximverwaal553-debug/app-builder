"""Delete ONLY obvious test accounts. Real accounts are never touched.

A company is removed only when ALL of its users have a test email:
  - ends with "@example.com", or
  - starts with "test_" (case-insensitive) and is on a known test domain (example.com, horeca-test.nl, resend.dev)
Protected emails (e.g. manager@dehaven.nl) are always kept.

Dry run by default (prints what WOULD be deleted). Add --apply to really delete.
Optional --created-after <ISO datetime> limits deletion to accounts registered after that moment.

  python scripts/cleanup_test_accounts.py               # dry run
  python scripts/cleanup_test_accounts.py --apply       # delete
"""
import argparse
import os
from pathlib import Path
from typing import Optional

from bson import ObjectId
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

PROTECTED = {"manager@dehaven.nl"}
TEST_DOMAINS = ("@example.com", "@horeca-test.nl", "@resend.dev")


def is_test_email(email: str) -> bool:
    e = email.lower()
    if e in PROTECTED:
        return False
    if e.endswith("@example.com"):
        return True
    return e.startswith("test_") and e.endswith(TEST_DOMAINS)


def _db():
    return MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def find_test_companies(db, created_after: Optional[str] = None) -> list[tuple[ObjectId, list[str]]]:
    by_company: dict[ObjectId, list[dict]] = {}
    for u in db.users.find({}, {"email": 1, "company_id": 1, "created_at": 1}):
        by_company.setdefault(u["company_id"], []).append(u)
    result = []
    for cid, users in by_company.items():
        if not all(is_test_email(u["email"]) for u in users):
            continue  # any real email in the company -> keep it
        if created_after and not all(u.get("created_at", "") > created_after for u in users):
            continue
        result.append((cid, [u["email"] for u in users]))
    return result


def purge_company_sync(db, cid: ObjectId) -> None:
    user_ids = [u["_id"] for u in db.users.find({"company_id": cid}, {"_id": 1})]
    for coll in ("signoffs", "checklist_items", "staff", "departments"):
        db[coll].delete_many({"company_id": cid})
    db.files.update_many({"company_id": cid}, {"$set": {"is_deleted": True}})
    db.password_resets.delete_many({"user_id": {"$in": user_ids}})
    db.users.delete_many({"company_id": cid})
    db.companies.delete_one({"_id": cid})


def purge_test_email(email: str) -> bool:
    """Remove the single company of one exact test email (used as a fallback in test teardown)."""
    if not is_test_email(email):
        return False
    db = _db()
    u = db.users.find_one({"email": email.lower()})
    if not u or not all(is_test_email(x["email"]) for x in db.users.find({"company_id": u["company_id"]})):
        return False
    purge_company_sync(db, u["company_id"])
    return True


def cleanup(apply: bool = False, created_after: Optional[str] = None, quiet: bool = False) -> int:
    db = _db()
    targets = find_test_companies(db, created_after)
    for cid, emails in targets:
        if not quiet:
            print(("DELETE " if apply else "would delete ") + f"{cid}: {', '.join(emails)}")
        if apply:
            purge_company_sync(db, cid)
    if not quiet:
        print(f"{'deleted' if apply else 'dry run:'} {len(targets)} test companies")
    return len(targets)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--apply", action="store_true", help="really delete (default is dry run)")
    p.add_argument("--created-after", help="only accounts created after this ISO datetime")
    args = p.parse_args()
    cleanup(apply=args.apply, created_after=args.created_after)
