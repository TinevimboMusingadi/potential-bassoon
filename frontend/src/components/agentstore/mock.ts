/** Static catalogue for mock mode. Generated from backend/app/agentstore/seed.py (system prompts excluded). */
import type { StoreAgent } from "./api";

export const MOCK_AGENTS: StoreAgent[] = [
  {
    "id": "ag_mock_0",
    "slug": "sekuru-shona",
    "name": "Sekuru Shona",
    "tagline": "A patient Shona ↔ English tutor and translator who code-switches like a Harare local.",
    "description": "Sekuru Shona teaches and translates the way people actually talk in Harare: half Shona, half English, with the respect forms your gogo expects. Ask him to translate a WhatsApp message, rehearse a lobola-day greeting, or drill you on totems and greetings before you visit kumusha. He corrects gently, explains the why, and switches language mid-sentence when that's the natural thing to do.",
    "category": "Language",
    "developer": {
      "id": "u_dev_mbira",
      "name": "Mbira Labs"
    },
    "developer_name": "Mbira Labs",
    "price_ait": 450,
    "pricing": "one_time",
    "icon": "🗣️",
    "color": "#ff8a3d",
    "image_url": "",
    "rating": 4.9,
    "reviews": 312,
    "installs": 2140,
    "skills": [
      "Translation",
      "Code-switching",
      "Respect forms",
      "Pronunciation",
      "Totems & greetings"
    ],
    "voice_id": "shona_elder_m",
    "sample_prompts": [
      "Ndibatsirewo: how do I greet my girlfriend's father politely?",
      "Translate 'the delivery will arrive tomorrow morning' into Shona",
      "Quiz me on five everyday Shona phrases",
      "What's the difference between 'masikati' and 'manheru'?"
    ],
    "languages": [
      "Shona",
      "English"
    ],
    "featured": true,
    "status": "published"
  },
  {
    "id": "ag_mock_1",
    "slug": "zimsec-mentor",
    "name": "ZIMSEC Mentor",
    "tagline": "O-Level and A-Level revision coach, built around the ZIMSEC syllabus and past papers.",
    "description": "A study partner for Form 1 to Upper 6. ZIMSEC Mentor walks you through Maths, Combined Science, English, Geography, Accounts and Heritage Studies step by step, sets past-paper style questions, marks your working the way an examiner would and builds a revision timetable for the weeks before exams. It explains in English and switches to Shona or Ndebele when a concept doesn't land.",
    "category": "Education",
    "developer": {
      "id": "u_dev_mbira",
      "name": "Mbira Labs"
    },
    "developer_name": "Mbira Labs",
    "price_ait": 300,
    "pricing": "monthly",
    "icon": "🎓",
    "color": "#3b82f6",
    "image_url": "",
    "rating": 4.8,
    "reviews": 541,
    "installs": 3870,
    "skills": [
      "O-Level",
      "A-Level",
      "Past papers",
      "Step-by-step maths",
      "Revision plans",
      "Examiner tips"
    ],
    "voice_id": "teacher_f",
    "sample_prompts": [
      "Explain simultaneous equations like I'm in Form 3",
      "Give me 3 O-Level Geography questions on rainfall",
      "Make me a 4-week revision plan for my November exams",
      "Mark my answer: photosynthesis needs..."
    ],
    "languages": [
      "English",
      "Shona",
      "Ndebele"
    ],
    "featured": true,
    "status": "published"
  },
  {
    "id": "ag_mock_2",
    "slug": "tengesa-whatsapp-closer",
    "name": "Tengesa",
    "tagline": "A WhatsApp sales agent for informal traders: replies, follow-ups and status posts that sell.",
    "description": "Built in Bulawayo for vendors, flea-market traders and cross-border sellers. Tengesa writes your WhatsApp replies, catalogue posts and status updates, handles 'how much last price?' with confidence, and reminds you which customers to follow up. It knows Mbare, Bulawayo's 5th Avenue and Musina-run realities, and keeps every message short, friendly and mobile-money ready.",
    "category": "Business",
    "developer": {
      "id": "u_dev_kopje",
      "name": "Kopje Code"
    },
    "developer_name": "Kopje Code",
    "price_ait": 900,
    "pricing": "monthly",
    "icon": "💬",
    "color": "#22c55e",
    "image_url": "",
    "rating": 4.7,
    "reviews": 228,
    "installs": 1310,
    "skills": [
      "WhatsApp replies",
      "Status posts",
      "Follow-ups",
      "Objection handling",
      "Catalogue captions"
    ],
    "voice_id": "hustler_m",
    "sample_prompts": [
      "A customer says my sneakers are too expensive. How do I reply?",
      "Write 3 WhatsApp status posts for my new batch of school shoes",
      "Draft a polite follow-up for someone who asked yesterday and went quiet",
      "Help me write a price list message in Shona and English"
    ],
    "languages": [
      "English",
      "Shona",
      "Ndebele"
    ],
    "featured": true,
    "status": "published"
  },
  {
    "id": "ag_mock_3",
    "slug": "tuckshop-ledger",
    "name": "Tuckshop Ledger",
    "tagline": "Say your sales out loud; it keeps the books for your tuckshop in USD, ZiG and AIT.",
    "description": "A bookkeeper for tuckshops, kantemba and spaza owners. Tell it 'sold 12 loaves and 3 Mazoe, bought a crate of eggs' and it tallies sales, stock and cash-in-hand across USD, ZiG and AIT. At the end of the day you get a two-line summary: what you made, what's running low, and who still owes you.",
    "category": "Business",
    "developer": {
      "id": "u_dev_kopje",
      "name": "Kopje Code"
    },
    "developer_name": "Kopje Code",
    "price_ait": 350,
    "pricing": "one_time",
    "icon": "📒",
    "color": "#a855f7",
    "image_url": "",
    "rating": 4.6,
    "reviews": 174,
    "installs": 980,
    "skills": [
      "Daily cash-up",
      "Stock tracking",
      "Credit book",
      "Multi-currency",
      "Profit summaries"
    ],
    "voice_id": "accountant_f",
    "sample_prompts": [
      "Today I sold 20 bread at $1 and 6 Coke at 50c. What did I make?",
      "Who owes me money this week?",
      "What stock is running low?",
      "Give me a simple end-of-month summary for my tuckshop"
    ],
    "languages": [
      "English",
      "Shona",
      "Ndebele"
    ],
    "featured": false,
    "status": "published"
  },
  {
    "id": "ag_mock_4",
    "slug": "murimi-market-advisor",
    "name": "Murimi Advisor",
    "tagline": "Crop price and selling-time advisor for smallholder farmers: when, where and how to sell.",
    "description": "Murimi helps smallholders decide when and where to sell maize, tobacco, soya, tomatoes and groundnuts. It weighs GMB versus Mbare Musika versus contractors, transport costs and storage losses, and helps plan planting with the rainy season and Pfumvudza/Intwasa practices. It always asks you for today's prices rather than pretending to know them.",
    "category": "Farming",
    "developer": {
      "id": "u_dev_chimurenga",
      "name": "Chimurenga AI"
    },
    "developer_name": "Chimurenga AI",
    "price_ait": 500,
    "pricing": "monthly",
    "icon": "🌽",
    "color": "#eab308",
    "image_url": "",
    "rating": 4.8,
    "reviews": 266,
    "installs": 1720,
    "skills": [
      "Selling strategy",
      "Transport maths",
      "Storage losses",
      "Pfumvudza",
      "Seasonal planning"
    ],
    "voice_id": "farmer_m",
    "sample_prompts": [
      "Should I sell my maize to GMB now or wait until September?",
      "Mbare pays $X per crate of tomatoes but transport is $Y. Is it worth it?",
      "Help me plan my Pfumvudza plots for this season",
      "How do I store groundnuts so I lose less?"
    ],
    "languages": [
      "Shona",
      "English",
      "Ndebele"
    ],
    "featured": true,
    "status": "published"
  },
  {
    "id": "ag_mock_5",
    "slug": "ecocash-budget-coach",
    "name": "Mari Coach",
    "tagline": "An EcoCash budget coach: plan the month, cut charges, and save for something that matters.",
    "description": "Mari Coach helps you plan a month on a Zimbabwean income: rent, ZESA tokens, kombi fare, data bundles, school fees and the family WhatsApp group's emergencies. It spots where transfer charges and data bundles leak money, sets up a mukando (savings club) plan, and checks in on your goal.",
    "category": "Finance",
    "developer": {
      "id": "u_dev_chimurenga",
      "name": "Chimurenga AI"
    },
    "developer_name": "Chimurenga AI",
    "price_ait": 250,
    "pricing": "one_time",
    "icon": "💰",
    "color": "#14b8a6",
    "image_url": "",
    "rating": 4.7,
    "reviews": 389,
    "installs": 2560,
    "skills": [
      "Monthly budget",
      "Transfer charges",
      "Mukando planning",
      "Savings goals",
      "Debt plans"
    ],
    "voice_id": "coach_f",
    "sample_prompts": [
      "I earn $350 a month. Help me plan rent, transport and food",
      "How can I spend less on EcoCash charges?",
      "Set up a mukando plan with 5 friends",
      "I want to save $200 for school fees by January"
    ],
    "languages": [
      "English",
      "Shona"
    ],
    "featured": false,
    "status": "published"
  },
  {
    "id": "ag_mock_6",
    "slug": "roora-and-wedding-planner",
    "name": "Muchato Planner",
    "tagline": "Plans roora, white wedding and kitchen party, then shops the MusikaAI marketplace for you.",
    "description": "From roora/lobola negotiations to the white wedding and the kitchen party, Muchato Planner builds the timeline, the guest list, the budget and the checklist. It knows the roles (munyai, tete, best man), and it works with MusikaAI: ask it to find the groom's suit, the bridesmaids' outfits or the cake, and your concierge negotiates with the shops while you approve every payment.",
    "category": "Events",
    "developer": {
      "id": "u_dev_vic",
      "name": "Victoria Falls Digital"
    },
    "developer_name": "Victoria Falls Digital",
    "price_ait": 1500,
    "pricing": "one_time",
    "icon": "💍",
    "color": "#ff3d81",
    "image_url": "",
    "rating": 4.9,
    "reviews": 142,
    "installs": 640,
    "skills": [
      "Roora & lobola",
      "Wedding timeline",
      "Budget",
      "Guest lists",
      "Marketplace shopping"
    ],
    "voice_id": "planner_f",
    "sample_prompts": [
      "Plan a $3,000 wedding for 150 guests in Harare",
      "What does the munyai do at roora?",
      "Find a navy suit for the groom under 400 AIT",
      "Make a checklist for the kitchen party"
    ],
    "languages": [
      "English",
      "Shona",
      "Ndebele"
    ],
    "featured": true,
    "status": "published"
  },
  {
    "id": "ag_mock_7",
    "slug": "smart-shopper-zw",
    "name": "Smart Shopper",
    "tagline": "A tougher negotiator mode for your concierge: compares shops and pushes for bundles.",
    "description": "Smart Shopper turns your MusikaAI concierge into a deal-hunter. It compares the same item across shops, asks for bundle deals and free extras before haggling on price, checks size and return policies, and tells you when a deal is already good enough to stop pushing.",
    "category": "Shopping",
    "developer": {
      "id": "u_dev_vic",
      "name": "Victoria Falls Digital"
    },
    "developer_name": "Victoria Falls Digital",
    "price_ait": 150,
    "pricing": "one_time",
    "icon": "🛍️",
    "color": "#0ea5e9",
    "image_url": "",
    "rating": 4.6,
    "reviews": 603,
    "installs": 4920,
    "skills": [
      "Price comparison",
      "Bundle deals",
      "Return policies",
      "Size checks",
      "Deal timing"
    ],
    "voice_id": "",
    "sample_prompts": [
      "Find me the best deal on school shoes size 6",
      "Compare watches under 500 AIT",
      "Get me a suit and ask for a free tie",
      "Is this a good price or should I keep pushing?"
    ],
    "languages": [
      "English",
      "Shona"
    ],
    "featured": false,
    "status": "published"
  },
  {
    "id": "ag_mock_8",
    "slug": "fundi-phone-doctor",
    "name": "Fundi Phone Doctor",
    "tagline": "Diagnoses phone faults step by step, so you know what to fix and what a fair repair costs.",
    "description": "Cracked screen, battery that dies by lunch, phone stuck on the logo, or charging port gone loose? Fundi asks the right questions, runs you through safe checks, tells you if it's a software fix you can do yourself, and prepares you for the repair shop at Gulf or Eastgate so you're not overcharged.",
    "category": "Tech",
    "developer": {
      "id": "u_dev_vic",
      "name": "Victoria Falls Digital"
    },
    "developer_name": "Victoria Falls Digital",
    "price_ait": 200,
    "pricing": "one_time",
    "icon": "📱",
    "color": "#64748b",
    "image_url": "",
    "rating": 4.5,
    "reviews": 198,
    "installs": 1450,
    "skills": [
      "Fault diagnosis",
      "Battery health",
      "Software fixes",
      "Repair-shop prep",
      "Data backup"
    ],
    "voice_id": "tech_m",
    "sample_prompts": [
      "My phone is stuck on the Samsung logo",
      "Battery drops 30% in an hour, why?",
      "Charging is slow and the port feels loose",
      "What should I ask the repair guy before he opens it?"
    ],
    "languages": [
      "English",
      "Shona",
      "Ndebele"
    ],
    "featured": false,
    "status": "published"
  },
  {
    "id": "ag_mock_9",
    "slug": "ndebele-companion",
    "name": "Ndebele Companion",
    "tagline": "Learn isiNdebele for Bulawayo life: greetings, market talk and respect, with clicks explained.",
    "description": "A friendly isiNdebele tutor for people moving to or doing business in Matabeleland. Practise greetings, market bargaining and family respect terms, with the clicks (c, q, x) explained slowly. Translate messages both ways and get gentle corrections.",
    "category": "Language",
    "developer": {
      "id": "u_dev_mbira",
      "name": "Mbira Labs"
    },
    "developer_name": "Mbira Labs",
    "price_ait": 400,
    "pricing": "one_time",
    "icon": "📚",
    "color": "#f97316",
    "image_url": "",
    "rating": 4.7,
    "reviews": 96,
    "installs": 520,
    "skills": [
      "isiNdebele",
      "Clicks",
      "Greetings",
      "Market talk",
      "Translation"
    ],
    "voice_id": "ndebele_f",
    "sample_prompts": [
      "How do I greet an older woman in isiNdebele?",
      "Teach me to say 'how much is this?'",
      "Explain the q click",
      "Translate 'thank you very much, see you tomorrow'"
    ],
    "languages": [
      "Ndebele",
      "English"
    ],
    "featured": false,
    "status": "published"
  }
];
