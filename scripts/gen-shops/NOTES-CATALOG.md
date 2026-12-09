# Catalogue expansion notes (CATALOG agent, 2026-12-09)

## What changed
- 6 new shops (10 products each) appended to `briefs.json` and generated into `data/shops/`:
  `avenues-tech` (at), `pulse-wearables` (pw, Bulawayo), `borrowdale-motors` (bm), `highfield-fabrics` (hf),
  `kumusha-home` (kh, Mutare), `ruva-hair-beauty` (rh). `index.json` now lists 11 shops.
- Agents of the new shops use **Gemini TTS voice names** directly (Despina, Achird, Alnilam, Gacrux, Algieba,
  Laomedeia). `backend/app/voice/tts.py` already accepts these (`GEMINI_VOICES`), and on the Caimex fallback path it
  maps a Gemini name back to an OpenAI name, or `alloy` if there is no mapping. The five original shops keep their OpenAI
  voice names.
- `validate.py` accepts Gemini voice names as well as the OpenAI ones.
- Agent avatars for all 11 shops are now **photorealistic portraits** made with Gemini `gemini-3.1-flash-image`
  (`agent_prompt` in `gen_images.py`; each brief has `avatar` + `agent_scene`). They replace the old stylised 3D look.
- Heroes for the new shops show people at work (`hero_people: true` in the brief). The old heroes are unchanged.
- `gen_catalog.py`: a brief's `sizes` may be an explicit list; prices of 10,000 AIT and up round to 100.
- `gen_images.py`: a brief-level `photo_extra` adds to the product prompt (no logos, no screen text, blank plates).

## Requests and heads-ups for other lanes (not edited by me)
- **Contract `agentcom/contracts/data.md`**: the `agent.voice_id` row still lists only OpenAI voices. Please
  record that Gemini TTS voice names are valid too (the backend already supports them).
- **Price scale**: the new shops price at 1 AIT = US$0.01 (a phone is about 21,500 AIT and a car 925,000 AIT). The
  original five shops use much smaller numbers (a suit is about 450 AIT). Every new shop still has several items under
  Tine's 5,000 AIT, such as the test drive (300), deposit (4,200), dashcam, fabrics, earbuds, power banks and hair care.
  If the negotiation engine has absolute (not relative) step sizes, check them on the 6-7 digit car prices.
- `seed.py` `STYLE_DEFAULT_EXTRAS` has extras only for `suits` and `watches`. The new categories (`electronics`,
  `wearables`, `cars`, `fabrics`, `home & solar`, `beauty`) get none, which is fine but optional to extend.
- `docs`/frontend: if any page hard-codes 5 shops or their slugs, it should read `index.json`/`/shops` instead.
- `frontend/src/components/commerce/FulfilmentPicker.tsx` has a pickup address per shop slug. The 6 new slugs need
  addresses: avenues-tech (First Street, Harare), pulse-wearables (Fife Street, Bulawayo), borrowdale-motors
  (Borrowdale Road, Harare), highfield-fabrics (Machipisa, Highfield), kumusha-home (Herbert Chitepo St, Mutare),
  ruva-hair-beauty (Avondale Shopping Centre, Harare). `OwnerLogin.tsx` defaults to harare-tailoring, which is fine.
- Owner logins: `seed.py` gives shop N (its index.json position) the phone `+26377900NNNN` with PIN 1234. The new shops
  are positions 5-10 (`+263779000005` … `+263779000010`).
- Brief fields added: `agent_scene`, `hero_people`, `photo_extra` (shop-level), and `photo_extra`, `extra_tags`, and a
  list-valued `sizes` (product-level).
