/**
 * Core entity types — the vocabulary from `docs/data-model.md`.
 * These are the single source of truth for what a Character / Item / etc. is.
 */

import type { CharacterScript, EventPattern } from './scripting/types'

export interface DamageMath {
  base: number
  atkStat: number
  defStat: number
  ratio: number
  elementMult: number
  defendMult: number
  varianceMult: number
  critMult: number
  final: number
}

export interface HealMath {
  basePower: number
  mag: number
  magRef: number
  final: number
}

export interface SpeedMath {
  spd: number
  actionDelay: number
  spdRef: number
  timeToNext: number
  nextAt: number
}

export interface BattleLogEntry {
  id: number
  turn: number
  actorId?: string
  text: string
  simple: string
  advanced: string
  damageMath?: DamageMath
  healMath?: HealMath
  speedMath?: SpeedMath
}

export type StatKey = 'hp' | 'mp' | 'atk' | 'def' | 'mag' | 'res' | 'spd'

export interface StatBlock {
  hp: number
  mp: number
  atk: number
  def: number
  mag: number
  res: number
  spd: number
}

/** The durability template: permanent, or expires after N runs. */
export type Durability =
  | { kind: 'permanent' }
  | { kind: 'expires'; runsRemaining: number }

export type Role = 'tank' | 'melee' | 'ranged' | 'mage' | 'healer' | 'support'

export type Element =
  | 'fire'
  | 'water'
  | 'frost'
  | 'earth'
  | 'holy'
  | 'shadow'
  | 'none'

export type SkillKind = 'damage' | 'heal' | 'buff' | 'debuff' | 'utility'
export type SkillTargets = 'single' | 'all-allies' | 'all-enemies' | 'self'
export type ItemType = 'weapon' | 'armor' | 'consumable' | 'tome' | 'scroll' | 'stat-shot' | 'misc'
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary'

/**
 * `shield` / `taunt` / `stun` are types-stub only — designed but out of the
 * v1 engine (`docs/combat.md` §11). The active set is handled by
 * `src/core/combat/status.ts`.
 */
export interface StatusEffect {
  kind:
    | 'statBuff'
    | 'statDebuff'
    | 'burn'
    | 'poison'
    | 'regen'
    | 'sleep'
    | 'blind'
    | 'freeze'
    | 'shield'
    | 'taunt'
    | 'stun'
  stat?: StatKey
  power?: number
  duration?: number
}

/** Static definition of a class archetype. */
export interface ClassDef {
  id: string
  name: string
  role: Role
  element: Element
  baseStats: StatBlock
  growth: StatBlock
  learnSet: { skillId: string; level: number }[]
  loadoutSize: number
  passive?: string
}

/** How a skill is used by the scripting system (Phase 4.5.2 S7/S8). */
export type SkillType = 'active' | 'passive'

/** Static definition of a skill. */
export interface SkillDef {
  id: string
  name: string
  kind: SkillKind
  element: Element
  power: number
  scaling: 'atk' | 'mag' | 'hp'
  targets: SkillTargets
  cost: number
  cooldown?: number
  effect?: StatusEffect
  /** Action weight on the CTB queue — higher = slower re-insert (`docs/combat.md` §2). */
  delay?: number
  /** Scripting system: how the skill is used. Omitted → 'active'. */
  type?: SkillType
  /**
   * Reaction gates this skill is legal in (Phase 4.5.2 S21). Absent / empty =
   * never usable as a reaction. Enforced by the editor, store, and interpreter.
   */
  reactionTo?: EventPattern[]
  /** Free-form tags for skill-selector filters (S6). */
  tags?: string[]
}

/** Static definition of an item (gear template, consumable, or tome). */
export interface ItemDef {
  id: string
  name: string
  type: ItemType
  rarity: Rarity
  statBonus?: Partial<StatBlock>
  /** Stat-shots (Phase 4.5.1): a permanent additive bonus to one base stat. */
  boostStat?: { stat: StatKey; amount: number }
  /** Tomes: skillId permanently granted when consumed in the meta layer. */
  grantsSkill?: string
  /** Scrolls: skillId cast when used in battle — no MP cost, no cooldown. */
  castSkill?: string
  /** Gear (weapon/armor) that grants a skill while equipped (Phase 4.5.1). */
  grantsSkillWhenEquipped?: string
  use?: { healHp?: number; healMp?: number }
  /**
   * Reaction gates this item is legal in (Phase 4.5.2 S21, `items.md`).
   * Absent / empty = never usable as a reaction. Same rules as `SkillDef`.
   */
  reactionTo?: EventPattern[]
  /** Free-form tags for town pool weighting and filters (Phase 5 towns). */
  tags?: string[]
  value: number
}

