"""Fetch public trade metadata, independently of any Traceway workspace."""
import hashlib
import json
import os
import re
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path
from threading import Event, Lock, Thread
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree

CHECK_INTERVAL = 1800
COOLDOWN = 60
MAX_BYTES = 2_500_000
UA = 'Traceway/1.0 (public trade sources; 30-minute refresh)'
AGREEMENT = re.compile(r'\b(?:CUSMA|USMCA|ACEUM|T[ -]?MEC|NAFTA)\b|United States[–— -]+Mexico[–— -]+Canada Agreement', re.I)
TOPICS = {
    'Origin': r'rules? of origin|origin criterion|preferential origin|proof of origin|r[eè]gles? d.origine|reglas? de origen',
    'Certification': r'certifi(?:cat|caci)|origin declaration|proof of origin',
    'Classification': r'classif|tariff (?:heading|item|subheading)|\b(?:HS|HTS|HTSUS)\b',
    'Duties': r'\bdut(?:y|ies)\b|\btariffs?\b|surtax|Section 232|arancel',
    'Border procedures': r'customs procedures|import requirements|entry procedures|clearance|shipment|dispatch',
    'Joint review': r'joint review|examen conjoint|revisi[oó]n conjunta|trilateral (?:review|nego)|negotiat',
}
DAY = r'(?:\d{4}-\d{2}-\d{2}|(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2},? \d{4})'
HS = re.compile(r'(?<![\d.])(?:\d{4}\.\d{2}(?:\.\d{2,4})?|\d{6}(?:\d{2,4})?)(?![\d.])')
GDELT = 'https://api.gdeltproject.org/api/v2/doc/doc?' + urlencode({
    'query': '("CUSMA" OR "USMCA" OR "T-MEC" OR "ACEUM")', 'mode': 'ArtList',
    'format': 'json', 'timespan': '7d', 'maxrecords': 30, 'sort': 'DateDesc',
})
FEDERAL = 'https://www.federalregister.gov/api/v1/documents.json?' + urlencode({
    'conditions[term]': 'USMCA', 'order': 'newest', 'per_page': 20,
})
SOURCES = {
    'gdelt': ('GDELT news discovery', GDELT, 'International'),
    'gazette1': ('Canada Gazette · Part I', 'https://www.gazette.gc.ca/rss/p1-eng.xml', 'Canada'),
    'gazette2': ('Canada Gazette · Part II', 'https://www.gazette.gc.ca/rss/p2-eng.xml', 'Canada'),
    'gac': ('Global Affairs Canada', 'https://www.international.gc.ca/trade-commerce/trade-agreements-accords-commerciaux/agr-acc/cusma-aceum/news-nouvelles.aspx?lang=eng', 'Canada'),
    'cbsa': ('Canada Border Services Agency', 'https://www.cbsa-asfc.gc.ca/services/cusma-aceum/rr-eng.html', 'Canada'),
    'federal': ('U.S. Federal Register', FEDERAL, 'United States'),
    'cbp': ('U.S. Customs and Border Protection', 'https://www.cbp.gov/trade/priority-issues/trade-agreements/free-trade-agreements/USMCA', 'United States'),
    'mexico': ('Secretaría de Economía · T-MEC', 'https://www.gob.mx/se/prensa/consultas-publicas-para-la-revision-del-tratado-entre-mexico-estados-unidos-y-canada-t-mec', 'Mexico'),
}
OFFICIAL_HOSTS = {
    'gazette.gc.ca', 'www.gazette.gc.ca', 'www.international.gc.ca', 'www.canada.ca',
    'www.cbsa-asfc.gc.ca', 'cbsa-asfc.gc.ca', 'www.federalregister.gov', 'www.cbp.gov',
    'trade.cbp.gov', 'www.help.cbp.gov', 'www.govinfo.gov', 'www.gob.mx', 'www.dof.gob.mx',
}
HOSTS = OFFICIAL_HOSTS | {'api.gdeltproject.org'}


def now():
    return datetime.now(timezone.utc)


def iso(value):
    return value.isoformat(timespec='seconds') if value else None


def time_value(value):
    try:
        return datetime.fromisoformat(value)
    except (ValueError, TypeError):
        return None


