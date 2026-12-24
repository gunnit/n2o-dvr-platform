"""`PUT /survey/step/N` and the dashboard's "in corso" figure, over HTTP.

The wizard reports each step the operator leaves with "Avanti". Two things
have to hold for that to be safe and useful:

- The step only moves a survey that is still being filled. A survey that was
  completed, signed or reopened for revision keeps its status: the call used
  to overwrite it with `step_N`, which would have unsigned a delivered survey
  and blocked its documents.
- `/dashboard/kpis` counts such a survey as in progress. It counted only the
  literal `in_progress`, which nothing writes.

Needs a Postgres (DATABASE_URL); skipped otherwise, like the other DB tests.
"""

from __future__ import annotations

import asyncio
import os
import uuid

import pytest
from sqlalchemy import text

from app.db.session import _normalize_async_url

_URL = _normalize_async_url(os.environ["DATABASE_URL"]) if os.environ.get("DATABASE_URL") else None


def _reachable() -> bool:
    if not _URL:
        return False
    from sqlalchemy.ext.asyncio import create_async_engine

    async def probe() -> bool:
        eng = create_async_engine(_URL)
        try:
            async with eng.connect() as c:
                await c.execute(text("SELECT 1"))
            return True
        except Exception:
            return False
        finally:
            await eng.dispose()

    try:
        return asyncio.run(probe())
    except Exception:
        return False


pytestmark = pytest.mark.skipif(
    not _reachable(), reason="needs a reachable Postgres in DATABASE_URL"
)


def _with_aziende(statuses: list[str], body):
    """Provision one org with an azienda per status, run `body`, clean up.

    `body(client, headers, azienda_ids, read_status)` gets the ids in the
    order of `statuses` and a coroutine that reads a status back from the
    database, so the assertions are about what was stored.
    """
    from httpx import ASGITransport, AsyncClient
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    from app.config import settings
    from app.core.security import create_access_token, hash_password
    from app.db.session import engine as app_engine
    from app.main import app

    async def run():
        # One event loop per test: drop the app's pooled connections on the
        # way in and out (asyncpg binds a connection to the loop that made it).
        await app_engine.dispose()
        engine = create_async_engine(_URL)
        factory = async_sessionmaker(engine, expire_on_commit=False)
        original = settings.ENTITLEMENTS_ENFORCE
        settings.ENTITLEMENTS_ENFORCE = False
        org_id, user_id = uuid.uuid4(), uuid.uuid4()
        suffix = str(org_id)[:8]
        azienda_ids = [uuid.uuid4() for _ in statuses]
        try:
            async with factory() as s:
                await s.execute(
                    text(
                        "INSERT INTO organizations (id, name, account_type) "
                        "VALUES (:i, :n, 'consultant')"
                    ),
                    {"i": org_id, "n": f"pytest-step-{suffix}"},
                )
                await s.execute(
                    text(
                        "INSERT INTO users (id, organization_id, email, full_name, "
                        "hashed_password, role) "
                        "VALUES (:i, :o, :e, 'Test Admin', :p, 'admin')"
                    ),
                    {
                        "i": user_id,
                        "o": org_id,
                        "e": f"step-{suffix}@example.com",
                        "p": hash_password("pytest-Passw0rd!"),
                    },
                )
                for azienda_id, status in zip(azienda_ids, statuses):
                    await s.execute(
                        text(
                            "INSERT INTO aziende (id, organization_id, ragione_sociale, "
                            "survey_status) VALUES (:a, :o, :r, :s)"
                        ),
                        {
                            "a": azienda_id,
                            "o": org_id,
                            "r": f"Cliente {status}",
                            "s": status,
                        },
                    )
                await s.commit()

            token = create_access_token(
                {"sub": str(user_id), "org": str(org_id), "role": "admin"}
            )
            headers = {"Authorization": f"Bearer {token}"}

            async def read_status(azienda_id: uuid.UUID) -> str:
                async with factory() as s:
                    row = await s.execute(
                        text("SELECT survey_status FROM aziende WHERE id = :a"),
                        {"a": azienda_id},
                    )
                    return row.scalar_one()

            async with AsyncClient(
                transport=ASGITransport(app=app), base_url="http://test"
            ) as client:
                return await body(client, headers, azienda_ids, read_status)
        finally:
            settings.ENTITLEMENTS_ENFORCE = original
            async with factory() as s:
                for table in ("aziende", "users"):
                    await s.execute(
                        text(f"DELETE FROM {table} WHERE organization_id = :o"),
                        {"o": org_id},
                    )
                await s.execute(
                    text("DELETE FROM organizations WHERE id = :o"), {"o": org_id}
                )
                await s.commit()
            await engine.dispose()
            await app_engine.dispose()

    return asyncio.run(run())


async def _save_step(client, headers, azienda_id, step: int):
    return await client.put(
        f"/api/v1/aziende/{azienda_id}/survey/step/{step}",
        json={"data": {}},
        headers=headers,
    )


def test_a_draft_survey_moves_to_the_step_saved():
    async def body(client, headers, ids, read_status):
        resp = await _save_step(client, headers, ids[0], 2)
        return resp, await read_status(ids[0])

    resp, stored = _with_aziende(["draft"], body)
    assert resp.status_code == 200, resp.text
    assert resp.json()["survey_status"] == "step_2"
    assert stored == "step_2"


