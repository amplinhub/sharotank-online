import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const rulesUrl = pathToFileURL(resolve('src/lib/battle-rules.js'));
const { BATTLE_MODES, BATTLE_PROTOCOL } = await import(rulesUrl);
const rooms = JSON.parse(readFileSync(0, 'utf8'));
if (!Array.isArray(rooms) || rooms.length !== BATTLE_MODES.length ||
    !BATTLE_MODES.every(mode => rooms.some(room => room?.mode === mode && room.protocol === BATTLE_PROTOCOL))) {
  throw new Error('VPS matches is incompatible with this build');
}
