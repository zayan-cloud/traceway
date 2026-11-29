"""JSON requests to configured identity and model providers."""
import json
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def post_json(url, body, headers, timeout):
    request = Request(url, json.dumps(body).encode(),
                      {'Content-Type': 'application/json', 'Accept': 'application/json', **headers})
    with build_opener(NoRedirect).open(request, timeout=timeout) as response:
        data = response.read(256 * 1024 + 1)
        if len(data) > 256 * 1024:
            raise ValueError('Provider response was too large.')
        result = json.loads(data)
        if not isinstance(result, dict):
            raise ValueError('Invalid provider response.')
        return result