/**
 * Behavior profiles for enemies (and Phase 4 autobattle presets). Each maps to
 * a priority script in `src/core/data/ai.ts` (`docs/combat.md` §8).
 */
export type AiProfileId = 'minion' | 'tanky' | 'glass' | 'boss'

/**
 * Player autobattle presets (Phase 4 M1, `autobattle-and-idle.md` §2). Each
 * maps to a priority script in `src/core/data/ai-presets.ts`; a character
 * without one is Manual (A5 assigns a default at run start, overridable, A10).
 */
export type PlayerAiPresetId = 'dps' | 'healer'

/** Static definition of an enemy. */
export interface EnemyDef {
  id: string
  name: string
  element: Element
  level: number
  stats: StatBlock
  skills: string[]
  ai: AiProfileId
  isBoss?: boolean
  /** XP awarded to each survivor when the squad is defeated. */
  xp: number
  /** Base gold reward (scaled by node type in run-gen). */
  gold: number
}

/** A unique owned gear instance (carries its own durability). */
export interface GearInstance {
  id: string
  itemId: string
  durability: Durability
}

export interface Character {
  id: string
  classId: string
  name: string
  level: number
  xp: number
  gear: { weapon?: GearInstance; armor?: GearInstance }
  learnedSkills: string[]
  loadout: string[]
  /** Permanent item-granted base-stat bonuses (stat-shots), persisted per-character (Phase 4.5.1). */
  statBonus?: Partial<StatBlock>
  durability: Durability
  earned: { runs: number; wins: number }
  /** Autobattle preset for this character; unset = Manual (Phase 4, A5/A10). Deprecated by `scriptId` (kept one release). */
  autobattle?: PlayerAiPresetId
  /** Phase 4.5.2: assigned scripting library script; unset = Manual. */
  scriptId?: string
  /** Per-character auto/manual toggle that persists across battles. 'auto' = use scriptId; 'manual' = player control. */
  scriptMode?: 'auto' | 'manual'
  /** Current HP (0 while KO'd). Persisted across battles for infinite mode (Phase 5). */
  hp?: number
  /** Current MP. Persisted across battles for infinite mode (Phase 5). */
  mp?: number
  /** Combat card accent color (hex string). Persisted for UI customization. */
  cardColor?: string
}

export interface Inventory {
  items: { itemId: string; count: number }[]
  gear: GearInstance[]
}

export interface Box {
  id: string
  name: string
  slots: (string | null)[]
}

/**
 * Autobattle + speed preferences, persisted per profile (Phase 4 A8/A9).
 * `stops` are the auto-advance stop points (A9); party wipe and run end are
 * always hard stops and are not configurable.
 */
export interface AutobattlePrefs {
  /** Ticker clock scale — higher = turns resolve faster (M3). */
  speed: 1 | 2 | 4
  /** Skip animations: render each turn instantly; battle log untouched (A7). */
  skipAnimations: boolean
  /** How long the victory/result notice lingers on screen during auto-advance, in ms. */
  resultDelayMs?: number
  stops: { boss: boolean; elite: boolean; permadeath: boolean; rest: boolean }
}

export interface PlayerProfile {
  profileId: string
  displayName: string
  gold: number
  unlockedClasses: string[]
  characters: Record<string, Character>
  boxes: Box[]
  inventory: Inventory
  party: string[]
  /** Autobattle + speed prefs (Phase 4 A8/A9). */
  autobattle: AutobattlePrefs
  stats: { totalRuns: number; wins: number; losses: number }
  createdAt: number
  /** Between-runs shop stock (`docs/phase-3-run-loop-plan.md` §5). */
  shop: ShopStock
  /** Recruitment offers (`docs/phase-3-run-loop-plan.md` §5). */
  recruitment: RecruitOffer[]
  /** Phase 4.5.2: per-profile scripting library (built-ins seeded on migration). */
  scriptLibrary: CharacterScript[]
  /** Phase 5: currently selected home town (defaults to 'aldwyn'). */
  homeTown: string
  /** Whether the town selection screen has been seen (tutorial flag). */
  hasSeenTownSelect: boolean
}