def day(value):
    text = str(value or '').strip()
    for parser in (date.fromisoformat, lambda s: datetime.fromisoformat(s.replace('Z', '+00:00')).date(),
                   lambda s: datetime.strptime(s, '%B %d, %Y').date(),
                   lambda s: datetime.strptime(s, '%B %d %Y').date(),
                   lambda s: parsedate_to_datetime(s).date()):
        try:
            return parser(text).isoformat()
        except (ValueError, TypeError, OverflowError):
            pass
    return None


def public_url(value, base=None, official=False):
    try:
        parts = urlsplit(urljoin(base, value) if base else value)
        hostname = parts.hostname
        if (parts.scheme != 'https' or not hostname or parts.username or parts.password
                or parts.port not in (None, 443) or (official and hostname not in OFFICIAL_HOSTS)):
            return None
        if any(ord(c) <= 32 for c in parts.path):
            return None
        query = [(key, val) for key, val in parse_qsl(parts.query, keep_blank_values=True)
                 if not key.lower().startswith('utm_') and key not in ('fbclid', 'gclid')]
        return urlunsplit(('https', hostname, parts.path or '/', urlencode(query), parts.fragment))
    except (ValueError, TypeError):
        return None


class ProviderError(Exception):
    def __init__(self, message, status=None, retry=None):
        super().__init__(message)
        self.status, self.retry = status, retry


class PublicRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not public_url(newurl) or urlsplit(newurl).hostname not in HOSTS:
            raise ProviderError('Provider redirected outside its public source list.', code)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url):
    if not public_url(url) or urlsplit(url).hostname not in HOSTS:
        raise ValueError('Public source is outside the allowed hosts.')
    opener = build_opener(PublicRedirect)
    timeout = 22 if urlsplit(url).hostname == 'api.gdeltproject.org' else 8
    request = Request(url, headers={'User-Agent': UA, 'Accept': 'application/json, application/xml, text/html, */*'})
    for attempt in range(2):
        try:
            with opener.open(request, timeout=timeout) as response:
                payload = response.read(MAX_BYTES + 1)
                if len(payload) > MAX_BYTES:
                    raise ProviderError('Provider response exceeded the size limit.', response.status)
                return payload.decode(response.headers.get_content_charset() or 'utf-8', errors='replace'), response.status
        except HTTPError as error:
            wait = error.headers.get('Retry-After', '')
            retry = int(wait) if wait.isdecimal() else None
            if retry is None and wait:
                try:
                    retry = max(0, int((parsedate_to_datetime(wait) - now()).total_seconds()))
                except (ValueError, TypeError):
                    pass
            if error.code not in (502, 503, 504) or attempt or retry is not None:
                error.close()
                raise ProviderError(f'Provider returned HTTP {error.code}.', error.code, retry) from error
            error.close()
        except (URLError, OSError, TimeoutError) as error:
            if attempt:
                raise ProviderError('Provider connection timed out or was unavailable.') from error
        sleep(0.6)


def clean(value, length=300):
    return ' '.join(str(value or '').split())[:length]


