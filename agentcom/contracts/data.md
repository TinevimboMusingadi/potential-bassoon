# Shop data: contract v0.1 (`data/shops/`)

**Lane P generates it and commits it. Lane I seeds the DB from it.** Format details and examples are in `docs/PLAN-PRODUCT.md` §5.2.

```
data/shops/
├── index.json                 ["harare-tailoring", "sable-and-steel", ...]: home-page order
└── <slug>/
    ├── shop.json
    ├── products.json
    └── images/  hero.webp · agent.webp · pNN.webp · pNN_thumb.webp
```

## shop.json
| field | type | notes |
|---|---|---|
| slug | string | kebab-case, unique, the folder name |
| name, tagline, category, city | string | |
| theme_color | `#RRGGBB` | the sales agent's orb colour |
| agent.name, agent.title | string | e.g. "Tendai", "Head Tailor Agent" |
| agent.voice_id | string | a Caimex TTS voice (`gpt-4o-mini-tts` voices: alloy, ash, coral, echo, fable, onyx, nova, sage, shimmer). Lane I may map it to Gemini Live voices |
| agent.persona | string | ≤ 300 chars, goes into the sales-agent system prompt |
| agent.style | `firm`\|`friendly`\|`flexible` | sets the negotiation concession rate |
| agent.greeting | string | first line spoken |
| agent.catchphrases | string[] | optional flavour |
| policies.fitting_call_minutes, policies.delivery_days | int | used for bookings |

## products.json (an array)
| field | type | notes |
|---|---|---|
| id | string | `<shop-prefix>-pNN`, globally unique |
| title, description, category, color | string | |
| tags | string[] | used in search |
| sizes | string[] | may be empty |
| list_price | int AIT | |
| **floor_price** | int AIT | **server-only. Never in an API response, an event or an LLM prompt.** `floor_price < list_price` |
| stock, reviews | int | |
| rating | float | 0–5 |
| image, thumb | path relative to the shop folder | e.g. `images/p01.webp` |
| hero | bool | the demo's featured product (exactly one per shop) |

## URLs
The seed loader turns `images/p01.webp` into **`/shops/<slug>/p01.webp`**. The frontend serves that path from `frontend/public/shops/<slug>/`, copied at build time. The API returns these paths unchanged.

## Optional product fields (added by Lane P, v0.1.1; safe to ignore)
| field | type | notes |
|---|---|---|
| highlights | string[] | 3 short bullet points for the product page |
| materials | string | short phrase, e.g. "Super 110s wool, half-canvas" |

`index.json` is an array of slugs in home-page order. Images: product 1200×1500 ≤180 KB, thumb 320×400 ≤25 KB, hero 1600×900 ≤250 KB, agent 512×512 ≤60 KB, all WebP.
