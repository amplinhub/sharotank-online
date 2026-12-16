// Only the HUD fixture controls deaths and muzzle effects. Let the real server
// populate both rooms, run its countdown and handle all human inputs normally.
// 52-recovery and 51-warmup exercise the unmodified bot controls.
import {Brain} from '../../server/warmup.mjs';
Brain.prototype.steer = function () {};
await import('../../server/matches.mjs');
