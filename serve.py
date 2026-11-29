"""Serve the public pages, protected workspace and public-only website capture."""
import argparse
import json
import os
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from subprocess import CalledProcessError, run
from urllib.parse import parse_qs, unquote, urlsplit

from tools.capture_website import URLS, selections
from tools.tracey import Tracey, valid_widgets
from tools.trade_updates import TradeUpdates
from workspace_auth import (SESSION_SECONDS, SupabaseAuth, WorkspaceAuth, configure_owner,
                            dashboard_path, login_path, session_cookie, session_token)

PROJECT = Path(__file__).resolve().parent
ROOT = PROJECT / 'dist'
OWNER_FILE = PROJECT / 'private' / 'owner.json'
SUPABASE_FILE = PROJECT / 'private' / 'supabase.json'
CUSMA_CACHE = PROJECT / 'private' / 'cusma-updates.json'
DASHBOARD = PROJECT / 'templates' / 'dashboard.html'
PUBLIC_FILES = {'/', '/index.html', '/login.html', '/buyer.html', '/buyer.js',
                '/styles.css', '/workspace.css', '/front-door.css', '/front-door.js',
                '/session.js', '/assets/brand.svg', '/assets/intro-globe.jpg', '/assets/dm-sans.ttf',
                '/theme.css', '/theme.js', '/assets/brand-light.svg'} | {f'/assets/fonts/{p.name}' for p in (PROJECT / 'dist' / 'assets' / 'fonts').glob('*.woff2')}
