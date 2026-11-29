"""Loopback authentication for configured accounts and isolated demo sessions."""
import getpass
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from contextlib import suppress
from dataclasses import dataclass
from http.cookies import CookieError, SimpleCookie
from pathlib import Path
from threading import Lock
from urllib.error import HTTPError
from urllib.parse import urlsplit
from uuid import UUID

from tools.provider_http import post_json

SESSION_COOKIE = 'traceway_session'
SESSION_SECONDS = 8 * 60 * 60
MAX_FAILURES = 8
FAILURE_WINDOW = 60
VIEWS = {'setup', 'dashboard', 'evidence', 'tracker', 'map', 'passport', 'updates'}


def workspace_view(value):
    return value if isinstance(value, str) and value in VIEWS else None


def dashboard_path(view=None, legacy=False):
    view = workspace_view(view)
    if view is None:
        return '/dashboard'
    return f'/dashboard{"?legacy=1" if legacy else ""}#{view}'


def login_path(view):
    view = workspace_view(view)
    return '/login?view=' + view if view else '/login'


def password_hash(password, salt):
    return hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt, 600000)


def normalize_email(email):
    if not isinstance(email, str):
        return ''
    return email.strip().casefold()


def valid_email(email):
    return (0 < len(email) <= 254 and email.count('@') == 1
            and not any(c.isspace() for c in email) and all(email.split('@')))


@dataclass(frozen=True)
class Owner:
    email: str
    salt: bytes
    verifier: bytes

    @classmethod
    def create(cls, email, password):
        salt = secrets.token_bytes(16)
        return cls(normalize_email(email), salt, password_hash(password, salt))

    @classmethod
    def load(cls, path):
        try:
            body = json.loads(path.read_text(encoding='utf-8'))
            owner = cls(normalize_email(body['email']), bytes.fromhex(body['salt']),
                        bytes.fromhex(body['verifier']))
            if not owner.email or len(owner.salt) != 16 or len(owner.verifier) != 32:
                return None
            return owner
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def write(self, path):
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as handle:
            json.dump({'email': self.email, 'salt': self.salt.hex(),
                       'verifier': self.verifier.hex()}, handle)

    def verify(self, email, password):
        if not isinstance(password, str) or len(password) > 512:
            return False
        # Derive the verifier for both known and unknown emails before comparing.
        try:
            submitted = password_hash(password, self.salt)
            email_matches = hmac.compare_digest(normalize_email(email).encode(), self.email.encode())
        except UnicodeError:
            return False
        return hmac.compare_digest(submitted, self.verifier) and email_matches


def configure_owner(path):
    if path.exists():
        raise ValueError('Owner settings already exist. Provide a new --owner-file to configure a separate preview.')
    email = normalize_email(input('Owner email: '))
    if not valid_email(email):
        raise ValueError('Enter a valid email address.')
    password = getpass.getpass('Password (at least 12 characters): ')
    if not 12 <= len(password) <= 512:
        raise ValueError('Choose a password between 12 and 512 characters.')
    if password != getpass.getpass('Confirm password: '):
        raise ValueError('Passwords did not match.')
    Owner.create(email, password).write(path)


def session_token(cookie_header):
    try:
        cookies = SimpleCookie(cookie_header or '')
        entry = cookies.get(SESSION_COOKIE)
        return entry.value if entry else None
    except CookieError:
        return None


def session_cookie(token='', max_age=SESSION_SECONDS, secure=False):
    cookie = f'{SESSION_COOKIE}={token}; Path=/; Max-Age={max_age}; HttpOnly; SameSite=Strict'
    return cookie + '; Secure' if secure else cookie


class SupabaseAuth:
    def __init__(self, url, key):
        parsed = urlsplit(url)
        if (parsed.scheme != 'https' or not parsed.hostname or parsed.netloc != parsed.hostname
                or parsed.path not in ('', '/') or parsed.query or parsed.fragment):
            raise ValueError('SUPABASE_URL must be the HTTPS project origin.')
        if not re.fullmatch(r'sb_publishable_[A-Za-z0-9_-]+', key):
            raise ValueError('Set SUPABASE_PUBLISHABLE_KEY to the project’s sb_publishable_ key.')
        self.url = url.rstrip('/')
        self.key = key

    @classmethod
    def from_config(cls, path):
        url = os.environ.get('SUPABASE_URL', '').strip()
        key = os.environ.get('SUPABASE_PUBLISHABLE_KEY', '').strip()
        if not url and not key:
            if not path.exists():
                return None
            record = json.loads(path.read_text())
            if not isinstance(record, dict):
                raise ValueError('Supabase settings must contain url and publishableKey.')
            url, key = record.get('url'), record.get('publishableKey')
            if not isinstance(url, str) or not isinstance(key, str):
                raise ValueError('Supabase settings must contain url and publishableKey.')
        if not url or not key:
            raise ValueError('Set both SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.')
        return cls(url, key)

    def password_account(self, email, password):
        if not valid_email(email) or not isinstance(password, str) or not 1 <= len(password) <= 512:
            return 'invalid', None, None
        try:
            result = post_json(self.url + '/auth/v1/token?grant_type=password',
                               {'email': email, 'password': password}, {'apikey': self.key}, timeout=12)
            user = result['user']
            if any(factor.get('status') == 'verified' for factor in user.get('factors', [])):
                return 'invalid', None, None
            user_id = str(UUID(user['id']))
            expires_in = result['expires_in']
            if (not result.get('access_token') or user.get('is_anonymous')
                    or type(expires_in) is not int or expires_in < 1):
                return 'unavailable', None, None
        except HTTPError as error:
            with suppress(OSError):
                error.close()
            if error.code == 429:
                return 'limited', None, None
            return ('invalid' if error.code in (400, 422) else 'unavailable'), None, None
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            return 'unavailable', None, None
        workspace = 'supabase-' + hashlib.sha256(f'{self.url}/{user_id}'.encode()).hexdigest()
        return 'approved', workspace, min(SESSION_SECONDS, expires_in)


