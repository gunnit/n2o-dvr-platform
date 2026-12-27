"""Mint a long-lived API token for a service user, so an automated client
(Claude's cloud sessions) can call the live API without anyone typing a
password into a browser.

Run once in the Render shell of ``n2o-dvr-api``:

    python -m scripts.mint_service_token --org-of luca.marchetti@n2o-sicurezza.it

It creates, if absent, the user ``--email`` (default ``claude-service@dvr-sicurezza.it``)
as an ``admin`` of the organization that ``--org-of`` belongs to, with a random
password nobody knows, then prints a token valid for ``--days`` (default 365).
Re-running mints a fresh token for the same user; older tokens stay valid until
they expire.

Revoking: there is no "disabled" flag on users, so delete the user row
(every token for it then fails with 401 "User not found"), or rotate
AUTH_SECRET, which signs everyone out.

The token goes to stdout only. Store it as a secret (for Claude: a network
secret on the cloud environment); never commit it or paste it into a chat.
"""

import argparse
import asyncio
import secrets
import sys
from datetime import timedelta

from sqlalchemy import select

from app.core.permissions import ROLE_ADMIN
from app.core.security import create_access_token, hash_password
from app.db.session import async_session_factory
from app.models.organization import Organization
from app.models.user import User

DEFAULT_EMAIL = "claude-service@dvr-sicurezza.it"
DEFAULT_NAME = "Claude (servizio)"


async def mint(email: str, org_of: str, days: int, full_name: str) -> str:
    email = email.strip().lower()
    async with async_session_factory() as session:
        anchor = (
            await session.execute(select(User).where(User.email == org_of.strip().lower()))
        ).scalar_one_or_none()
        if anchor is None:
            raise SystemExit(f"No user with email {org_of!r}: cannot tell which organization to use.")
        org = await session.get(Organization, anchor.organization_id)

        user = (await session.execute(select(User).where(User.email == email))).scalar_one_or_none()
        if user is None:
            user = User(
                organization_id=org.id,
                email=email,
                # Random and discarded: this account never signs in with a password.
                hashed_password=hash_password(secrets.token_urlsafe(32)),
                full_name=full_name,
                role=ROLE_ADMIN,
            )
            session.add(user)
            await session.commit()
            await session.refresh(user)
            print(f"Created {email} as admin of {org.name!r} ({org.id}).", file=sys.stderr)
        elif user.organization_id != org.id:
            raise SystemExit(
                f"{email} already exists in another organization ({user.organization_id}); "
                "delete it or pick another --email."
            )
        else:
            print(f"{email} already exists in {org.name!r}; minting a new token.", file=sys.stderr)

        return create_access_token(
            {
                "sub": str(user.id),
                "org": str(user.organization_id),
                "role": user.role,
                "account_type": org.account_type,
            },
            expires_delta=timedelta(days=days),
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--org-of", required=True, help="email of an existing user whose organization the service user joins")
    parser.add_argument("--email", default=DEFAULT_EMAIL)
    parser.add_argument("--name", default=DEFAULT_NAME)
    parser.add_argument("--days", type=int, default=365)
    args = parser.parse_args()
    if not 1 <= args.days <= 730:
        raise SystemExit("--days must be between 1 and 730")
    print(asyncio.run(mint(args.email, args.org_of, args.days, args.name)))


if __name__ == "__main__":
    main()
