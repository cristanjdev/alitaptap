# Pet Memorial Website for the Philippines: Research and Implementation Plan

Dec 9, 2026 · @BLUTECH

## Summary

Build a free pet memorial website for the Philippines, working name **Alitaptap**, where visitors walk freely around 3D island parks at dusk and see every pet's photo glowing in a capiz lantern. It is a website, not a mobile app: it opens in any browser on a laptop, desktop or phone, with nothing to download from an app store. It keeps what made Light a Paw work (a memorial in a minute, free lights and messages, optional paid extras) but looks and works differently: free first-person walking outdoors among lanterns instead of an indoor hall of framed photos, in English with a Filipino option, paid with GCash, and built around the dates Filipinos already keep.

- **Demand is proven.** Light a Paw reached 109,807 pets from 147 countries about a month after launch. In the Philippines, 64% of households keep pets and families already bring candles, flowers and food to pet memorials at Undas.
- **The local niche is open.** Research found no Filipino online memorial community, and trust in aftercare is shaken after pets' remains were found dumped in late 2026.
- **The first release is small:** make a memorial, share it on Messenger, light it, and walk freely around the 3D island parks to see other families' pets, with moderation and privacy controls from day one.
- **It starts on free tiers:** a static React site and small Workers on Cloudflare, Three.js for the 3D world, Supabase in Singapore, Cloudflare R2, Resend, OpenAI moderation, and PayMongo, which charges only when someone pays. Until traffic or revenue calls for paid plans, the only fixed cost is the domain, about ₱56 a month.
- **Costs are modest:** about ₱199,000–₱482,000 to build it yourself or ₱549,000–₱1,094,000 with a hired team, then about ₱4,600 a month to run. Ten ₱499 upgrades a month cover that.
- **The timeline points at Undas:** start on 4 January 2027, closed beta from mid-May, public launch on 7 June 2027 with a hired team (about mid-August if you build it yourself), then the first big campaign on 1–2 November 2027.

Three decisions unlock the work: the name, the build path, and two crematorium partners for the beta.

## What Light a Paw is

