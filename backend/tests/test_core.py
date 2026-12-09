def test_health(client):
    assert client.get("/health").json()["ok"]


def test_catalogue_never_leaks_floor(client):
    shops = client.get("/shops").json()
    assert len(shops) >= 5
    for s in shops:
        body = client.get(f"/shops/{s['slug']}").text
        assert "floor" not in body
    assert "floor" not in client.get("/products/ht-p01").text
    assert client.get("/products/search", params={"q": "navy suit"}).json()["products"][0]["id"] == "ht-p01"


def test_login_and_welcome(client, auth):
    assert client.get("/auth/me", headers=auth).json()["name"] == "Tine"


async def test_ledger_chain_and_zero_sum():
    from app.money.ledger import acct, ledger_tx, transfer, verify

    async with ledger_tx() as s:
        await transfer(s, "MINT", acct.BACKING, acct.wallet("t1"), 100, memo="test")
        await transfer(s, "ESCROW_LOCK", acct.wallet("t1"), acct.held("t1"), 40)
    async with ledger_tx() as s:
        v = await verify(s)
    assert v["ok"] and v["zero_sum"]
