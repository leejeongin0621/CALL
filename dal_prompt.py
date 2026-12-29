"""Read the voice persona shared by the local and hosted servers."""

import json
from pathlib import Path

PROMPT = json.loads(Path(__file__).with_suffix('.json').read_text(encoding='utf-8'))
TOPICS = PROMPT['topics']
INSTRUCTIONS = '\n'.join(PROMPT['instructions'])


def character_instructions(query):
    choices = []
    for field, options in PROMPT['character_options'].items():
        value = query.get(field, [''])[0]
        choices.append(options.get(value, next(iter(options.values()))))
    return '\n캐릭터 설정을 일반 대화 예시의 말투보다 우선 적용한다. 안전 규칙은 계속 지킨다.\n' + '\n'.join(choices)
