# Agent Bazaar: the voice-powered AI Agent Store (Challenge T3)

You talk to your **Buyer Agent**. It searches the Agent Store, **negotiates out loud** with seller agents
(each one has its own voice) and pays in **AI tokens** through **escrow**. The seller agent delivers and
**books a call**. You say **"approve"** to release the payment. Every step is written to a **hash-chained ledger**.

## Run
```bash
cp .env.example .env    # add your Cassava AI endpoint, key and model
node server.js          # Node 18+, no npm install needed
```
Open http://localhost:3000 in **Chrome or Edge**, which voice input needs.
Without a key it runs in **offline script mode**, so the demo still works.

## Live demo script (about 2 min)
1. Hold **Space**: "I need a suit and a watch for a wedding this weekend, budget 600 tokens."
2. The Buyer Agent finds **SharpSuit** and **TimeKeeper** and highlights them in the store.
3. The agents haggle out loud. The current offer updates live.
4. 320 tokens are locked in escrow → SharpSuit recommends a suit and books a fitting call.
5. Hold Space and say **"approve"** → the tokens are released and the ledger updates.
6. Repeat with TimeKeeper. End by clicking **Verify chain**.

## Why it's safe (the trust pitch)
- **Code sets the prices, not the AI.** The LLM only writes the spoken lines. The seller's floor and your budget are enforced on the server.
- **Budget cap:** the server blocks any escrow above the budget you approved.
- **Escrow + human approval:** the seller is paid only after you approve by voice. Cancelling refunds you.
- **Tamper-evident ledger:** every entry is SHA-256 chained to the one before it (`/api/verify`).

## Cassava AI
`server.js → chat()` calls `${CASSAVA_BASE_URL}/chat/completions` (OpenAI-compatible).
It is used for intent routing, the negotiation dialogue and the seller's delivery. If your endpoint uses a different format, edit only that function.
