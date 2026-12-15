"""Remove every company except the ones whose user email is in KEEP. Usage: python scripts/cleanup_test_accounts.py"""
import asyncio
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from server import db, purge_company  # noqa: E402

KEEP = {"manager@dehaven.nl"}


async def main() -> None:
    keep_cids = {u["company_id"] for u in await db.users.find({"email": {"$in": list(KEEP)}}, {"company_id": 1}).to_list(10)}
    removed = 0
    for c in await db.companies.find({}, {"_id": 1}).to_list(None):
        if c["_id"] not in keep_cids:
            await purge_company(str(c["_id"]))
            removed += 1
    print(f"removed {removed} companies; kept {len(keep_cids)}")


if __name__ == "__main__":
    asyncio.run(main())