class Page(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.sections, self.anchors, self.text = [], [], []
        self.skip = None
        self.anchor = None
        self.main = False
        self.main_text = []
        self.paragraphs = []
        self.issued = None
        self.feed(html)

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag in ('style', 'script', 'noscript'):
            self.skip = tag
        if self.skip:
            return
        if tag == 'main':
            self.main = True
        if tag == 'meta' and attrs.get('name', '').lower() in ('dcterms.issued', 'dcterms.created', 'datepublished'):
            self.issued = day(attrs.get('content'))
        if tag in ('p', 'li', 'tr'):
            self.sections.append([tag, [], []])
        if tag == 'a' and attrs.get('href'):
            self.anchor = [attrs['href'], []]

    def handle_data(self, data):
        if self.skip or not data.strip():
            return
        self.text.append(data)
        if self.main:
            self.main_text.append(data)
        for _, content, _ in self.sections:
            content.append(data)
        if self.anchor:
            self.anchor[1].append(data)

    def handle_endtag(self, tag):
        if self.skip:
            if tag == self.skip:
                self.skip = None
            return
        if tag == 'main':
            self.main = False
        if tag == 'a' and self.anchor:
            href, text = self.anchor
            self.anchor = None
            link = (href, clean(' '.join(text)))
            if self.sections:
                self.sections[-1][2].append(link)
            else:
                self.anchors.append((*link, link[1]))
        if self.sections and tag == self.sections[-1][0]:
            _, content, links = self.sections.pop()
            context = clean(' '.join(content), 650)
            if tag == 'p' and self.main and len(context) >= 70:
                self.paragraphs.append(context)
            self.anchors.extend((*link, context) for link in links)

    @property
    def body(self):
        return clean(' '.join(self.main_text or self.text), 90000)


def public_topics(text):
    return [label for label, pattern in TOPICS.items() if re.search(pattern, text, re.I)]


def relevant(text):
    return bool(AGREEMENT.search(text) or (
        re.search(r'steel|alumini?um|acier', text, re.I)
        and re.search(r'surtax|Section 232|customs tariff|tariff rate quota|duties', text, re.I)))


def explicit_date(text, context):
    values = {day(match) for match in re.findall(context + r'\s*[:–-]?\s*(?:on |of )?(' + DAY + ')', text, re.I)}
    return next(iter(values)) if len(values) == 1 else None


def policy(text, kind, effective):
    lead = text[:3500]
    if kind == 'Proposed Rule' or re.search(r'^(?:proposed rule|proposed regulation)|\b(?:proposes the following|proposes to amend)', lead, re.I):
        return 'Proposed'
    if re.search(r'request for (?:public )?comments|public consultation|consulta[s]? p[uú]blica[s]?|invites? .{0,90} (?:to submit comments|to comment)', lead, re.I):
        return 'Consultation'
    if kind in ('Rule', 'Final regulation') and effective:
        if re.search(r'effective date (?:is |has been )?(?:delayed|stayed)|rule (?:is |has been )?(?:withdrawn|suspended)', lead, re.I):
            return 'Needs verification'
        return 'Final · future date' if effective > now().date().isoformat() else 'In effect'
    if kind == 'Guidance':
        return 'Official guidance'
    return 'Needs verification'


def record(source, title, url, content='', *, published=None, seen=None, kind='Announcement',
           effective=None, deadline=None, legal_id=None, revision=None, status=None, authority=None,
           verified=False, summary=None):
    name, _, region = SOURCES[source]
    title = clean(title, 320)
    if not title or not url:
        return None
    subject = title + ' ' + content[:2800]
    topics = public_topics(subject)
    # A number only becomes a classification lead in a tariff-classification context.
    codes = []
    for passage in re.findall(r'(?:\b(?:HS|HTSUS|HTS)\b|tariff (?:item|heading|subheading)|classification)[^;:\n]{0,75}[: ]?[^;\n]{0,65}', subject, re.I):
        codes.extend(x for x in HS.findall(passage) if len(x.replace('.', '')) in (6, 8, 10))
    exclusions = []
    if re.search(r'\b(?:automobiles?|automotive|passenger vehicles?|auto parts|light trucks?)\b', title, re.I):
        exclusions.append('Automotive')
    if re.search(r'\b(?:poultry|chicken|turkey|dairy|textile|apparel|softwood lumber)\b', title, re.I):
        exclusions.append('Sector-specific')
    scope_market = None
    if verified and (source in ('cbsa', 'cbp') or re.search(
            r'(?:imports?|entry|entries|importers|goods entering|customs clearance)', title + ' ' + content[:450], re.I)
            or source.startswith('gazette') and re.search(r'import(?:ed|s)? into Canada', content, re.I)):
        scope_market = region
    if source == 'gdelt':
        kind, status = 'News', 'Media coverage'
        # Discovery geography is publisher metadata, so leave policy jurisdiction unset.
        region = 'Unverified'
    legal_basis = re.search(r'Section 232 of (?:the )?Trade Expansion Act(?: of 1962)?|'
                            r'section \d+(?:\.\d+)*(?: [a-z])? of the Customs Tariff|'
                            r'(?:CUSMA|USMCA|T-MEC)(?:[’\']s)? Article \d+(?:\.\d+)+|'
                            r'Article \d+(?:\.\d+)+ of the (?:CUSMA|USMCA|T-MEC)', subject, re.I)
    record_id = legal_id or hashlib.sha256(url.encode()).hexdigest()[:24]
    return {
        'id': record_id + (' · ' + revision if revision else ''),
        'source': source, 'type': 'news' if source == 'gdelt' else 'official',
        'title': title, 'publisher': clean(authority or name, 130), 'url': url,
        'published': published, 'discoveredAt': seen, 'jurisdiction': region,
        'kind': kind, 'status': status or 'Needs verification', 'verified': verified,
        'effective': effective, 'deadline': deadline, 'noticeId': legal_id, 'revision': revision,
        'legalBasis': legal_basis.group() if legal_basis and verified else None,
        'topics': topics, 'scope': {'market': scope_market, 'codes': sorted(set(codes)),
                                   'excludedSectors': exclusions, 'materialOrigins': []},
        'summary': clean(summary or content, 410) if summary or content else (
            'Headline and publisher metadata are available. Open the source to check its scope.'
            if source == 'gdelt' else 'Open the source to confirm which goods, dates, and procedures it covers.'),
        'related': [],
    }


def gdelt(url):
    raw, status = fetch(url)
    data = json.loads(raw)
    articles = data.get('articles')
    if not isinstance(articles, list):
        raise ProviderError('Provider did not return an article list.', status)
    output = []
    for article in articles[:30]:
        try:
            seen = datetime.strptime(article.get('seendate', ''), '%Y%m%dT%H%M%SZ').replace(tzinfo=timezone.utc)
        except (ValueError, TypeError):
            seen = None
        link = public_url(article.get('url', ''))
        item = record('gdelt', article.get('title'), link,
                      published=day(article.get('publishedAt')), seen=iso(seen),
                      authority=urlsplit(link).hostname if link else None)
        if item:
            item['publisherCountry'] = clean(article.get('sourcecountry'), 90) or None
            item['language'] = clean(article.get('language'), 40) or None
            output.append(item)
    return output, len(articles), status, 0


def official_item(source, link, label, published, default_kind, section=None):
    try:
        raw, _ = fetch(link)
        page = Page(raw)
        # A verified notice has readable text. PDF-only and blocked pages remain leads.
        if not page.main_text or len(page.body) < 120:
            raise ValueError('Publication has no readable HTML body.')
        body = page.body
        if section:
            anchor = re.escape(section)
            boundary = re.search(r'<(?:h[1-6]|a)[^>]+(?:id|name)=["\']' + anchor + r'["\'][^>]*>', raw, re.I)
            if not boundary:
                raise ValueError('The linked notice section could not be located.')
            rest = raw[boundary.start():]
            next_section = re.search(r'<h[1-3]\b', rest[boundary.end() - boundary.start():], re.I)
            if next_section:
                rest = rest[:boundary.end() - boundary.start() + next_section.start()]
            body = Page(rest).body
        if not relevant(label + ' ' + body[:4500]):
            return None, 0
        lead = clean(body, 3000)
        paragraphs = [p for p in page.paragraphs if (relevant(p) or public_topics(p))
                      and not re.search(r'^Canada Gazette, Part|^P\.C\.', p)]
        summary = paragraphs[0] if paragraphs and not section else None
        effective = explicit_date(lead, r'(?:comes? into force|takes? effect|effective date is|effective)')
        deadline = explicit_date(lead, r'(?:comments? (?:must be received|are due)(?: by)?|submit comments by)')
        published = published or page.issued
        revision = explicit_date(lead, r'(?:revised(?: on)?|publication revised)')
        kind = default_kind
        if source == 'gazette1' and re.search(r'proposed regulation|proposed regulatory text', label + ' ' + lead, re.I):
            kind = 'Proposed Rule'
        if source == 'gazette2' and re.search(r'/(?:sor-dors|si-tr)\d', link, re.I):
            kind = 'Final regulation'
            if re.search(r'comes into force on the day on which it is registered', lead, re.I):
                registered = re.search(r'Registration\s+(?:SOR|DORS|SI)/\d{4}[-–]\d+\s+(' + DAY + ')', lead, re.I)
                effective = day(registered.group(1)) if registered else None
        reference = re.search(r'\b(?:SOR|DORS|SI)/\d{4}[-–]\d+\b', label + ' ' + lead, re.I)
        item = record(source, label, link, lead, published=published, kind=kind, effective=effective,
                      deadline=deadline, status=policy(label + ' ' + lead, kind, effective), verified=True,
                      revision=revision, summary=summary,
                      legal_id=reference.group().replace('–','-') if reference and kind == 'Final regulation' else None)
        # Group only documents that explicitly link to another authority in their body.
        for href, title, _ in page.anchors:
            related = public_url(href, link, official=True)
            if related != link and related and re.search(r'/(?:documents/\d{4}/|publications/cn-ad/cn\d|rp-pr/p2/.+/(?:sor-dors|si-tr)\d)', related):
                item['related'].append({'url': related, 'title': title or 'Related official publication'})
        item['related'] = list({x['url']: x for x in item['related']}.values())[:5]
        return item, 0
    except (ProviderError, ValueError):
        return record(source, label, link, published=published, kind=default_kind), 1


def listed_official(source, url):
    raw, status = fetch(url)
    page = Page(raw)
    if not page.main_text:
        raise ProviderError('Official page has no readable HTML body.', status)
    if source == 'mexico':
        result, missed = official_item(source, url,
            'Mexico · public consultations on the T-MEC joint review', '2026-03-09', 'Announcement')
        return [result] if result else [], 1, status, missed
    pattern = {
        'gac': r'/news/\d{4}/|/(?:20\d{2}-\d{2}-\d{2})[^/]+\.aspx',
        'cbsa': r'/publications/cn-ad/cn\d{2}-\d+-eng\.html',
        'cbp': r'/document/(?:guidance|bulletins)|/trade/.*(?:usmca|USMCA).*',
    }[source]
    links = {}
    for href, label, context in page.anchors:
        link = public_url(href, url, official=True)
        if not link or link == url or len(label) < 18 or not re.search(pattern, link):
            continue
        if not relevant(label + ' ' + context) and source != 'cbsa':
            continue
        date_context = r'Published\s+on\s+(' + DAY + ')' if source == 'cbsa' else r'^(' + DAY + r')\s+[-–]'
        match = re.search(date_context, context, re.I)
        links[link] = (label, day(match.group(1)) if match else None)
    if source == 'cbp' and not links and AGREEMENT.search(page.body):
        links[url] = ('CBP · USMCA trade guidance and implementing resources', None)
    if not links:
        raise ProviderError('No supported official document links were found in the index.', status)
    results, missed = [], 0
    ordered = sorted(links.items(), key=lambda item: item[1][1] or '', reverse=True)
    for link, (label, published) in ordered[:5]:
        item, failed = official_item(source, link, label, published,
                                     'Guidance' if source in ('cbsa', 'cbp') else 'Announcement')
        missed += failed
        if item:
            results.append(item)
    return results, len(links), status, missed


def gazette(source, url):
    raw, status = fetch(url)
    if re.search(r'<!DOCTYPE|<!ENTITY', raw, re.I):
        raise ProviderError('Unsupported XML declaration in feed.', status)
    root = ElementTree.fromstring(raw)
    if root.tag != 'rss' or root.find('channel') is None:
        raise ProviderError('Expected an RSS channel.', status)
    issues = root.findall('./channel/item')
    candidates, missed = {}, 0
    for issue in issues[:2]:
        link = public_url(issue.findtext('link', ''), url, official=True)
        if not link:
            continue
        published = day(issue.findtext('pubDate'))
        if relevant(issue.findtext('title', '')):
            candidates[link] = (issue.findtext('title'), published)
            continue
        try:
            index, _ = fetch(link)
        except ProviderError:
            missed += 1
            continue
        for href, title, context in Page(index).anchors:
            target = public_url(href, link, official=True)
            if not target or not title or not relevant(title + ' ' + context) or not re.search(r'/rp-pr/p[12]/.*\.html', target):
                continue
            if urlsplit(target).path == urlsplit(link).path:
                continue
            candidates.setdefault(target, (title, published))
    output = []
    for link, (title, published) in list(candidates.items())[:5]:
        item, failed = official_item(source, link, title, published, 'Gazette notice', urlsplit(link).fragment)
        missed += failed
        if item:
            output.append(item)
    return output, len(issues), status, missed


def federal(url):
    raw, status = fetch(url)
    listings = json.loads(raw).get('results')
    if not isinstance(listings, list):
        raise ProviderError('Federal Register response had no document list.', status)
    results, missed = [], 0
    for row in listings[:12]:
        doc_id = row.get('document_number', '')
        link = public_url(row.get('html_url', ''), official=True)
        title = row.get('title', '')
        if not re.fullmatch(r'\d{4}-\d{3,8}', doc_id or '') or not link or not relevant(title + ' ' + str(row.get('abstract'))):
            continue
        key = 'FR ' + doc_id
        try:
            detail, _ = fetch(f'https://www.federalregister.gov/api/v1/documents/{doc_id}.json')
            issued = json.loads(detail)
            if issued.get('document_number') != doc_id:
                raise ValueError('Official document ID changed.')
        except (ProviderError, ValueError):
            missed += 1
            results.append(record('federal', title, link, published=day(row.get('publication_date')), legal_id=key))
            continue
        kind = issued.get('type', 'Notice')
        text = clean(issued.get('abstract'), 2400)
        dates = clean(issued.get('dates'), 1800)
        effective = day(issued.get('effective_on')) or explicit_date(dates, r'(?:effective date is|effective)')
        deadline = day(issued.get('comments_close_on')) or explicit_date(dates, r'(?:comments? (?:are due|must be received)(?: by)?|submit comments by)')
        status_label = policy(title + ' ' + text, kind, effective)
        if kind == 'Notice' and re.search(r'extending (?:the )?deadlines?|extends? the deadline', title, re.I):
            status_label = 'Official guidance'
        item = record('federal', title, link, text, published=day(issued.get('publication_date')),
                      kind=kind, effective=effective, deadline=deadline, legal_id=key,
                      status=status_label, verified=True,
                      authority=' · '.join(a.get('name', '') for a in issued.get('agencies', []) if a.get('name')) or None)
        pdf = public_url(issued.get('pdf_url', ''), official=True)
        if pdf:
            item['related'].append({'url': pdf, 'title': 'Official published PDF'})
        results.append(item)
    return results, len(listings), status, missed


def collect(source):
    url = SOURCES[source][1]
    if source == 'gdelt':
        return gdelt(url)
    if source == 'federal':
        return federal(url)
    if source.startswith('gazette'):
        return gazette(source, url)
    return listed_official(source, url)


def merge_records(previous, latest, timestamp):
    saved = dict(previous)
    urls = {(record['url'], record.get('revision')): key for key, record in saved.items()}
    for item in latest:
        identity = (item['url'], item.get('revision'))
        key = urls.get(identity, item['id'])
        prior = saved.get(key)
        if not item['verified'] and any(record['url'] == item['url'] and record['verified'] for record in saved.values()):
            continue
        item = {**item, 'id': key, 'firstSeen': prior['firstSeen'] if prior else timestamp,
                'fetchedAt': timestamp}
        saved[key] = item
        urls[identity] = key
    return dict(sorted(saved.items(), key=lambda entry: entry[1].get('revision') or entry[1].get('published') or
                       entry[1].get('discoveredAt') or entry[1]['firstSeen'], reverse=True)[:160])


class TradeUpdates:
    def __init__(self, path, fixture_path=None, loader=collect):
        self.path = Path(path)
        self.loader = loader
        fixtures = json.loads(Path(fixture_path).read_text()) if fixture_path else []
        if not isinstance(fixtures, list) or any(not isinstance(row, dict) for row in fixtures):
            raise ValueError('Expected a list of local trade test fixtures.')
        self.fixtures = [{**row, 'fixture': True} for row in fixtures]
        self.lock = Lock()
        self.stopping = Event()
        self.running = False
        self.saved = self.read()

    def read(self):
        try:
            content = json.loads(self.path.read_text())
            if isinstance(content.get('sources'), dict) and isinstance(content.get('records'), dict):
                return content
        except (OSError, ValueError, AttributeError):
            pass
        return {'sources': {}, 'records': {}, 'lastFinished': None, 'lastManual': None}

    def write(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(mode='w', dir=self.path.parent, delete=False) as file:
            try:
                json.dump(self.saved, file, ensure_ascii=False)
                file.close()
                os.replace(file.name, self.path)
            finally:
                Path(file.name).unlink(missing_ok=True)

    def start(self):
        Thread(target=self.schedule, daemon=True).start()

    def schedule(self):
        while not self.stopping.is_set():
            self.refresh(manual=False)
            self.stopping.wait(30)

    def refresh(self, manual):
        current = now()
        with self.lock:
            if self.running:
                return 'running'
            last_manual = time_value(self.saved.get('lastManual'))
            if manual and last_manual and current < last_manual + timedelta(seconds=COOLDOWN):
                return 'cooldown'
            due = []
            for source in SOURCES:
                details = self.saved['sources'].get(source, {})
                retry = time_value(details.get('retryAt'))
                attempted = time_value(details.get('lastAttempt'))
                if retry and retry > current:
                    continue
                if manual or not attempted or current >= attempted + timedelta(seconds=CHECK_INTERVAL) or (
                        retry and current >= retry and details.get('failures', 0)):
                    due.append(source)
            if not due:
                return 'backoff'
            if manual:
                self.saved['lastManual'] = iso(current)
            self.running = True
        Thread(target=self.run, args=(due,), daemon=True).start()
        return 'started'

    def run(self, sources):
        try:
            with ThreadPoolExecutor(max_workers=5) as pool:
                list(pool.map(self.update, sources))
        finally:
            with self.lock:
                self.running = False
                self.saved['lastFinished'] = iso(now())
                try:
                    self.write()
                except OSError:
                    self.saved['cacheMessage'] = 'Updates refreshed in memory. Disk cache could not be written.'

    def update(self, source):
        error = None
        try:
            updates, processed, http_status, unconfirmed = self.loader(source)
        except (ProviderError, ElementTree.ParseError, ValueError, OSError, AttributeError, TypeError) as exc:
            error = exc if isinstance(exc, ProviderError) else ProviderError('Provider returned an unrecognized response.')
        timestamp = now()
        stamp = iso(timestamp)
        with self.lock:
            info = self.saved['sources'].setdefault(source, {})
            info['lastAttempt'] = stamp
            if error:
                failures = info.get('failures', 0) + 1
                min_wait = 900 if error.status == 429 else 120
                wait = max(error.retry or 0, min(14400, min_wait * 2 ** min(failures - 1, 6)))
                info.update(error=str(error), httpStatus=error.status, failures=failures,
                            retryAt=iso(timestamp + timedelta(seconds=wait)))
                return
            info.update(lastSuccess=stamp, httpStatus=http_status, error=None, failures=0,
                        retryAt=None, processed=processed, matched=len(updates), unconfirmed=unconfirmed)
            self.saved['records'][source] = merge_records(
                self.saved['records'].get(source, {}), [x for x in updates if x], stamp)

    def snapshot(self):
        with self.lock:
            stamp = now()
            status, by_key = [], {}
            for source, (label, url, jurisdiction) in SOURCES.items():
                saved = self.saved['sources'].get(source, {})
                entries = self.saved['records'].get(source, {})
                last = time_value(saved.get('lastSuccess'))
                stale = bool(last and (saved.get('error') or stamp - last > timedelta(hours=1)))
                state = ('stale' if stale else 'unavailable' if saved.get('error') else
                         'partial' if saved.get('unconfirmed') else 'ready' if last else 'waiting')
                status.append({**saved, 'id': source, 'label': label, 'url': url, 'jurisdiction': jurisdiction,
                               'state': state, 'cached': len(entries), 'stale': stale})
                for item in entries.values():
                    key = (item['url'], item.get('revision'))
                    if key not in by_key or item['verified'] and not by_key[key]['verified']:
                        by_key[key] = {**item, 'stale': stale}
            updates = sorted(by_key.values(), key=lambda item: item.get('revision') or item['published'] or item['discoveredAt'] or
                             item['firstSeen'], reverse=True)
            manual = time_value(self.saved.get('lastManual'))
            return {'sources': status, 'updates': updates,
                    'fixtures': self.fixtures, 'running': self.running, 'lastFinished': self.saved.get('lastFinished'),
                    'cacheMessage': self.saved.get('cacheMessage'),
                    'manualAvailableAt': iso(manual + timedelta(seconds=COOLDOWN)) if manual else None}
