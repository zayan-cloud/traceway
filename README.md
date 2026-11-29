# Traceway — K-Dub Hacks 2026, Track 2 (CUSMA evidence)

Traceway helps Avonbrook answer a buyer’s CUSMA evidence request for the AMB-240 Rev B hybrid steel/aluminium isolated equipment mount. A reviewer can go from a raw document to a proposed claim, inspect its evidence, and see which map entries and published buyer fields a change affects.

## Run locally

Use a recent Chrome or Edge with IndexedDB, Web Crypto, WebAssembly and `DecompressionStream('deflate-raw')`. Python 3 and `curl` are the server dependencies. Start the server from the project directory.

```sh
python3 serve.py --port 4176
```

Open **http://127.0.0.1:4176/** and choose **Try Avonbrook demo**, then start the demo on the sign-in page. Choose your copy of the event ZIP in setup. The demo starts in its own workspace and requires the supplied files.

To configure a local account from the terminal, run `python3 serve.py --configure-owner` before starting the server. Keep the same browser profile, host and port to reopen saved account data. A demo can resume during its active session. To rehearse from an empty workspace, sign out and choose **Try Avonbrook demo** again. Refreshing during OCR interrupts the file that is currently being read. Reopen import results and retry any interrupted row. Previously saved sources remain in the same browser workspace.

With Supabase configured, sign in with an existing Supabase email and password. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in the server environment, or put `url` and `publishableKey` in the ignored `private/supabase.json` file. The app uses a distinct browser vault per Supabase account. For isolated local-account testing alongside a Supabase configuration, run `python3 serve.py --port 4181 --supabase-config private/local-only.json` with the Supabase environment variables unset. On a first run without a configured account, **Create a local account** on the sign-in page accepts the one-time code shown in the server terminal.

Click the Tracey robot in the bottom-right corner and use **Files Q&A** to ask about records in the current workspace. Tracey uses its existing evidence joins and searches captured text and spreadsheet rows for other questions. Open a source under the answer to see its page, row, or message and download the original when available. Questions and documents are processed in the browser.

Use **Customize dashboard** in Tracey to arrange the CUSMA review, Product Map, and buyer passport widgets. Edit the preview and apply the order to save it in your current browser vault. For GPT layout drafts in signed-in workspaces, set `OPENAI_API_KEY` in the server environment and restart it. `TRACEWAY_OPENAI_MODEL` optionally overrides `gpt-4.1-mini`. OpenAI receives only the typed layout preference and the widget order. The fictional sample, demo sessions, and servers without a key can draft layouts locally.

| Route | Access |
| --- | --- |
| `/` or `/intro` | Intro, demo stats, and a session-aware dashboard link |
| `/login` | Configured email and password, or an isolated Avonbrook demo |
| `/dashboard` | Resume unfinished import or layout setup, or open the saved dashboard |
| `/dashboard#setup`, `/dashboard#dashboard` | Setup and the saved dashboard |
| `/dashboard#evidence`, `/dashboard#map`, `/dashboard#tracker`, `/dashboard#passport` | Existing review, map, tracker, and publication views |
| `/dashboard#updates` | Signed-in CUSMA Updates, company matches, and saved trade reviews |
| `/sample` | Populated fictional workspace with example notices, evidence, shipments, and a sample passport |
| `/#map`, `/#tracker`, `/#passport`, `/#evidence` | Original dashboard links, preserved after sign-in |
| `/buyer.html#…` | Standalone viewer for approved buyer snapshots |

The local server uses same-origin protected endpoints, an opaque `HttpOnly` same-site session cookie, and a salted PBKDF2 password verifier in the ignored `private/owner.json` file. Sessions expire after eight hours or when the server restarts. Configure additional accounts with `python3 serve.py --configure-owner --owner-file /path/to/account.json`, then pass `--additional-owner-file /path/to/account.json` when starting the server. The primary configured account adopts the older local vault on first use. Each demo start gets a separate workspace.

The dashboard shell is outside `dist/` and is served by `serve.py`. The app uses buildless HTML and JavaScript. The existing hosting manifest serves static assets. Internet access to the dashboard requires a compatible authentication backend. The local account boundary applies inside the app on a trusted device. Browser storage is account-scoped on that origin and device.

## Deploy for judges

Judges need a link they can open. The server is standard-library Python, so any host that runs `python3` works.