def test_a_later_step_moves_the_survey_forward():
    async def body(client, headers, ids, read_status):
        await _save_step(client, headers, ids[0], 4)
        return await read_status(ids[0])

    assert _with_aziende(["step_2"], body) == "step_4"


def test_going_back_to_an_earlier_step_keeps_the_furthest_one():
    """The status is how far the survey got ("Passo 5 di 7" on the dashboard):
    correcting step 2 afterwards must not make it read as two sevenths done."""

    async def body(client, headers, ids, read_status):
        resp = await _save_step(client, headers, ids[0], 2)
        return resp, await read_status(ids[0])

    resp, stored = _with_aziende(["step_5"], body)
    assert resp.status_code == 200, resp.text
    assert resp.json()["survey_status"] == "step_5"
    assert stored == "step_5"


def test_the_legacy_in_progress_status_takes_the_step():
    async def body(client, headers, ids, read_status):
        await _save_step(client, headers, ids[0], 3)
        return await read_status(ids[0])

    assert _with_aziende(["in_progress"], body) == "step_3"


@pytest.mark.parametrize("status", ["completed", "firmato", "in_revisione"])
def test_a_submitted_survey_keeps_its_status(status):
    """Saving a step must never unsign or un-complete a survey: the documents
    endpoint refuses a batch for anything but these three statuses."""

    async def body(client, headers, ids, read_status):
        resp = await _save_step(client, headers, ids[0], 3)
        return resp, await read_status(ids[0])

    resp, stored = _with_aziende([status], body)
    assert resp.status_code == 200, resp.text
    assert resp.json()["survey_status"] == status
    assert stored == status


async def _until_a_statement_waits_on_aziende(conn, timeout: float = 5.0) -> None:
    """Return once another connection is blocked on a lock over `aziende`.

    `conn` is inside a transaction, and Postgres answers `pg_stat_activity`
    from a snapshot it keeps until the transaction ends: without the clear,
    every poll would repeat the first answer.
    """
    loop = asyncio.get_running_loop()
    deadline = loop.time() + timeout
    while loop.time() < deadline:
        await conn.execute(text("SELECT pg_stat_clear_snapshot()"))
        waiting = await conn.execute(
            text(
                "SELECT count(*) FROM pg_stat_activity "
                "WHERE datname = current_database() AND pid <> pg_backend_pid() "
                "AND wait_event_type = 'Lock' AND query ILIKE '%aziende%'"
            )
        )
        if waiting.scalar_one() > 0:
            return
        await asyncio.sleep(0.05)
    raise AssertionError("the step request never reached the client's row")


def test_a_step_that_crosses_the_signature_does_not_unsign_the_survey():
    """The step reads the status and writes it back in two statements. The
    wizard now sends a step on every "Avanti", so one can still be on its way
    when the operator signs: a signature committed between the two statements
    was overwritten with `step_N`, and the signed survey read as under way."""

    async def body(client, headers, ids, read_status):
        from sqlalchemy.ext.asyncio import create_async_engine

        signer = create_async_engine(_URL)
        try:
            async with signer.connect() as conn:
                # The signature: written, not committed yet.
                await conn.execute(
                    text("UPDATE aziende SET survey_status = 'firmato' WHERE id = :a"),
                    {"a": ids[0]},
                )
                step = asyncio.create_task(_save_step(client, headers, ids[0], 6))
                await _until_a_statement_waits_on_aziende(conn)
                await conn.commit()
            resp = await asyncio.wait_for(step, timeout=10)
        finally:
            await signer.dispose()
        return resp, await read_status(ids[0])

    resp, stored = _with_aziende(["step_5"], body)
    assert resp.status_code == 200, resp.text
    assert stored == "firmato"
    assert resp.json()["survey_status"] == "firmato"


def test_step_one_still_saves_the_company_fields_of_a_submitted_survey():
    """Only the status is protected; the step-1 payload is applied as before."""

    async def body(client, headers, ids, read_status):
        resp = await client.put(
            f"/api/v1/aziende/{ids[0]}/survey/step/1",
            json={"data": {"attivita": "Officina meccanica"}},
            headers=headers,
        )
        survey = await client.get(
            f"/api/v1/aziende/{ids[0]}/survey", headers=headers
        )
        return resp, survey

    resp, survey = _with_aziende(["in_revisione"], body)
    assert resp.status_code == 200, resp.text
    azienda = survey.json()["azienda"]
    assert azienda["attivita"] == "Officina meccanica"
    assert azienda["survey_status"] == "in_revisione"


def test_dashboard_counts_a_survey_saved_up_to_a_step_as_in_progress():
    async def body(client, headers, ids, read_status):
        return await client.get("/api/v1/aziende/dashboard/kpis", headers=headers)

    resp = _with_aziende(
        ["draft", "step_1", "step_6", "in_progress", "in_revisione", "firmato"], body
    )
    assert resp.status_code == 200, resp.text
    kpis = resp.json()
    # step_1, step_6 and the legacy literal; not the draft, the reopened or
    # the signed one.
    assert kpis["sopralluoghi_in_corso"] == 3
    assert kpis["bozze"] == 1
    assert kpis["clienti_attivi"] == 6