Light a Paw is a free 3D memorial hall for pets. One person in New Zealand built it after his dog died. About a month after opening on 6 November 2026, it held 109,807 pets from 147 countries ([Light a Paw](https://lightapaw.com/)).

Growth was fast: about 17,000 pets on 12 November ([Dexerto](https://www.dexerto.com/entertainment/mans-virtual-memorial-for-his-dog-goes-global-and-now-has-tributes-to-17000-pets-3427714/)), 56,281 on 17 November ([Grupo Animal](https://grupoanimal.mx/tendencias/light-a-paw-el-memorial-virtual-para-mascotas-de-todo-el-mundo)), and 109,807 by 8 December, with 4.4 million candles lit and 1.1 million visits.

**How it works**

- Visitors steer a small character through a 3D hall whose walls are covered with pet photos.
- Tapping a photo opens that pet's memorial: light a candle, leave flowers, or sign the guestbook for the family.
- To add a pet, you tap an empty spot on the wall and give a photo, a name, a species (dog, cat or other) and an email. There is no sign-up.
- Families can add a 10-second voice clip, a video, four more photos, birth and passing dates, and a yearly reminder.
- Shared rituals bring people back: a nightly candle hour at 9 pm, scheduled group lightings, diaries with daily prompts, and a board for words of comfort.
- Messages can be written in any language; the site translates them for the family.

**How it makes money**

| Offer | Price | What you get |
| --- | --- | --- |
| Memorial, visits, candles, flowers | Free | The core experience; the site promises it stays free |
| Forever Family | US$39 once or US$9.99 a year | Up to 10 pets, more photos and videos, 10% off keepsakes, birthday candles |
| Extra pet slot | US$4.99 | One more memorial |
| Backgrounds and lanterns | One-time purchases | Cosmetic extras |
| Keepsakes | Per item | Prints, plaques and acrylic blocks, free shipping in 1–2 weeks |
| Donations | Any amount | One-time or monthly through Stripe, an optional thank-you wall, and a link to give to the SPCA |

The site runs without ads and says it does not sell user data. Its maker has since added sister sites for people (lightaname.com) and followapaw.com.

**Design**

The experience is game-like and immersive: a 3D hall, an avatar, framed photos on walls, candles and flowers, a dark purple-black theme colour (#15111a) and a quiet, warm mood.

**What to carry over, and what to leave**

- Carry over: a memorial made in under a minute with no account; a free core with optional paid extras; live counters of pets and candles; rituals that give people a reason to return; no ads.
- Leave behind: the indoor hall, the third-person avatar, the wall of frames, the dark night palette, and its feature names (candle hour, Sky Garden, Lantern, Forever Family). Copying these would read as a clone and could draw an intellectual-property complaint.

## The Philippine opportunity

The Philippines has the pets, the mourning customs and the phones for a local memorial site. Research turned up no Filipino-built online memorial community; today's options are physical walls, pet cemeteries, and tribute pages that some crematoriums bundle with cremation.

**Pets are family, and households keep many kinds**

- 64% of Filipino households have pets. Among them, 78% keep dogs and 50% keep cats, about two each ([SWS survey of 1,200 household heads, March 2023, via GMA News](https://www.gmanetwork.com/news/lifestyle/familyandrelationships/883615/sws-64-of-pinoy-households-are-fur-parents-67-are-plant-parents/story)).
- Other pets show up too: chickens or roosters (8%), birds (3%), fish (3%), ducks and rabbits (1% each). The species picker needs more than dog, cat and other.

**People already mourn pets the way they mourn people**

- The PAWS memorial wall in Quezon City holds 471 tiles: 392 dogs, 70 cats, and rabbits, a dolphin, a chicken, a hedgehog and a pigeon. A tile costs ₱2,500 for five years, the fee buys shelter food, and families visit on Undas, 1–2 November ([Inquirer](https://newsinfo.inquirer.net/1999709/paws-repairs-pet-memorial-tiles-for-upcoming-undas/amp)).
- Human mourning follows set dates: pasiyam (nine nights of prayer after burial), the 40th day, and babang luksa, the first anniversary that ends mourning. Muslim Filipinos keep a 40-day mourning period but not pasiyam or death anniversaries ([Wikipedia](https://en.wikipedia.org/wiki/Funeral_practices_and_burial_customs_in_the_Philippines)). These dates suit reminders, as long as each family chooses its own.

**Aftercare is a paid, growing market with a trust problem**

- Small-pet cremation costs about ₱3,000–₱7,000, memorial packages ₱6,000–₱12,000, and cemetery plots ₱10,000–₱20,000. Crematoriums in Metro Manila, and increasingly Cebu and Davao, now bundle digital tribute pages ([Philstar, July 2025](https://www.philstar.com/lifestyle/2025/07/26/2460672/paws-and-remembrance-saying-goodbye-pets-today/amp/)).
- In Metro Manila, aquamation starts at ₱5,000–₱6,500, cremation runs ₱4,000–₱9,500 by weight, and a barangay pet cemetery in Marikina charges ₱300–₱500 ([Daily Tribune, November 2025](https://tribune.net.ph/2025/11/01/beyond-the-rainbow-bridge-how-to-honor-deceased-pets-around-metro-manila)).
- In early November 2026, news broke that the remains of dozens of pets had been dumped in San Jose del Monte, Bulacan, though owners had paid for cremation. Investigators linked the case to a crematorium in Bacoor, Cavite, and commentators now urge permit checks and LGU lists of licensed crematoriums ([Daily Tribune, November 2026](https://tribune.net.ph/2026/11/17/beyond-a-rainbow-bridge)). A site that vets its aftercare partners can earn trust the sector has lost.

**Nearly everyone is online, on a phone, on Facebook**

- 98.0 million Filipinos use the internet (83.8%), with 95.8 million social media identities ([DataReportal, Digital 2026](https://datareportal.com/reports/digital-2026-philippines)).
- 94.9% of internet users use Facebook and 90.6% use Messenger; TikTok reaches 82.2% ([GMA News](https://www.gmanetwork.com/news/topstories/nation/991811/filipinos-time-tiktok-facebook-report/story/)). Sharing has to work first in Facebook and Messenger.
- Most visitors will come on a phone, so the 3D world must stay small, adapt to mid-range Android phones over mobile data, and fall back to 2D on weak ones. The same website must also work well on laptops and desktops.

**Payments are wallet-first**

- GCash counts 94 million registered users and 42.1 million monthly active users ([Digital in Asia](https://digitalinasia.com/gcash-ecosystem/)).
- PayMongo charges 2.23% for GCash, 1.79% for Maya, 1.34% for QR Ph and 3.125% + ₱13.39 for local cards, before 12% VAT on the fee, with no monthly fee ([PayMongo](https://paymongo.com/pricing)). On a ₱49 item, GCash costs about ₱1.22 in fees and a card about ₱16.71, so small purchases should be wallet and QR Ph only.

**The gap**

Light a Paw is global and not built around Filipino customs, wallets or aftercare partners. Crematorium tribute pages are scattered across businesses, and the PAWS wall is physical and costs ₱2,500. A free memorial built for the Philippines, in English with a Filipino option, that connects to all three is the opening.

## Concept and positioning

The proposal is **Alitaptap** (working name): a free Filipino online memorial where every pet's photo hangs in a glowing capiz lantern in open island parks, in a 3D world of the islands at dusk. Anyone can walk freely through the parks and see the pets; friends keep a lantern glowing by lighting it, offering a sampaguita or the pet's favourite treat, and writing a message.

**One-line positioning**

A free place to remember your pet, in English or Filipino, made for GCash and Undas.

**Why fireflies**

Alitaptap is a word every Filipino knows. In a Central Luzon legend, fireflies are the scattered pieces of a lost daughter's star ([The Aswang Project](https://www.aswangproject.com/alitaptap)). Kapampangan speakers say alipatpat, Bikol, Cebuano and Hiligaynon speakers say aninipot, and Waray speakers say bukatkat ([Michael Tan, Pinoy Kasi](https://michaeltanpinoykasi.blogspot.com/2007/08/fireflies.html)), so each region can see its own word on the site. A firefly is a small, living light, which fits a pet better than a candle in a hall.

**Name options**

| Name | Meaning | Strength | Watch-out |
| --- | --- | --- | --- |
| Alitaptap | Firefly (Tagalog) | Known nationwide, and it carries the visual idea | A volunteer firefly-sighting map already uses the name ([SciStarter](https://scistarter.org/alitaptap-a-global-firefly-map)); needs a trademark and domain check |
| Aninipot | Firefly (Bikol, Cebuano, Hiligaynon) | More ownable, Visayas-friendly | Less familiar in Luzon |
| Alaala ng Alaga | Memories of our pets | Plain and warm | Generic words are hard to trademark |

**Who it serves**

1. Fur parents who just lost a pet and want a place to put the photos, the story and the grief.
2. Family and friends, including relatives abroad, who want to show support from their phones or computers.
3. Crematoriums, vets and shelters that want a trustworthy place to send grieving families.

**How it is plainly different from Light a Paw**

|  | Light a Paw | Alitaptap |
| --- | --- | --- |
| Main view | 3D hall you walk through with an avatar | A 3D map of the islands, then free first-person walking around an outdoor island park with a beach, plaza, boardwalks and lantern trees; no visible avatar |
| Look | Framed photos on walls, purple-black theme | Pet photos in capiz lanterns hanging from trees, firefly gold, abaca-paper pages, banig weave accents |
| Gestures | Candle, flowers, guestbook | A light, a sampaguita, the pet's favourite treat, a message |
| Rhythm | Nightly candle hour at 9 pm | The family's own dates: 9th night, 40th day, first year, birthday, Undas |
| Place | No sense of where a pet lived | Optional province or Metro Manila city, so each region glows with its own pets |
| Language | Any language, translated for the family | English by default, with a Filipino option; Cebuano later |
| Money | Stripe in US dollars ($39 once, $9.99 a year) | GCash, Maya and QR Ph in pesos, from ₱49 |
| Giving | Donate to the SPCA | Links to PAWS, CARA and local shelters' own donation channels |
| Aftercare | None | Vetted crematorium partners, QR plaques for urns |
| Device | 3D scene | One website for laptops, desktops and phones, with nothing to install: a 3D world that adapts to each device, a 2D fallback, and light memorial pages for shared links |

## Design direction

The look is warm dusk over the islands: an open-air 3D world you walk through, and light, paper-textured pages for reading. It should feel Filipino, homey and hopeful rather than solemn, and nothing like an indoor hall.

**Visual concept**

- **World map:** a 3D diorama of the archipelago at takipsilim (dusk): stylised islands on a calm teal sea, mangroves along the coasts, a few bangka, and fireflies over the provinces where pets lived. Pick an island or province to go there.
- **Walking:** each province is an open island park at dusk with a beach, a small plaza, lantern trees and bamboo boardwalks into the mangroves. You walk anywhere in first person, with no visible avatar. On a laptop or desktop, you move with the W, A, S and D keys or the arrow keys, drag the mouse to look, or click the ground to walk there. On a phone, you use a thumb stick, drag to look, or tap the ground. A small round map shows where you are.
- **Lanterns:** every public memorial's photo hangs inside a capiz-shell lantern in the park's trees, with the pet's name on a small wooden plaque, so visitors see everyone's pets. Click or tap a lantern to light it or open the memorial.
- **Groves:** a park fills in groves of about 150 lanterns. New groves open along its paths and boardwalks as a province fills, the round map and search jump between groves, and only the nearest grove's photos load. Metro Manila has one park per city.
- **Memorial:** the pet's own page is light 2D on abaca-paper cream, with the photo in a capiz frame that glows when someone lights it, so shared links load fast.
- **Screens:** one responsive website. On a laptop or desktop, the 3D world fills the window under a top menu, with a side panel for the chosen pet and nearby lanterns, and memorial pages use two columns. On a phone, the same pages stack into one column, with a thumb stick for walking.
- **Materials:** matte, hand-painted textures with a paper-craft feel, banig weave on bangka sails and page dividers, and capiz lanterns lit from inside. No glossy realism.
- **Art:** 3D models by a Filipino 3D artist, plus 2D illustrations for pages and the fallback map. No stock assets, and no paw print as the logo.
- **Kept out on purpose:** indoor halls, walls of framed photos, a visible avatar, candles as the main gesture, and a purple-black palette.

**Palette**

| Name | Hex | Use |
| --- | --- | --- |
| Dagat teal | #143D4C | Sea and sky of the 3D world; white or gold text on it |
| Alitaptap gold | #F4C95D | Glows, lit states, primary buttons with Kape brown text |
| Capiz pearl | #F3EDE2 | Cards and photo frames |
| Abaca cream | #FBF8F2 | Page background |
| Sampaguita white | #FFFFFF | Offerings, text over the 3D world |
| Mangga orange | #E8833A | Secondary buttons and highlights, with Kape brown text |
| Deep mangga | #B4561C | Links and small orange text on light backgrounds |
| Dahon green | #4F7A5A | Secondary accents and success states |
| Kape brown | #3A2E28 | Body text |

Every text pairing above passes WCAG AA contrast: Kape brown on Abaca cream is 12.4:1, gold on Dagat teal 7.4:1, and Kape brown on Mangga orange 4.8:1. White text on Mangga orange fails at 2.7:1, so it is not used.

**Type**

- Headings: Fraunces, a soft, warm serif.
- Body and interface: Plus Jakarta Sans, a sans-serif designed in Indonesia.
- Both are free on Google Fonts. Body text is 17–18 px on phones and 18 px on laptops and desktops.

**Motion**

- Fireflies drift slowly around the lanterns, and a new light makes a lantern flare for a few seconds.
- Walking is a calm stroll at one gentle speed, never running, and turns are smooth.
- On a family's chosen date, the invited lights pulse together, borrowing how riverbank fireflies in Southeast Asia flash in sync ([Michael Tan, Pinoy Kasi](https://michaeltanpinoykasi.blogspot.com/2007/08/fireflies.html)).
- With the device's reduce-motion setting on, walking moves in short steps without camera sway, and fireflies glow without drifting. Weak phones or computers, and low-data mode, get a 2D map and a list instead of the 3D world.

**Voice**

- Plain, gentle English by default, never preachy: “Light a firefly for Bantay”, “Leave a message”, “Thank you for the love”. The Filipino option is written by a native speaker, not machine-translated: “Sindihan si Bantay”, “Mag-iwan ng mensahe”, “Salamat sa pagmamahal”.
- The family picks the wording for death (“passed away”, “crossed the rainbow bridge”, or pumanaw in Filipino), and the site echoes it.
- No guilt-driven upsells: grief is not a sales funnel.

**Filipino-first touches**

- Species list starts with Aspin and Puspin, then breeds, then chickens and roosters, birds, fish, rabbits and hamsters.
- Offerings are a light, a sampaguita garland, and the pet's favourite (“paborito niya” in Filipino): a biscuit, fish, ball or tsinelas. This mirrors the food and toys families leave at the PAWS wall on Undas ([Inquirer](https://newsinfo.inquirer.net/?p=1853535)).
- Optional reminders for the 9th night, 40th day, babang luksa, birthday, adoption day and Undas.
- Later: the pet's name in Baybayin as a keepsake, with transliteration checked by an expert.

## Features

The first release does one thing well: make a memorial in a minute, share it on Messenger, and let people light it. Rituals, paid extras and partners follow once people are using it.

**MVP (launch)**

| Feature | What it does |
| --- | --- |
| Create a memorial | Photo, name, species, optional dates and province, a few lines of story. Sign-in by a one-time code sent to email, or with Google or Facebook, no password |
| Memorial page | Photo in the capiz frame, dates, story, up to 5 photos, counts of lights, offerings and messages |
| Light, offer, message | Anyone can light without signing in (rate-limited). Offerings: sampaguita or the pet's favourite. Messages carry a name and are screened |
| 3D islands and parks | A 3D map to pick a province, then free first-person walking around its island park (keyboard and mouse on a computer, thumb stick on a phone), where every public pet's photo hangs in a lantern; click or tap one to light or open it; a small round map; list view, name search, filters, a “dates today” strip, and a 2D map on weak devices |
| Sharing | Share image sized for Facebook and Messenger, drawn in the browser when the memorial is saved, copy link, downloadable QR code |
| Privacy | Public (in the 3D world), unlisted (link only) or family-only; owners can hide messages, export everything, or delete |
| Safety | Automatic image and text screening, a “sensitive photo” box for owners, a report button on every photo and message, and an admin queue |
| Language and access | English by default with a one-tap Filipino switch the site remembers; messages in any language; low-data mode, reduce-motion support, layouts from 360 px-wide phones to wide desktop screens |

**Phase 2 (months 4–6)**

- Date reminders by email and SMS: 9th night, 40th day, babang luksa, birthdays, Undas.
- Text-message sign-in codes, sent to Semaphore through Supabase's Send SMS Hook, because Supabase has no built-in Semaphore support.
- Light-together invites (“Sabay-sabay” in Filipino): the family asks friends to light together on a date, and the firefly pulses with every light.
- Paid upgrades in pesos (see the revenue section) and seasonal offerings, such as a parol light at Christmas.
- Keepsakes made with local makers: photo cards with QR codes, capiz ornaments with the pet's name, wooden QR plaques.
- Cebuano (Bisaya) interface.
- “Give in their memory” (“Tulong sa kanilang alaala” in Filipino): donate through a shelter's own donation page or GCash QR. The site never holds the money.
- A grief page in English and Filipino with pet-loss guidance and crisis hotlines.

**Phase 3 (months 7–12)**

- Partner portal for crematoriums and vets: create memorials for their clients, a co-branded remembrance card, QR plaques for urns.
- Vetted aftercare directory that shows each partner's mayor's permit and other checked documents.
- “Undas ng mga Alaga”: the whole world lights up on 1–2 November, with a guided bangka ride down a river of lit firefly trees.
- Add-to-home-screen icon and push notifications, straight from the browser, with no app store.

**Main user flows**

Making a memorial (the owner):

1. Choose “Make a memorial” (“Gumawa ng alaala” in Filipino).
2. Pick a photo; the browser crops it, makes a small and a large copy without location data, and uploads both. Tick “sensitive photo” if it shows your pet after passing.
3. Enter the name, species and, if wanted, dates and province.
4. Write a few lines or answer a prompt.
5. Enter an email or mobile number and the one-time code.
6. After automatic checks the firefly appears, and a share card is ready for Facebook and Messenger.

Visiting (a friend):

1. Open the link from Messenger.
2. See the photo and story, then tap “Light” (“Sindihan” in Filipino).
3. Optionally leave an offering or a message with a name.
4. The owner gets one gentle daily digest, not a ping per light.

Walking the island park (any visitor):

1. Pick an island, then a province, on the 3D map.
2. Walk anywhere in its park with the keyboard and mouse or the thumb stick, or click or tap the ground to go there; each lantern shows a pet's photo and name.
3. Click or tap a lantern to light it, leave a sampaguita, or open the memorial.
4. Use search to walk straight to a pet you are looking for, or switch to the list view.

Remembering on the dates:

1. The owner picks which dates to mark.
2. On each date the owner gets a reminder and a ready-made invite to share.
3. Friends light together, and the firefly pulses with each light.

## Architecture and tech stack

A static React site on Cloudflare, with a few small Workers for the parts that need a server, sits between visitors' browsers (on phones, laptops and desktops) and five managed services. Everything starts on free plans, so there are no servers to run and the only fixed cost at launch is the domain.

&#91;embedded content: architecture · 3 front-door parts, 5 services\]

Cloudflare serves the pages, the 3D world's files and the photos from R2, with no download fees. The browser makes each photo's two sizes and uploads them straight to R2 through short-lived signed links. Workers sign those links, send new photos and messages to moderation, add share tags for Messenger and take payment webhooks; time spent waiting on those services doesn't count toward the free plan's 10 ms of CPU per request.

| Layer | Choice | Why |
| --- | --- | --- |
| Front end | React with Vite, built as a static site: one responsive website for phones, laptops and desktops, with no app-store app | Static files are free to serve and load fast on any device; a small Worker adds each memorial's share tags so Facebook and Messenger show rich previews |
| Languages | Route-based translation files, such as react-i18next | English at the main address and Filipino under /fil; the switch is remembered per visitor and account; emails, SMS and share cards follow each person's choice |
| 3D world | Three.js through React Three Fiber; models made in Blender and compressed as glTF (Meshopt geometry, KTX2 textures); a navigation mesh and simple collisions for free walking, with keyboard and mouse controls on computers and touch controls on phones | Fireflies and lanterns drawn as instanced meshes; each grove's pet photos are packed into one shared texture so the lanterns still draw together, then sharpen as you walk closer; a target of about 3 MB for the first 3D load, with a budget for each asset (engine and decoders, park models, the first grove's photos); quality steps up on desktops and down on weaker phones using detect-gpu |
| 2D fallback | SVG map and list | For devices without WebGL 2, low-data mode and reduce-motion users |
| Hosting | Cloudflare Pages and Workers, free plan | Static files are free and unlimited, Workers get 100,000 requests a day free, and commercial use is allowed; Vercel's free plan is for non-commercial use only |
| Database and sign-in | Supabase Free, Singapore region; Pro when limits near | Postgres with row-level security, email-code and Google or Facebook sign-in, scheduled jobs for reminders; free up to 500 MB and 50,000 monthly users |
| Photos, video and 3D files | Cloudflare R2 | No download fees and 10 GB free; the browser makes each photo's two sizes, so no paid image service is needed |
| Payments | PayMongo | GCash, Maya, QR Ph and cards, confirmed by webhook |
| Email and SMS | Resend free plan; Semaphore texts in phase 2 | Sign-in codes and reminders; 3,000 emails a month free; texts go through Supabase's Send SMS Hook |
| Moderation | OpenAI omni-moderation | Free screening of text and images |
| Bot protection | Cloudflare Turnstile | Invisible check before lights and messages |
| Analytics | Cloudflare Web Analytics plus an events table | Cookie-free page views from Cloudflare; shares, lights and upgrades logged as events in the database, since Cloudflare's tool has no custom events |
| Admin | Inside the app, behind two-factor sign-in | Moderation queue, partners, refunds |

A PHP team could use Laravel and MySQL instead, but that needs paid hosting from day one.

## Data, moderation and privacy

Collect as little as possible, screen everything public, and give owners full control. A grief site that leaks a home address or shows a cruel message loses trust instantly.

**Data model**

| Table | Key fields | Notes |
| --- | --- | --- |
| users | id, email or mobile, display name, language (English by default) | No passwords; one-time codes or Google or Facebook sign-in |
| pets | id, owner, name, species, breed, birth and passing dates, place, story, visibility, status | Place is a province or Metro Manila city, never an address |
| places | code, name, region, type (province or city), park, number of groves | 82 provinces plus Metro Manila's 16 cities and Pateros |
| family\_members | pet, email or user, invited by, accepted date | Who can open a family-only memorial |
| media | id, pet, type, storage key, screening status, sensitive flag | Originals private; resized copies public; sensitive photos never enter the 3D world |
| tributes | id, pet, type (light, offering, message), name, text, time, status | Messages and offerings; lights go to daily counts |
| light\_counts | pet, date, count | One row per pet per day keeps the database small |
| light\_events | pet, date, time, invite link | Phase 2: light-together |
| reminders | pet, date type, channel, next date, consent date and wording | Opt-in only, with proof of consent |
| orders | id, user, pet, item, amount in pesos, gateway reference, status | No card or wallet details stored |
| partners | id, type, name, documents checked, donation link | Shelters, crematoriums, vets |
| reports | target, reason, status, reviewer | Audit trail for every takedown |
| events | name, pet, session, time, details | Free analytics: shares, lights, upgrades |

**Moderation**

- Every photo and message passes OpenAI's moderation model, which screens text and images and is free to use ([OpenAI](https://developers.openai.com/docs/guides/moderation)), plus a Filipino and English word list.
- Graphic photos (an injured or deceased pet) stay out of the 3D world and show blurred, with tap-to-view, on the memorial page.
- Automatic screening can pass a calm photo of a pet after it died. Owners can tick “sensitive photo” and visitors can report a photo as upsetting; either keeps it out of the 3D world until reviewed.
- Messages cannot contain links or phone numbers, which blocks most spam and scams. Lights and messages are rate-limited, with an invisible bot check.
- No fundraising on memorial pages. Giving goes only to vetted shelters' own channels.
- Every photo and message has a report button, and reports reach a review queue with a 24-hour target. Owners can hide any message on their pet's page at once.

**Privacy by design**

- Location is a province picked from a list. Phone photos often carry GPS coordinates, so the site strips that metadata on upload.
- No field asks for religion: the dates are labelled by day count (9th night, 40th day), not by faith.
- Visitors can light without an account; names on messages are optional. Only public memorials hang in the park lanterns; unlisted and family-only pets never appear there.
- Owners can export everything or delete a memorial; deleted media is purged from storage and backups within 30 days.
- Database and storage sit in the Singapore region, close to Philippine users. Screening sends photos and messages to OpenAI, a US company that keeps no copy of moderation requests, and email goes through Resend; the privacy notice names each of these services and where they process data.
- Access rules are enforced inside the database (row-level security), uploads use short-lived signed links, and admin accounts require two-factor sign-in.

## Revenue model and pricing

The memorial stays free forever; money comes from small one-time upgrades, keepsakes and partner plans. On free tiers, the first ₱499 upgrade covers a month's running costs; seven a month pay for the paid tiers once you outgrow the free ones.

**Rules the pricing follows**

- No ads, and user data is never sold.
- Small one-time prices instead of subscriptions for families; no auto-renewal traps.
- Wallets and QR Ph for every item. Cards only from ₱299 up, because the card fee's fixed ₱13.39 eats small sales.
- Giving goes straight to shelters and never passes through the site.

**Proposed prices (to test in interviews)**

| Offer | Price | What it includes |
| --- | --- | --- |
| Memorial | Free | One pet, 5 photos, unlimited lights, offerings and messages, share card and QR code |
| Pamana upgrade | ₱499 once per pet | 30 photos, a 60-second video, special frames, a printable remembrance card |
| Pamilya plan | ₱1,499 once | Up to 10 pets with Pamana features |
| Special offerings | ₱20–₱49 each | Seasonal lights such as a parol at Christmas, a birthday cake |
| Kaibigan ng Alitaptap | ₱99 a month | Optional supporter tier: a badge and early features, sold with an invoice rather than as a donation |
| Keepsakes | ₱299–₱1,999 | QR photo card, capiz ornament, wooden QR plaque, made by local partners |
| Partner plan | ₱150 per client memorial or ₱2,500 a month | Crematorium and vet portal, co-branded cards, verified listing |

For scale: Light a Paw's lifetime family plan is US$39, about ₱2,500, and its yearly plan US$9.99, about ₱640, at ₱64.15 to the dollar ([GMA News, 3 December 2026](https://www.gmanetwork.com/news/money/economy/1011578/peso-dives-to-p64-148-1/story/)).

**Payment fees and break-even**

| Price | GCash fee with VAT | Card fee with VAT |
| --- | --- | --- |
| ₱49 | ₱1.22 | ₱16.71 |
| ₱99 | ₱2.47 | ₱18.46 |
| ₱299 | ₱7.47 | ₱25.46 |
| ₱499 | ₱12.46 | ₱32.46 |
| ₱1,499 | ₱37.44 | ₱67.46 |

Fees use PayMongo's published rates ([PayMongo](https://paymongo.com/pricing)). A ₱499 upgrade paid by GCash nets ₱486.54, so one upgrade covers the ₱56 a month the site costs on free tiers; 7 a month cover the paid tiers (about ₱3,300) and 10 cover them once SMS reminders start (about ₱4,600), before taxes.

## Legal and compliance checklist

Before launch the site needs a registered business, a privacy setup under the Data Privacy Act, proper disclosures for anything it sells, and a giving model that avoids public solicitation. This is a research summary, not legal advice; a Philippine lawyer should review it before launch.

| Area | What to do | Source |
| --- | --- | --- |
| Business registration | Register the business name with DTI (₱2,030 for national scope, including stamp tax), then get a barangay clearance and mayor's permit. A one-person corporation with the SEC is the alternative if you want liability protection | [DTI BNRS](https://bnrs.dti.gov.ph/faq) |
| Taxes | Register with the BIR before selling and issue BIR-registered invoices. VAT applies above ₱3 million in yearly sales. A 2026 BIR circular (RMC 38-2026) requires online sellers to display a BIR Registration Seal Badge on their site, and e-invoicing rules for covered sellers start 31 December 2026 | [Respicio law firm summary](https://www.respicio.ph/commentaries/do-online-e-commerce-sellers-need-to-register-with-bir-and-issue-electronic-invoices-under-current-regulations-in-the-philippines) |
| Data privacy (RA 10173) | Publish a privacy notice, get consent for optional data, and name a data protection officer. NPC registration is mandatory for 250+ employees, sensitive data of 1,000+ people, or risky processing; otherwise register voluntarily or file the notarised sworn declaration | [NPC](https://privacy.gov.ph/?p=41669), [NPC registration FAQ](https://privacy.gov.ph/?p=1853) |
| Data breaches | Keep a response plan: covered breaches must be reported to the NPC and affected people within 72 hours | [NPC](https://privacy.gov.ph/?p=68) |
| Online selling (RA 11967) | The Internet Transactions Act has been in full effect since 20 June 2025. Every paid item shows its price, description and the seller's contact details; the DTI can order takedowns and issue subpoenas | [Daily Tribune](https://tribune.net.ph/2025/06/29/dti-starts-e-commerce-laws-full-enforcement) |
| Public solicitation (PD 1564) | A donate button or posted e-wallet counts as solicitation and needs a DSWD permit (₱500 regional, ₱1,000 national, 7 working days). Avoid it: send giving to shelters' own permitted channels and sell the supporter tier as a product. Have a lawyer confirm | [DSWD HELPS FAQ](https://helps.dswd.gov.ph/Home/PubSolFAQ/) |
| User messages | Terms of use, a report-and-takedown process, and moderation records, because a defamatory message can lead to a cyber-libel complaint under the Cybercrime Prevention Act (RA 10175) | Statute |
| Brand and art | Search and file the trademark at IPOPHL: about ₱2,670 for one class as a small entity (filing ₱1,200, publication ₱900, certificate ₱570). Get a written copyright assignment from the illustrator. Copy nothing from Light a Paw | [IPOPHL](https://www.ipophil.gov.ph/trademark/filing/) |
| Payments | Use a licensed gateway so the site never touches card data, and publish a refund policy | [PayMongo](https://paymongo.com/pricing) |
| SMS reminders | Text only people who opted in, through a provider that registers the sender name | Provider terms |

## Timeline

With work starting on 4 January 2027, a small team reaches a closed beta in mid-May and public launch on 7 June 2027, leaving almost five months to grow before Undas on 1–2 November.

&#91;embedded content: roadmap · January to November 2027\]

The chart assumes a small hired team. Building it yourself on free tiers adds eight to ten weeks, mostly for the 3D world and free walking, so public launch moves to about mid-August 2027, still about 11 weeks before Undas. Two gates hold the dates honest:

1. Build starts only once the name is cleared and at least two crematoriums have agreed to the beta.
2. Public launch waits until the beta has run a full week with no report left unreviewed for more than 24 hours.

## Budget

Start free: you build it yourself on free tiers, so launch needs about ₱5,400 in cash plus LGU permits, and the site costs about ₱56 a month. Paid tiers come only when traffic or revenue calls for them: about ₱3,300 a month (₱4,600 with SMS), and about ₱14,700 a month at around 100,000 memorials. Hiring a small team instead costs about ₱549,000–₱1,094,000.

**One-time costs (₱)**

| Item | Free-first: you build it | Later, when revenue allows | Basis |
| --- | --- | --- | --- |
| Illustration and brand | 0: your own design and free Google Fonts | 60,000–150,000 | Estimate; get three quotes |
| 3D models: islands, boardwalks, mangroves, bangka, lanterns | 0: low-poly models you make in Blender, which is free | 80,000–200,000 | Estimate; get three quotes from Filipino 3D artists |
| Developers and designer | 0: you, with AI coding tools | 335,000–572,500 | Full-stack developer 3 months, WebGL developer 8–9 weeks, UI/UX designer 2 months part-time ([Second Talent](https://www.secondtalent.com/developer-rate-card/philippines-full-stack/)) |
| Copywriting, translation, testing | 0: you, friends and beta families | 15,000–40,000 | Estimate |
| Lawyer review of terms and privacy | 0 at launch: templates and the NPC's guidance | 20,000–50,000, before taking payments | Estimate |
| Business registration and permits | 2,030 for DTI, plus LGU permits once you sell | 7,030–17,030 | DTI ₱2,030 ([DTI BNRS](https://bnrs.dti.gov.ph/faq)) plus estimated LGU permits |
| Trademark, one class | 2,697 | 2,697 | Small-entity fees plus the 1% legal research fee ([IPOPHL](https://www.ipophil.gov.ph/trademark/filing/)) |
| Domain | 671 a year for a .com | 4,149 for a .ph, then 5,339 a year | .com at cost from [Cloudflare Registrar](https://www.cloudflare.com/application-services/products/registrar/buy-com-domains); .ph from [Hostinger](https://www.hostinger.com/ph/tld/ph-domain) |
| Budget Android test phone | 0: borrow one | 5,000–8,000 | Estimate |
| Launch marketing | 0: Facebook groups, crematorium partners, Undas press | 20,000–50,000 | Your choice |
| **Total** | **about 5,400 plus LGU permits** | **about 549,000–1,094,000** |  |

**Monthly running costs (₱)**

| Item | Launch on free tiers | Move to paid when | Paid cost | Basis |
| --- | --- | --- | --- | --- |
| Cloudflare Pages and Workers: website | 0: static files free and unlimited; 100,000 Worker requests a day | Worker requests pass about 70,000 a day | 321 (US$5) | [Cloudflare Workers](https://developers.cloudflare.com/workers/platform/pricing/) |
| Supabase: database and sign-in | 0: 500 MB database, 1 GB files, 50,000 monthly users, no automatic backups | The database nears 400 MB, or before paid features launch | 1,604 (Pro, with daily backups); 4,811 at about 100,000 memorials | Pro US$25 with a US$10 compute credit; Medium compute (US$60) at scale ([Supabase](https://supabase.com/pricing)) |
| Cloudflare R2: photos and 3D files | 0 up to 10 GB, with no download fees | Past 10 GB | 47 at 50 GB; 225 at 200 GB | US$0.0185 per GB a month after 10 GB ([Cloudflare R2](https://developers.cloudflare.com/r2/pricing/)) |
| Resend: sign-in codes and email | 0: 3,000 emails a month, 100 a day | Sign-ins pass about 80 a day | 1,283 (US$20); 3,015 at about 80,000 emails | [Resend](https://resend.com/pricing) |
| Semaphore: SMS | Not used at launch | Phase 2 reminders and text sign-in | 1,254 for 2,000 texts; 6,272 for 10,000 | ₱0.56 a text before VAT ([Semaphore](https://www.semaphore.co)) |
| Moderation, bot check, page analytics | 0 | Stays free | 0 | OpenAI moderation, Cloudflare Turnstile and Web Analytics |
| Domain (.com) | 56 | Paid yearly from the start | 56 | ₱671 a year ([Cloudflare Registrar](https://www.cloudflare.com/application-services/products/registrar/buy-com-domains)) |
| **Total** | **about 56** |  | **about 3,300 (4,600 with SMS); about 14,700 at 100,000 memorials** |  |

Dollar prices are converted at ₱64.15 to US$1, and payment fees are left out because they scale with sales. A live site never sits idle for a week, so Supabase won't pause it, but its free plan has no automatic backups: run a free weekly database backup to R2. Set usage alerts on every service, and switch on Supabase Pro and Workers Paid by October, before the Undas rush. Vercel's free plan is not an option, because it is for non-commercial use only. The 3D world's files come from R2 through Cloudflare with no download fees, so they barely change these costs.

## Launch and growth plan

Grow through the moments when people already grieve and gather: the crematorium handover, the Messenger share and Undas. Paid ads come last.

| Channel | How it works | Why it fits |
| --- | --- | --- |
| Crematorium and vet partners | A QR card in every urn box and at the clinic: “Your pet's memorial is ready” | Reaches families at the moment of loss, and gives partners a free aftercare touch |
| Messenger and Facebook | Every memorial's share card invites friends to light it | Facebook reaches 94.9% of internet users and Messenger 90.6% |
| Shelters | PAWS, CARA and local rescues get a “give in their memory” link and can post memorial stories | PAWS already asks for donations in honour of departed pets ([Inquirer](https://newsinfo.inquirer.net/?p=1853535)) |
| Seasons | “Undas ng mga Alaga” lights up the 3D world on 1–2 November; parol lights at Christmas | News desks cover pet memorials every Undas ([Philstar](https://www.philstar.com/lifestyle/pet-life/2025/11/01/2484153/paws-opens-memorial-wall-visitors-undas)) |
| Pet communities | Pet-owner Facebook groups and pet creators sharing their own memorials, with consent | Word of mouth from people who have lost pets |
| Press | Pitch “fireflies over the islands” to lifestyle desks | Dexerto and Grupo Animal covered Light a Paw within two weeks of its opening |

**First-year targets (adjust after the beta)**

| Milestone | Target |
| --- | --- |
| Closed beta | 50 families, 3–5 crematoriums, 1–2 shelters |
| 60 days after public launch | 1,000 memorials; 30% shared at least once |
| Undas 2027 | 10,000 memorials; 100,000 lights over 1–2 November |
| End of year one | 3% of memorials upgraded; 10 paying partners |

Track weekly, from the events table: new memorials, share rate, lights per memorial, return visits on reminder dates, paid conversion, refunds, and how long reports wait for review.

## Risks and mitigations

The biggest risks are abuse in public messages, too few paying users, and a 3D world that runs badly on budget phones; all three are handled by design choices made before launch.

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| Trolls, spam and scams in messages | High | Screening, no links or phone numbers, rate limits, 24-hour review, owners hide messages instantly |
| Too few people pay | High | Run on free tiers until revenue covers paid plans, add partner plans and keepsakes, test prices in interviews before building checkout |
| The 3D world runs slowly or uses too much data on budget phones | High | A budget of about 3 MB for the first 3D load, split per asset, with each grove's photos packed into one texture, quality that steps down on weaker phones, a 2D fallback, and shared links that open a light memorial page first |
| Free walking confuses visitors or makes some feel motion-sick | Medium | A small round map, search that walks you to a pet, one gentle walking speed, a still camera in reduce-motion mode, and a list view |
| The 3D world drifts toward Light a Paw's look | Medium | Written design rules (outdoors only, photos in lanterns rather than wall frames, first-person walking with no visible avatar) and a side-by-side check at every design review |
| Light a Paw or another global site adds Filipino features | Medium | Compete on what is slow to copy: local partners, GCash, Filipino customs and voice; sign partners early |
| Graphic or upsetting photos on public pages | Medium | Image screening, blur with tap-to-view, keep such photos out of the 3D world |
| A partner crematorium is caught in a scandal | Medium | Check permits and visit sites before listing, sign written agreements, remove a partner within a day |
| Legal exposure: privacy, solicitation, cyber libel | Medium | Lawyer review, privacy by design, no fundraising on the site, a takedown process |
| Moderating grief wears the founder down | Medium | Written moderation rules, a second reviewer by month 6, fixed hours for the queue |
| Name or trademark clash | Medium | IPOPHL search before any design work; keep two backup names |
| Customs differ across faiths and regions | Medium | Every date optional, neutral wording, a small advisory group from Luzon, Visayas and Mindanao |
| A free-tier limit is hit at a busy moment, or data is lost without backups | Medium | Usage alerts on every service, a free weekly database backup to R2, and paid tiers switched on by October, before Undas |
| Media costs spike with video | Low | Video only in paid upgrades, compression, storage without download fees |

## Next steps for the first two weeks

The first two weeks validate the idea and lock the name before any money goes into design or code.

- [ ] Choose the name; run an IPOPHL trademark search and check the .com and .ph domains.
- [ ] Interview 10 people who lost a pet in the past year: test the firefly idea, the dates and the ₱499 price.
- [ ] Contact 5 crematoriums, PAWS and CARA about a beta partnership.
- [ ] Brief three Filipino illustrators and three 3D artists, and collect quotes.
- [ ] Start on the free-first path; hire help only when revenue allows.
- [ ] Register the business name with DTI and book a lawyer review.
- [ ] Open Supabase (Singapore region), Cloudflare (Pages, Workers and R2) and a PayMongo test account, and buy the .com at Cloudflare Registrar.
- [ ] Build a rough 3D island-park test scene with free walking, 50 photo lanterns and a memorial page, then test them with 5 people on budget Android phones and on laptops.

## Sources

All pages were read in November and December 2026; prices can change, so recheck them before you commit money.

**Light a Paw**

- [Light a Paw](https://lightapaw.com/)
- [Dexerto: virtual memorial goes global, 12 November 2026](https://www.dexerto.com/entertainment/mans-virtual-memorial-for-his-dog-goes-global-and-now-has-tributes-to-17000-pets-3427714/)
- [Grupo Animal: Light a Paw, 17 November 2026](https://grupoanimal.mx/tendencias/light-a-paw-el-memorial-virtual-para-mascotas-de-todo-el-mundo)

**The Philippines**

- [GMA News: SWS survey on pets in Filipino households](https://www.gmanetwork.com/news/lifestyle/familyandrelationships/883615/sws-64-of-pinoy-households-are-fur-parents-67-are-plant-parents/story)
- [Inquirer: PAWS repairs memorial tiles for Undas](https://newsinfo.inquirer.net/1999709/paws-repairs-pet-memorial-tiles-for-upcoming-undas/amp)
- [Inquirer: PAWS memorial wall](https://newsinfo.inquirer.net/?p=1853535)
- [Philstar: PAWS opens memorial wall for Undas, 1 November 2025](https://www.philstar.com/lifestyle/pet-life/2025/11/01/2484153/paws-opens-memorial-wall-visitors-undas)
- [Wikipedia: Funeral practices and burial customs in the Philippines](https://en.wikipedia.org/wiki/Funeral_practices_and_burial_customs_in_the_Philippines)
- [Philstar: Paws and Remembrance, 26 July 2025](https://www.philstar.com/lifestyle/2025/07/26/2460672/paws-and-remembrance-saying-goodbye-pets-today/amp/)
- [Daily Tribune: honouring deceased pets around Metro Manila, 1 November 2025](https://tribune.net.ph/2025/11/01/beyond-the-rainbow-bridge-how-to-honor-deceased-pets-around-metro-manila)
- [Daily Tribune: Beyond a rainbow bridge, November 2026](https://tribune.net.ph/2026/11/17/beyond-a-rainbow-bridge)
- [DataReportal: Digital 2026 Philippines](https://datareportal.com/reports/digital-2026-philippines)
- [GMA News: Filipinos' time on TikTok and Facebook](https://www.gmanetwork.com/news/topstories/nation/991811/filipinos-time-tiktok-facebook-report/story/)
- [Digital in Asia: GCash ecosystem](https://digitalinasia.com/gcash-ecosystem/)
- [GMA News: peso closes at ₱64.148, 3 December 2026](https://www.gmanetwork.com/news/money/economy/1011578/peso-dives-to-p64-148-1/story/)
- [The Aswang Project: the legend of Alitaptap](https://www.aswangproject.com/alitaptap)
- [Michael Tan, Pinoy Kasi: Fireflies](https://michaeltanpinoykasi.blogspot.com/2007/08/fireflies.html)
- [SciStarter: Alitaptap global firefly map](https://scistarter.org/alitaptap-a-global-firefly-map)

**Law and compliance**

- [NPC: registration under Circular 2022-04](https://privacy.gov.ph/?p=41669) and [registration FAQ](https://privacy.gov.ph/?p=1853)
- [NPC: personal data breach notification](https://privacy.gov.ph/?p=68)
- [DSWD HELPS: public solicitation FAQ](https://helps.dswd.gov.ph/Home/PubSolFAQ/)
- [Daily Tribune: Internet Transactions Act in full effect, 29 June 2025](https://tribune.net.ph/2025/06/29/dti-starts-e-commerce-laws-full-enforcement)
- [DTI Business Name Registration System FAQ](https://bnrs.dti.gov.ph/faq)
- [Respicio: BIR registration and invoicing for online sellers, 15 June 2026](https://www.respicio.ph/commentaries/do-online-e-commerce-sellers-need-to-register-with-bir-and-issue-electronic-invoices-under-current-regulations-in-the-philippines)
- [IPOPHL: trademark application fees](https://www.ipophil.gov.ph/trademark/filing/)

**Costs and tools**

- [PayMongo pricing](https://paymongo.com/pricing)
- [Supabase pricing](https://supabase.com/pricing)
- [Vercel pricing](https://vercel.com/pricing)
- [Vercel fair use guidelines: Hobby is non-commercial only](https://vercel.com/docs/limits/fair-use-guidelines)
- [Cloudflare Workers pricing and free plan](https://developers.cloudflare.com/workers/platform/pricing/)
- [Supabase Send SMS Hook](https://supabase.com/docs/guides/auth/auth-hooks/send-sms-hook)
- [OpenAI: data controls by endpoint](https://developers.openai.com/api/docs/guides/your-data)
- [Cloudflare Web Analytics FAQ](https://developers.cloudflare.com/web-analytics/faq/)
- [Cloudflare Registrar: .com at cost](https://www.cloudflare.com/application-services/products/registrar/buy-com-domains)
- [Resend pricing](https://resend.com/pricing)
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- [Semaphore SMS](https://www.semaphore.co)
- [OpenAI moderation guide](https://developers.openai.com/docs/guides/moderation)
- [Hostinger: .ph domains](https://www.hostinger.com/ph/tld/ph-domain)
- [Second Talent: full-stack developer pay in the Philippines](https://www.secondtalent.com/developer-rate-card/philippines-full-stack/)