**Render (one click).** Push this repo to GitHub, then in Render choose **New → Blueprint** and select the repo. `render.yaml` starts `python3 serve.py --bind 0.0.0.0` on Render's `$PORT`, and the server automatically allows Render's public hostname (`RENDER_EXTERNAL_HOSTNAME`). The free plan sleeps when idle, so open the link once before judging.

**Any other host.** Run:

```sh
TRACEWAY_PUBLIC_HOSTS=your-app.example.com python3 serve.py --bind 0.0.0.0 --port $PORT
```

The server still rejects any `Host` header that is not loopback or listed in `TRACEWAY_PUBLIC_HOSTS` / `--public-host`, so the original DNS-rebinding protection stays in place. Behind an HTTPS proxy, `X-Forwarded-Proto: https` makes the session cookie `Secure` and same-origin checks expect `https://`. Judges sign in with **Try Avonbrook demo** (no account) or **Use sample data**. Both buttons are on the landing and sign-in pages.

## Models and services

| Piece | Used for | Where it runs |
| --- | --- | --- |
| PDF.js 4 | Text and page coordinates from native PDFs | Browser |
| Tesseract.js (English and French) | OCR for scanned pages and photos | Browser |
| On-device French → English glossary translator (`dist/translate.js`) | Shows an English translation under any French page, spreadsheet row or cited excerpt, including French lines inside English documents. It is labelled as automatic so reviewers check the original. | Browser |
| Deterministic extractors (`dist/extract.js`, `dist/reader.js`) | Joins BOM rows, receipts, invoices, certificates and declarations by part, supplier, lot and date | Browser |
| OpenAI `gpt-4.1-mini` (optional) | Drafts a dashboard layout from a typed preference. It receives only that sentence and the widget order. | Server, only when `OPENAI_API_KEY` is set |
| Public trade sources | Canada Gazette, Global Affairs Canada, CBSA, Federal Register, CBP, Secretaría de Economía, GDELT | Server fetch. Company data never leaves the browser. |
| Supabase Auth (optional) | Email and password sign-in | Server, only when configured |

## Judge walkthrough

1. Choose **Try Avonbrook demo** on the landing page and start it on the sign-in page. Drop or choose the organizer-provided `Avonbrook.zip`, optionally choose **Add Avonbrook website**, then select **Import files**. The ZIP yields 37 baseline records and nine BOM inputs. The public website adds three captures. Setup reports reading progress and opens **Product map** when the import produces mapped data.
2. On **Product map**, select a location or a row to inspect its source evidence. **Import or review files** returns to setup for file outcomes, retries and OCR notes. Setup also offers **Open Product Map** and **Continue to layouts** when their evidence is available. Use **Choose dashboard layout** from the map to pick a starting dashboard. Choose **Trade Compliance** to put the buyer request and unresolved claims at the top.
3. In **Evidence workspace**, open the buyer request and the original Brennick email. Compare the disputed tariff classification, incomplete blanket row and supplier ISO renewal notice. The historical casting claim opens its French certificate and the English interpretation. In **CUSMA tracker**, review the candidate origins for the plate, tube, clevis kit and isolator pad. Approving those four gives **4/9** reviewed origins. The denominator includes consumables. The tracker shows standard extended input values, currency and the unresolved balance.
4. Approve product identity in **Evidence workspace**. In **Buyer passport**, select identity and the origin summaries and publish version one. Open the standalone buyer link or export the approved JSON.
5. In **Evidence workspace**, choose **Import supplier declaration**. The impact panel identifies the previously unresolved fastener origin and the affected buyer field. Review the declaration, specification, validity dates and receipt. The identified receipt postdates the recorded buyer dispatch. Approval increases received-input coverage to **5/9**. Finished-unit consumption remains unverified.
6. In **Product map**, select the new pin, dotted route or manifest entry. Each opens the same evidence. The gusset and other unresolved origins stay listed. The shipment view distinguishes the actual buyer dispatch from historical purchase records, port of loading, receiving location and supplier address. Freight remains unknown where unsupported. A single invoiced purchase charge is counted once, separately from the buyer shipment and material costs.
7. Return to **Buyer passport**. Version one still contains four origin summaries. Re-select the changed field and publish version two. The new export includes five. Every published field links to an opaque reference in the internal evidence index.