class WorkspaceAuth:
    def __init__(self, owner_file, additional=(), supabase=None):
        self.owner_file = Path(owner_file)
        self.owner = Owner.load(self.owner_file)
        self.supabase = supabase
        self.additional = tuple(filter(None, (Owner.load(path) for path in additional)))
        if len(self.additional) != len(additional):
            raise ValueError('Every additional owner file must contain valid login settings.')
        self.sessions = {}
        self.failures = []
        self.lock = Lock()
        self.setup_code = (secrets.token_urlsafe(15) if not self.configured
                           and not self.owner_file.exists() else None)

    @property
    def configured(self):
        if self.supabase:
            return True
        if self.owner is None:
            with self.lock:
                if self.owner is None:
                    self.owner = Owner.load(self.owner_file)
        return self.owner is not None or bool(self.additional)

    def active_session(self, token):
        if not token:
            return None
        with self.lock:
            session = self.sessions.get(token)
            if session is None or session['expires'] <= time.monotonic():
                self.sessions.pop(token, None)
                return None
            return {key: session[key] for key in ('workspace', 'demo', 'migrateLegacy')}

    def lifetime(self, token):
        with self.lock:
            session = self.sessions.get(token)
            return max(1, int(session['expires'] - time.monotonic())) if session else 0

    def new_session(self, now, existing_token, workspace, demo=False, migrate=False, lifetime=SESSION_SECONDS):
        self.sessions = {token: record for token, record in self.sessions.items()
                         if record['expires'] > now and token != existing_token}
        token = secrets.token_urlsafe(32)
        self.sessions[token] = {'expires': now + lifetime, 'workspace': workspace,
                                'demo': demo, 'migrateLegacy': migrate}
        return token

    def start_demo(self, existing_token):
        with self.lock:
            return self.new_session(time.monotonic(), existing_token,
                                    'demo-' + secrets.token_urlsafe(24), demo=True)

    def sign_in(self, email, password, existing_token):
        if self.supabase:
            result, workspace, lifetime = self.supabase.password_account(normalize_email(email), password)
            if workspace is None:
                return result, None
            with self.lock:
                return result, self.new_session(time.monotonic(), existing_token, workspace, lifetime=lifetime)
        if not self.configured:
            return 'unconfigured', None
        # One loopback rate-limit window also covers alternate loopback addresses.
        with self.lock:
            now = time.monotonic()
            self.failures = [failed for failed in self.failures if now - failed < FAILURE_WINDOW]
            if len(self.failures) >= MAX_FAILURES:
                return 'limited', None
            owners = ([self.owner] if self.owner else []) + list(self.additional)
            account = next((owner for owner in owners if owner.email == normalize_email(email)), None)
            if not (account or owners[0]).verify(email, password):
                self.failures.append(now)
                return 'invalid', None
            self.failures.clear()
            workspace = 'account-' + hmac.new(account.salt, account.email.encode(), hashlib.sha256).hexdigest()
            return 'approved', self.new_session(now, existing_token, workspace,
                                                migrate=account is self.owner)

    def set_up_local_owner(self, code, email, password):
        email = normalize_email(email)
        if not valid_email(email) or not isinstance(password, str) or not 12 <= len(password) <= 512:
            return 'invalid'
        with self.lock:
            if not self.setup_code or self.owner_file.exists():
                return 'closed'
            if not isinstance(code, str) or not code.isascii() or not hmac.compare_digest(code, self.setup_code):
                return 'invalid'
            try:
                owner = Owner.create(email, password)
                owner.write(self.owner_file)
            except FileExistsError:
                return 'closed'
            except (OSError, UnicodeError):
                return 'unavailable'
            self.owner = owner
            self.setup_code = None
            return 'created'

    def sign_out(self, token):
        with self.lock:
            self.sessions.pop(token, None)
