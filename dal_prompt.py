"""Read the voice persona shared by the local and hosted servers."""

import json
from pathlib import Path

PROMPT = json.loads(Path(__file__).with_suffix('.json').read_text(encoding='utf-8'))
TOPICS = PROMPT['topics']
INSTRUCTIONS = '\n'.join(PROMPT['instructions'])
