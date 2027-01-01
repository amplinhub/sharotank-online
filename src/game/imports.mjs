import {WaterEffects} from '@lib/WaterEffects.js';
import {VFXPool} from '@lib/VFXPool.js';
import {MobileLighting,softShadows} from '@lib/MobileLighting.js';
import {VoxelWorldGen} from '@lib/VoxelWorldGen.js';
import {ProceduralMaterials} from '@lib/ProceduralMaterials.js';
import {writeSightRay,injectSight} from '@lib/SightMask.js';
import {predictedGrid} from '@lib/../net/match-prediction.js';
import {setupReview} from '@lib/../net/review.js';
/* Заголовок склейки: что игра берёт из настоящих модулей src/lib (tools/vite-game-concat.js кладёт этот файл первым).
   Правило: файл игры, ставший модулем, переезжает в src/lib, а его экспорты добавляются сюда. */
import {pulse,reticle} from '@lib/../net/feedback.js';
import {needleFoot,pace,skipGround,puddles,inPuddle} from '@lib/feel.js';
import { setupArena } from '@lib/../net/arena.js';
import { SHT } from '@lib/state.js';
import { $, TAU, clamp, lerp, wrapA, rnd, mulberry32, hash3, smooth, wmOnce, REDUCED } from '@lib/util.js';
import { bindSound, SND, sndAt, sndOff, sndOut, sInit, engineInit, ENG_VOICE, sfxRev, engineUpdate, sNz, sO, sfxMg, sfxRail, sfxCannon, sfxRocket, sfxBoom, sfxTick, sfxGlass, sfxThud, sfxClick, sfxBuy, sfxPickup, sfxCharge, sfxJump, sfxClang, sfxHatch, sfxMgE, sfxCannonE, sfxBeam, sfxCreak, sfxWrench } from '@lib/sound.js';
import { createBlastEffects } from '@lib/blast-effects.js';
import { bindParticles, G, _q, _v, DEB, LINES, SMOKE, FIRE, setSmoke, Puffs, flashPools, debInit, debSpawn, debUpdate, spkInit, blastFragments, spark, spkUpdate, groundFlash, flashUpdate, splashSmall, splashBig } from '@lib/particles.js';

import { driveTank, BASE_ENGINE, BASE_DRIVE, BASE_RELOAD, CANNON, CANNON_DAMAGE, turretYaw, gunPitch, spreadDirection, solvePitch, applyGravity, segSphere } from '@lib/drive.js';
import { carveHit, carveRam, castGrid, findDetached, voxelContacts } from '@lib/voxel-hit.js';

import { DUEL_GUN, softArenaGround, sightRange, paneDistance, IGLA_HEIGHT, BATTLE_MAPS, BATTLE_STEP, BATTLE_WEAPONS, BASE_MINIGUN, blastsPane, hitsPane, steerRocket, rocketLoft } from '@lib/battle-rules.js';
