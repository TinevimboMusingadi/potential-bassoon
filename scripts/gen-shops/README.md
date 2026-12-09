# gen-shops: synthetic demo shop data

Generates `data/shops/` (contract: `agentcom/contracts/data.md`, plan: `docs/PLAN-PRODUCT.md` §5).
The output is committed; you only re-run this to change the catalogue.

Requirements: Python 3.10+, Pillow. Keys are read at runtime from `backend/.env`
(`CAIMEX_API_KEY`, `CAIMEX_BASE_URL`, `GEMINI_API_KEY`); they are never printed or written.

## Files
| file | what |
|---|---|
| `briefs.json` | hand-written brief per shop: shop.json fields, agent persona, products (title, colour, price band, photo description, notes), hero/avatar scene prompts, shared photo style |
| `gen_catalog.py` | brief → `shop.json`, `products.json`, `index.json`. The LLM (Caimex `glm-5.3-flash`, fallback `deepseek-v4-flash`) writes copy only (description, tags, highlights, materials, price suggestion). Code clamps prices to the band and derives `floor_price` (65–80 %), stock, rating, reviews with a seeded RNG |
| `gen_images.py` | product photos (1200×1500 + 320×400 thumb), hero banner (1600×900), agent avatar (512×512) → WebP within size budgets. Caimex `flux-3-image-klein` first, Gemini `gemini-3.1-flash-image` as fallback (`--model gemini` to prefer it) |
| `contact_sheet.py` | one labelled PNG per shop for visual QA |
| `validate.py` | schema, unique ids, one hero per shop, floor < list, image presence/size/budget, index matches folders |

## Run
```bash
cd scripts/gen-shops
python3 gen_catalog.py                 # skips shops whose products.json exists; --force to rewrite, --shop SLUG
python3 gen_catalog.py --normalize     # re-clean tags without calling the LLM
python3 gen_images.py                  # only missing images; 4 workers, retries, fallback model
python3 gen_images.py --force --only ss-p09,hero:kopje-kicks,agent:sable-and-steel   # redo specific images
python3 gen_images.py --force --model gemini --only ht-p01
python3 gen_images.py --print-prompts --shop harare-tailoring
python3 contact_sheet.py /tmp/qa [--shop SLUG] [--big]
python3 validate.py
```
Raw model output is kept in `.raw/` (git-ignored; override with `GEN_SHOPS_RAW`).

## Agent portraits
Since Dec 2026 `agent.webp` is a photorealistic portrait (Gemini, `--model gemini`), built from the brief's `avatar`
(person) and `agent_scene` (the blurred shop behind them). Heroes may show people when the brief has `"hero_people": true`.
See `NOTES-CATALOG.md` for the expansion to 11 shops.

## Notes from the first run
- Full run: catalogue ≈7 min (glm-5.3-flash 504'd on the largest brief, deepseek took over), images ≈5 min for 62 images.
- Flux occasionally garbles dial text; watch prompts ask for "no writing, no numerals". `ss-p09` (GMT), the Sable & Steel
  banner and the hero suit `ht-p01` were regenerated with Gemini, which renders cleaner detail.
- `ml-p02` copy was hand-edited to say "brushed steel buckle" to match its photo.
- Always eyeball the contact sheets after a regeneration; re-run single images with `--force --only`.