The local recording at `submission/Traceway-demo.mp4` runs 2:26 and predates the direct file-to-map flow. The [walkthrough script](submission/DEMO.md) covers the current journey. Public judge access and YouTube publication remain open.

## CUSMA Updates

From **My dashboard** in the **Trade Compliance** layout, open **Trade updates needing review → Open CUSMA Updates**. Choose **Matched to company** and open the **U.S. – Mexico – Canada Agreement (USMCA)** guidance if the CBP source is available. The detail identifies the imported AMB-240 Rev B product, the Brennick request, and the Toledo dispatch. Open the linked evidence or save a review task. **Saved trade reviews** reopens it later. A task records what to investigate. Origin approvals and buyer publication still run through their existing controls.

The Python server checks healthy sources every 30 minutes while it is running. **Refresh updates** shares a 60-second server cooldown and joins the same single refresh process. Unavailable sources retry with increasing delays and respect `Retry-After`. The server saves last successful results and source checks in `private/cusma-updates.json`. Override the path with `--cusma-cache` when running an isolated server.

| Coverage | Public sources |
| --- | --- |
| Canada | Canada Gazette Parts I and II, the Global Affairs Canada CUSMA news index, and linked CBSA notices |
| United States | Federal Register document records and the official CBP USMCA trade page |
| Mexico | One Secretaría de Economía T-MEC consultation publication. Coverage is limited to that publication. |
| News | GDELT DOC 2.0 ArtList, a generic seven-day query. Discovery timestamps are distinct from publisher dates. |

**Source checks and cache** shows per-source health, match counts, and the last successful check. The app follows supported official links before assigning a substantive status. It uses date-qualified registration and official document metadata when available. A listing or media headline cannot establish applicability. The app records the public sources separately and matches them against company data locally in the browser. Public fetches contain generic source requests. Company documents, cost data, customer records, and saved review tasks stay in the workspace. The current shipment schema cannot support a shipment-level duty estimate without a confirmed classification and applicable customs value.

A hosted judge run requires a compatible authenticated server with a scheduler. The [acceptance record](submission/CHECKS.md) describes the earlier loopback verification and hosting blocker.

Choose **Use sample data** on the landing page, sign-in page, or file-import screen to open the populated dashboard. The fictional sample includes five simulated updates, 24 generated records, seven BOM inputs, and two shipments. The sample includes a tariff calculation, itemized freight, a reserved supplier declaration, and a labeled buyer passport. Its records, review tasks, and publications are stored in a separate browser workspace. Use **Open real workspace** to return to the regular dashboard and live feed. Use your authorized event ZIP for the judge walkthrough above.

In **CUSMA Updates**, choose a notice from **Map by notice** or use **Show on map** on a notice card. Select a pin, route, or mapped location to open the linked update or underlying company evidence. Hollow pins identify places mentioned by an update without a mapped company record. **Product Map → Trade impacts** opens the same layer beside the component-origin and shipment layers.

## Architecture and data control

```mermaid
flowchart LR
  A[Event ZIP, PDFs, scans,<br/>XLSX, EML, website] --> B[Browser reader<br/>PDF.js + local OCR]
  B --> C[Cited proposals<br/>value + source passage + page]
  C --> D{Human review<br/>approve / correct / defer}
  D --> E[(IndexedDB vault<br/>per account)]
  E --> F[CUSMA tracker]
  E --> G[Product Map]
  E --> H[Buyer passport<br/>frozen, allowlisted snapshot]
  I[Public trade sources] --> J[serve.py refresh<br/>every 30 min] --> K[CUSMA Updates<br/>matched locally]
  E --> K
```

| Stage | Implementation |
| --- | --- |
| Read authorized sources | The browser reads the ZIP directory and decompresses selected entries only. It also accepts individual PDFs, spreadsheets, email, Word, text, images and EDI. Import filters constrain the default scope and leave unrelated files alone. |
| Extract | PDF.js reads text and page coordinates. English/French Tesseract OCR runs locally when a page has insufficient text. XLSX/Word use local ZIP/XML readers. The EML reader decodes MIME text. The website capture script reads three public pages and preserves selected sections, URLs and capture times. |
| Link | Deterministic extractors join the released BOM, standard costs and receipts to part, supplier, date, heat/lot, invoice or blanket scope. Statements from the website remain claims. The reader keeps original bytes, the extracted passage and location together. Scope and human verification matter especially on noisy scans. |
| Review | IndexedDB stores source blobs, SHA-256 document IDs, proposals, reviewer decisions, reasons, share selections and publications. Transactional writes preserve review history. A signature of the value and cited evidence invalidates an earlier approval when the claim changes. Duplicate file bytes retain their original source identity. |
| Publish | The allowlist contains product identity, materials, assembly country, reviewed input-origin summaries and an applicable, scoped certification. The exporter requires both a reviewed claim and a current sharing selection. Each publication freezes the approved values and creates an internal citation index. The standalone buyer page uses only the public payload in a URL fragment and never opens the private database. |