/**
 * A checkpointed run (`docs/data-model.md` §5, `phase-3-run-loop-plan.md` §6).
 * The map is pre-generated from the seed; battle resolution mutates node
 * state only — the run layer owns rewards and meta transitions.
 */
export interface ActiveRun {
  seed: number
  profileId: string
  /** Snapshot of characterIds (geared as snapshot). */
  party: string[]
  /** 3 | 5 | 10 (starter subset, decision S11). */
  length: number
  /** Pre-generated run map. */
  nodes: RunNode[]
  currentNodeIndex: number
  goldEarned: number
  /** itemIds banked; converted to inventory at run resolution (S8). */
  drops: string[]
  status: RunStatus
  /** Infinite mode: characters stay alive at HP 0, runs loop endlessly. */
  infinite?: boolean
  /** How many times the run has looped (infinite mode only). */
  loops?: number
}

export type RunStatus = 'active' | 'won' | 'lost' | 'abandoned'

export type RunNodeType = 'battle' | 'elite' | 'rest' | 'boss'
// 'shop' | 'event' stay in data-model.md as v1 candidates — not generated in P3 (S1).

export interface RunNode {
  type: RunNodeType
  /** Step index — drives difficulty scaling (`docs/roadmap.md` locked #18). */
  index: number
  /** Branching options for this step (2–3 visible choices, decision S9). */
  choices?: { type: RunNodeType; label: string }[]
  /** Resolved squad for battle/elite/boss nodes (seeded at creation). */
  enemySquad?: EnemyDef[]
  /** Pre-rolled reward stub — actual gold rolled at battle end. */
  gold?: number
}

/**
 * One fight's retained combat log, captured as the run progresses so the
 * end-of-run screen can review ANY fight, not just the last one (the
 * `BattleState` of earlier fights is discarded with its scene).
 *
 * Session-only: records live in the store module (never on `SaveFile`), so
 * they are lost on a mid-run reload — `RunResult.battleLog` still covers the
 * final fight in that case.
 */
export interface FightLogRecord {
  /** 1-based fight number within the run. */
  fight: number
  /** Map node index the fight occurred at. */
  nodeIndex: number
  nodeType: RunNodeType
  /** Enemy names in the squad — used for the fight selector's label. */
  enemies: string[]
  entries: BattleLogEntry[]
}

export interface RunResult {
  status: 'won' | 'lost' | 'abandoned'
  survivors: string[]
  koIds: string[]
  goldBanked: number
  itemsBanked: string[]
  /** Permanent GearInstance ids (P3 gear is all-permanent, decision S5). */
  gearBanked: string[]
  xpGained: Record<string, number>
  /** Structured combat log entries from the final battle (for post-battle review). */
  battleLog?: BattleLogEntry[]
  /** Every fight of this run, in order (session-only; see `FightLogRecord`). */
  fightLogs?: FightLogRecord[]
}

/**
 * The seeded reward outcome of a won battle (`phase-3-run-loop-plan.md` §5, M3).
 * Gold/drops are rolled with the battle's seeded RNG; `xp` is awarded per
 * surviving party member (no leveling, decision S7) and accumulates onto the
 * character so it survives the run.
 */
export interface RewardRoll {
  gold: number
  /** itemIds banked to inventory at run resolution (S8). */
  drops: string[]
  /** survivorId → xp awarded (sum of defeated squad xp). */
  xp: Record<string, number>
}

export interface ShopStock {
  /** Potion itemIds always on sale (S10). */
  always: string[]
  /** Rotating itemIds — 4 gear + 3 skill items per refresh (S10). */
  rotating: { gear: string[]; skills: string[] }
}

export interface RecruitOffer {
  id: string
  character: Character
  /** Flat gold price (S6). */
  price: number
}

export interface SaveFile {
  schemaVersion: number
  savedAt: number
  profile: PlayerProfile
  /** Checkpointed run, if any. */
  activeRun?: ActiveRun
}

// Locked design constants (docs/roadmap.md).
export const BOX_COUNT = 10
export const BOX_SIZE = 30
export const PARTY_SIZE = 4