DASHBOARD_PATHS = {'/dashboard', '/dashboard/', '/dashboard.html'}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    @property
    def loopback_host(self):
        # Loopback is always allowed. A hosted deployment lists its public hostnames
        # explicitly, which keeps the original DNS-rebinding protection in place.
        host = (self.headers.get('Host') or '').lower()
        return host in {
            f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}',
        } or host in self.server.public_hosts

    @property
    def request_scheme(self):
        forwarded = (self.headers.get('X-Forwarded-Proto') or '').split(',')[0].strip().lower()
        return 'https' if forwarded == 'https' else 'http'

    @property
    def same_origin(self):
        return self.headers.get('Origin') == f'{self.request_scheme}://{self.headers.get("Host")}'

    def do_GET(self):
        self.get_route()

    def do_HEAD(self):
        self.get_route()

    def get_route(self):
        if not self.loopback_host:
            self.send_error(403)
            return
        url = urlsplit(self.path)
        path = unquote(url.path)
        query = parse_qs(url.query)
        view = query.get('view', [None])[0]
        legacy = query.get('legacy') == ['1']
        signed_in = self.authenticated()
        if path == '/api/auth/session':
            self.json_response(200, {'configured': self.server.auth.configured,
                                     'localSetup': bool(self.server.auth.setup_code and not self.server.auth.configured),
                                     'authenticated': signed_in is not None, **(signed_in or {})})
        elif path in {'/login', '/login/', '/login.html'}:
            if signed_in:
                self.redirect('/sample' if query.get('sample') == ['1'] else dashboard_path(view, legacy))
            else:
                self.send_html(ROOT / 'login.html')
        elif path in DASHBOARD_PATHS:
            if not signed_in:
                self.redirect(login_path(view))
            elif path == '/dashboard/':
                self.redirect('/dashboard')
            else:
                self.send_html(DASHBOARD)
        elif path in {'/sample', '/sample/'}:
            if not signed_in:
                self.redirect('/login?sample=1')
            elif path == '/sample/':
                self.redirect('/sample')
            else:
                self.send_html(DASHBOARD)
        elif path in {'/', '/intro', '/intro/', '/index.html'}:
            self.send_html(ROOT / 'index.html')
        elif path in PUBLIC_FILES:
            self.serve_file()
        elif not signed_in:
            self.send_error(401)
        elif path == '/api/cusma':
            self.json_response(200, self.server.trade.snapshot())
        elif path == '/api/tracey':
            self.json_response(200, {'available': bool(self.server.tracey.key and not signed_in['demo'])})
        elif path == '/live-website.json':
            self.website_capture()
        else:
            self.serve_file()

    def serve_file(self):
        if self.command == 'HEAD':
            super().do_HEAD()
        else:
            super().do_GET()

    @property
    def secure(self):
        return self.request_scheme == 'https'

    def authenticated(self):
        return self.server.auth.active_session(session_token(self.headers.get('Cookie')))

    def do_POST(self):
        path = urlsplit(self.path).path
        # The local owner interface accepts sign-in actions from the same origin only.
        if not self.loopback_host or not self.same_origin:
            self.json_response(403, {'message': 'This request could not be verified.'})
            return
        if path == '/api/cusma/refresh':
            if not self.authenticated():
                self.json_response(401, {'message': 'Sign in to refresh trade updates.'})
                return
            # This endpoint has no request parameters and never reads workspace data.
            result = self.server.trade.refresh(manual=True)
            self.json_response(202 if result == 'started' else 200,
                               {'result': result, **self.server.trade.snapshot()})
            return
        if path not in {'/api/auth/login', '/api/auth/logout', '/api/auth/demo',
                        '/api/auth/local-setup', '/api/tracey'}:
            self.send_error(404)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 1 <= length <= 4096 or self.headers.get_content_type() != 'application/json':
                raise ValueError()
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError()
        except (ValueError, OSError):
            self.json_response(400, {'message': 'This request was invalid.'})
            return
        if path == '/api/tracey':
            self.tracey_draft(body)
            return
        cookie = session_token(self.headers.get('Cookie'))
        if path == '/api/auth/logout':
            self.server.auth.sign_out(cookie)
            self.json_response(200, {'authenticated': False}, session_cookie(max_age=0, secure=self.secure))
            return
        if path == '/api/auth/demo':
            sample = body.get('sample') is True
            if sample and self.authenticated():
                self.json_response(200, {'destination': '/sample'})
            else:
                token = self.server.auth.start_demo(cookie)
                self.json_response(200, {'destination': '/sample' if sample else '/dashboard'},
                                   session_cookie(token, SESSION_SECONDS, secure=self.secure))
            return
        if path == '/api/auth/local-setup':
            result = self.server.auth.set_up_local_owner(body.get('code'), body.get('email'), body.get('password'))
            if result != 'created':
                status, message = {
                    'closed': (409, 'A local account is already configured. Reload to sign in.'),
                    'invalid': (400, 'Check the setup code, email address, and password length.'),
                    'unavailable': (503, 'The server could not save your local account.'),
                }[result]
                self.json_response(status, {'message': message})
                return
        result, token = self.server.auth.sign_in(body.get('email'), body.get('password'), cookie)
        if result == 'approved':
            destination = dashboard_path(body.get('view'), body.get('legacy') is True)
            self.json_response(200, {'destination': destination}, session_cookie(token, self.server.auth.lifetime(token), secure=self.secure))
            return
        status, message = {
            'unconfigured': (503, 'Sign-in is unavailable until the workspace owner configures access.'),
            'limited': (429, 'Too many attempts. Wait one minute and try again.'),
            'invalid': (401, 'Could not sign in with those details. Check them and try again.'),
            'unavailable': (503, 'The sign-in provider is unavailable. Try again in a moment.'),
        }[result]
        self.json_response(status, {'message': message})

    def tracey_draft(self, body):
        signed_in = self.authenticated()
        if not signed_in:
            self.json_response(401, {'message': 'Sign in to use Tracey.'})
            return
        if signed_in['demo'] or not self.server.tracey.key:
            self.json_response(503, {'message': 'GPT is unavailable in this workspace. Use a local draft.'})
            return
        prompt, current = body.get('prompt'), body.get('current')
        if not isinstance(prompt, str) or not 1 <= len(prompt.strip()) <= 400 or not valid_widgets(current):
            self.json_response(400, {'message': 'Enter a short dashboard preference and choose at least one widget.'})
            return
        try:
            widgets = self.server.tracey.draft(prompt.strip(), current)
        except (OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError):
            self.json_response(503, {'message': 'GPT couldn’t draft a layout. Try again or use a local draft.'})
            return
        self.json_response(200, {'widgets': widgets})

    def redirect(self, path):
        self.send_response(302)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Location', path)
        self.send_header('Content-Length', '0')
        self.end_headers()

    def send_html(self, path):
        self.send_payload(200, path.read_bytes(), 'text/html; charset=utf-8')

    def json_response(self, status, record, cookie=None):
        self.send_payload(status, json.dumps(record).encode(), 'application/json; charset=utf-8', cookie)

    def send_payload(self, status, payload, content_type, cookie=None):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Content-Length', str(len(payload)))
        if cookie:
            self.send_header('Set-Cookie', cookie)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(payload)

    def website_capture(self):
        try:
            records = []
            for url in URLS:
                response = run(['curl', '--fail', '--location', '--silent', '--show-error',
                                '--max-time', '8', url], capture_output=True, text=True, check=True)
                records.append({'url': url, 'capturedAt': datetime.now(timezone.utc).isoformat(),
                                'pages': selections(url, response.stdout)})
        except (OSError, ValueError, RuntimeError, CalledProcessError):
            self.send_error(503, 'Live public website unavailable')
            return
        self.json_response(200, records)

    def log_message(self, *args):
        pass


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--port', type=int, default=int(os.environ.get('PORT', 4176)))
    args.add_argument('--bind', default=os.environ.get('TRACEWAY_BIND', '127.0.0.1'),
                      help='Interface to listen on. Use 0.0.0.0 on a hosting platform.')
    args.add_argument('--public-host', action='append', default=[],
                      help='Public hostname allowed to reach the server, e.g. traceway.onrender.com')
    args.add_argument('--owner-file', type=Path, default=OWNER_FILE)
    args.add_argument('--supabase-config', type=Path, default=SUPABASE_FILE)
    args.add_argument('--additional-owner-file', type=Path, action='append', default=[])
    args.add_argument('--cusma-cache', type=Path, default=CUSMA_CACHE)
    args.add_argument('--cusma-fixtures', type=Path, help='Optional labeled audit fixtures for an isolated local demo')
    args.add_argument('--configure-owner', action='store_true', help='Create the loopback demo owner login')
    options = args.parse_args()
    if options.configure_owner:
        try:
            configure_owner(options.owner_file)
        except (OSError, ValueError, EOFError) as error:
            args.exit(1, f'{error}\n')
        print('Owner login configured. Open the Traceway sign-in page.')
        return
    try:
        auth = WorkspaceAuth(options.owner_file, options.additional_owner_file,
                             SupabaseAuth.from_config(options.supabase_config))
        trade = TradeUpdates(options.cusma_cache, options.cusma_fixtures)
    except (OSError, ValueError) as error:
        args.exit(1, f'{error}\n')
    public_hosts = {h.strip().lower() for h in options.public_host if h.strip()}
    public_hosts |= {h.strip().lower() for h in os.environ.get('TRACEWAY_PUBLIC_HOSTS', '').split(',') if h.strip()}
    if os.environ.get('RENDER_EXTERNAL_HOSTNAME'):
        public_hosts.add(os.environ['RENDER_EXTERNAL_HOSTNAME'].lower())
    if options.bind not in {'127.0.0.1', 'localhost'} and not public_hosts:
        args.exit(1, 'Set --public-host or TRACEWAY_PUBLIC_HOSTS when binding beyond loopback.\n')
    with ThreadingHTTPServer((options.bind, options.port), Handler) as server:
        server.public_hosts = public_hosts
        server.auth = auth
        server.tracey = Tracey()
        server.trade = trade
        if auth.setup_code:
            print(f'Traceway local account setup code: {auth.setup_code}', flush=True)
        print(f'Traceway running at http://127.0.0.1:{options.port}/', flush=True)
        for host in sorted(public_hosts):
            print(f'Public host allowed: https://{host}/', flush=True)
        trade.start()
        try:
            server.serve_forever()
        finally:
            trade.stopping.set()


if __name__ == '__main__':
    main()