The data flow is `original file → cited proposal → review decision → tracker / map → field approval → immutable snapshot`. The private graph could move to a company-controlled CMS by implementing collections for those objects behind authenticated storage. The public projection could continue serving the same schema.

Document extraction runs locally. The bounded rules make every join inspectable, including matched and rejected evidence. OCR confidence describes recognition quality. It does not establish the legal truth of the text. For website evidence, the server fetches the organizer's public pages. If the website is unavailable, the app uses the dated public capture. Refresh the bundled capture with `python3 tools/capture_website.py`.

## Verification

The isolated browser acceptance suite drives UI controls, checks original source bytes, switches between map and register, inspects actual downloaded JSON, and opens a buyer link in a new profile. It blocks requests to external providers. Supply the authorized ZIP from outside the repository.

```sh
node tests/sign-in.cjs http://127.0.0.1:4176/
node tests/onboarding.cjs /path/to/Avonbrook.zip http://127.0.0.1:4176/
node tests/product-map.cjs http://127.0.0.1:4176/
node tests/acceptance.cjs /path/to/Avonbrook.zip http://127.0.0.1:4176/
python3 -B -m unittest discover -s tests -p test_trade_updates.py
```

Install `playwright` and its Chromium browser for test development, or set `PLAYWRIGHT_MODULE` to an existing Playwright installation and `CHROME_PATH` to a Chrome executable. Set `TRACEWAY_TEST_EMAIL` and `TRACEWAY_TEST_PASSWORD` for an isolated configured test account. The onboarding suite also uses `TRACEWAY_TEST_SECOND_EMAIL` and `TRACEWAY_TEST_SECOND_PASSWORD` for an additional account on that server. `sign-in.cjs` accepts an optional second server URL for testing access with no configured accounts. See [acceptance results](submission/CHECKS.md).

Run the trade-impact browser test on a separate test port using the labeled fixtures. The fixture switch appears only when the server is started with `--cusma-fixtures`. Supply the exact Kestwood declaration from the authorized ZIP as a separate file for the second import.

```sh
python3 serve.py --port 4202 --cusma-cache /tmp/traceway-trade-test.json --cusma-fixtures tests/trade-fixtures.json
node tests/trade-updates.cjs /path/to/Avonbrook.zip /path/to/Kestwood_CUSMA_Certification_2026.pdf http://127.0.0.1:4202/
```

## What we'd build next

- Evidence matching covers one product and the supplied document layouts. Additional suppliers and revised layouts need extractor tests. Matching evidence for a purchased or received input does not prove which finished unit consumed it.
- No supported unit-level RVC or Canadian-content calculation follows from standard BOM cost alone. The tracker exposes known reviewed material costs, missing evidence and the disputed classification for human follow-up. It issues no certification.
- Buyer links are self-contained copies. They can be forwarded and cannot be revoked. Opaque evidence handles resolve in the publisher’s private vault. Production identity management, cross-device storage, digital signatures, backend backups and a public certificate registry would require a service.
- Next, join material issues to job travellers and dispatches, add authenticated versioned company storage, add certificate expiry reminders, and publish signed or revocable buyer references. Extend regression coverage with manufacturer-reviewed document variants.

## Third-party components

See [reader notices](dist/vendor/NOTICE.txt) and bundled licenses. The existing Traceway design and North American map are reused. Natural Earth provides world boundaries. The regional relief asset includes terrain credits. IBM Plex Sans, IBM Plex Mono and Source Serif 4 are bundled in `dist/assets/fonts` under the SIL Open Font License (licenses included), so the app makes no font requests to third parties. DM Sans remains in `dist/assets` with its license. The event archive is supplied by the organizers for local use and is excluded from the repository and hosting package.
