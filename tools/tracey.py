"""Turn a dashboard preference into an ordered list of existing widgets."""
import json
import os
from threading import BoundedSemaphore

from tools.provider_http import post_json


WIDGETS = ('trade', 'map', 'passport')
SCHEMA = {
    'type': 'object',
    'properties': {'widgets': {'type': 'array', 'items': {'type': 'string', 'enum': list(WIDGETS)},
                                'minItems': 1, 'maxItems': len(WIDGETS)}},
    'required': ['widgets'],
    'additionalProperties': False,
}


def valid_widgets(widgets):
    return (isinstance(widgets, list) and 1 <= len(widgets) <= len(WIDGETS)
            and all(widget in WIDGETS for widget in widgets) and len(widgets) == len(set(widgets)))


class Tracey:
    def __init__(self):
        self.key = os.environ.get('OPENAI_API_KEY', '').strip()
        self.model = os.environ.get('TRACEWAY_OPENAI_MODEL') or 'gpt-4.1-mini'
        self.slots = BoundedSemaphore(2)

    def draft(self, prompt, current):
        if not self.slots.acquire(blocking=False):
            raise RuntimeError('Tracey is busy.')
        try:
            response = post_json('https://api.openai.com/v1/responses', {
                'model': self.model,
                'store': False,
                'instructions': (
                    'You are Tracey, the dashboard layout assistant for Traceway. Return an ordered list of existing '
                    'widgets. trade contains the CUSMA tracker, review queue and updates. map contains Product Map, '
                    'origins, shipments and freight. passport contains the buyer passport preview. Start from the '
                    'current order. Keep widgets unless the user asks to remove them or asks for a specific subset. '
                    'Respect ordering and exclusion instructions. If the request is unrelated, return the current '
                    'order. Include at least one widget and never repeat a widget.'
                ),
                'input': json.dumps({'current_order': current, 'layout_preference': prompt}),
                'text': {'format': {'type': 'json_schema', 'name': 'traceway_layout', 'strict': True, 'schema': SCHEMA}},
                'max_output_tokens': 700,
            }, {'Authorization': 'Bearer ' + self.key}, timeout=16)
            if response.get('status') != 'completed':
                raise ValueError('The layout response was incomplete.')
            for message in response.get('output', []):
                if message.get('type') != 'message':
                    continue
                for content in message.get('content', []):
                    if content.get('type') == 'output_text':
                        widgets = json.loads(content['text']).get('widgets')
                        if valid_widgets(widgets):
                            return widgets
            raise ValueError('The model did not return a usable layout.')
        finally:
            self.slots.release()
