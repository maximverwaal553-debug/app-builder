"""Internal admin tool: set a company's plan manually (until in-app purchases are connected).

Usage (dry run by default):
  python scripts/set_plan.py --email owner@zaak.nl --plan plan75
  python scripts/set_plan.py --email owner@zaak.nl --plan unlimited --apply
Plans: free | plan75 | unlimited
"""
import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from dotenv import load_dotenv  # noqa: E402

load_dotenv(Path(__file__).resolve().parent.parent / ".env")
import server  # noqa: E402


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--email", required=True, help="email of any user of the company")
    ap.add_argument("--plan", required=True, choices=list(server.PLANS))
    ap.add_argument("--apply", action="store_true", help="actually write the change")
    a = ap.parse_args()
    user = await server.db.users.find_one({"email": a.email.lower()})
    if not user:
        sys.exit(f"no user with email {a.email}")
    cid = str(user["company_id"])
    company = await server.db.companies.find_one({"_id": user["company_id"]})
    print(f"company {company['name']} ({cid}): {company.get('plan') or 'free'} -> {a.plan}")
    if not a.apply:
        print("dry run: nothing changed (add --apply)")
        return
    await server.set_company_plan(cid, a.plan, "admin")
    print("done")


asyncio.run(main())
