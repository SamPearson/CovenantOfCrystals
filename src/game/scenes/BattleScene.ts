/**
 * M5 — minimal scripted BattleScene (manual control).
 *
 * Renders the live `BattleState` produced by the combat engine only — the
 * scene holds no game-phase state of its own and never mutates the meta
 * profile (win/loss application is the Phase 3 run layer's job). The fixed
 * scripted squad is defined in `../battle/battle-setup.ts`.
 *
 * Layout (960×540): header band, CTB queue strip, enemy + party card rows,
 * an action panel (Attack / Defend / skills) and a battle-log region.
 */

import Phaser from 'phaser'
import { sweepScene } from '../ui/test-registry'
import { THEME, colorHex, hexColor, setTheme, elementColor } from '../ui/theme'
import { initThemes, getActiveTheme } from '../../core/themes'
import { uiText, makePanel, makeSubpanel, makeButton, makeBadge } from '../ui/widgets'
import { tagInteractive } from '../ui/test-registry'
import { createInlineCombatLog, CombatLogPanel } from '../ui/panels/combat-log'
import type { Button } from '../ui/widgets'
import { STONE_BG_KEY, createStoneTextures } from '../ui/textures'
import { truncate, elementLabel } from '../ui/format'
import { initStore, getProfile, mutate, getScript, setScriptMode } from '../../core/store'
import { removeItem } from '../../core/inventory'
import { createBattle, performAction, chooseEnemyAction, choosePartyAction, getBattleResult } from '../../core/combat/battle'
import { shouldStopBeforeAdvance } from '../../core/runs/autobattle'
import { chooseScriptedAction, buildScriptContext } from '../../core/scripting/interpreter'
import { BUILT_IN_DPS, BUILT_IN_HEALER } from '../../core/data/scripts'
import type { CharacterScript } from '../../core/scripting/types'
import type { RunNodeType } from '../../core/types'
import { peekNext, timeToNextTurn, compareEntries } from '../../core/combat/timeline'
import { createRng } from '../../core/rng/rng'
import { createTicker } from '../../core/ticker'
import type { Ticker, ScheduledTask } from '../../core/ticker'
import { BALANCE } from '../../core/data/balance'
import { getSkill, getItem, getClass } from '../../core/data'
import { scriptedSquad, partyForBattle, partyByIds } from '../battle/battle-setup'
import { snapshotVitals, diffVitals } from '../battle/battle-vitals'
import { statusIcon } from '../battle/status-icons'
import { showTooltip, hideTooltip, attachTooltip } from '../ui/tooltip'
import { describeSkill, describeItem } from '../../core/tooltips'
import type { TooltipLine } from '../../core/tooltips'
import type { BattleAction, BattleActor, BattleResult, BattleState } from '../../core/combat/types'
import type { EnemyDef } from '../../core/types'

const ENEMY_DELAY = 600
const AUTO_DELAY = 500
const FLOAT_LIFETIME = 900

const CARD_ENEMY_W = 170
const CARD_PARTY_W = 150
const CARD_H = 110
const CARD_GAP = 14

const ACTION_PANEL_W = 640
const LOG_PANEL_X = 660
const LOG_PANEL_W = 290

/** Data a scene can pass when launching a run-node battle. */
export interface RunBattleData {
  seed?: number
  squad?: EnemyDef[]
  partyIds?: string[]
  /** When set, the scene returns to this scene with a `battleResult` on completion. */
  returnTo?: string
  /** The node that follows this battle, used to decide whether to auto-advance past the result screen. */
  nextNode?: { type: RunNodeType } | null
}

export class BattleScene extends Phaser.Scene {
  private battle!: BattleState
  private rng!: () => number
  private seed!: number
  private busy = false

  private root!: Phaser.GameObjects.Container
  private currentActorId: string | null = null
  private cardCenters = new Map<string, { x: number; y: number }>()
  private actionButtons: Button[] = []
  private itemMode = false
  private skillMode = false
  /** Target-picking state for attack / skill / item actions that need a manual target. */
  private pendingTarget: {
    targetSide: 'ally' | 'enemy'
    prompt: string
    commit: (targetId: string) => void
  } | null = null
  private queueChips: Phaser.GameObjects.Container[] = []
  private queueFade: Phaser.GameObjects.Graphics | null = null
  private queueStripW = 0
  private enemyCards: Phaser.GameObjects.Container[] = []
  private partyCards: Phaser.GameObjects.Container[] = []

  /** Per-actor autobattle mode for this battle: 'auto' = use script, 'manual' = player control. */
  private mode = new Map<string, 'auto' | 'manual'>()
  private cardToggles: Button[] = []
  private partyToggle?: Button

  private queueStrip!: Phaser.GameObjects.Container
  private actionPanel!: Phaser.GameObjects.Container
  private actionPrompt!: Phaser.GameObjects.Text
  private seedLabel!: Phaser.GameObjects.Text
  private inlineLog: ReturnType<typeof createInlineCombatLog> | null = null

  /**
   * Combat-log modal state. While open, combat is PAUSED: `pump()`/`dispatch()`
   * bail out, the pending turn task is cancelled, and a full-screen backdrop
   * swallows pointer input (Phaser's `topOnly` hit-testing delivers to the
   * top-most object only, so nothing beneath the backdrop can be clicked).
   */
  private paused = false
  private logModal: {
    layer: Phaser.GameObjects.Container
    backdrop: Phaser.GameObjects.Rectangle
    panel: CombatLogPanel
  } | null = null

  private enemyCardsX!: number
  private enemyRowY!: number
  private partyCardsX!: number
  private partyRowY!: number

  private returnTo: string | null = null
  private nextNode: { type: RunNodeType } | null = null
  private resultReturned = false

  /** M5 — rAF-independent wall-clock ticker; keeps resolving when the tab is hidden. */
  private ticker!: Ticker
  private pendingTask: ScheduledTask | null = null
  private resultTask: ScheduledTask | null = null
  private resultTick: ScheduledTask | null = null
  private turnCountAtHidden = 0
  private visibilityHandler?: () => void

  constructor() {
    super('BattleScene')
  }

  create(): void {
    initStore()
    initThemes()
    setTheme(getActiveTheme())
    createStoneTextures(this)

    this.add.rectangle(0, 0, this.scale.width, this.scale.height, THEME.colors.bg).setOrigin(0)
    this.add.image(this.scale.width / 2, this.scale.height / 2, STONE_BG_KEY)

    this.root = this.add.container(0, 0)

    // M5 — rAF-independent wall-clock ticker. Drives turn pacing so the battle
    // keeps resolving while the tab is hidden (Phaser's own clock pauses on blur).
    // Scenes are reused across restarts, so clear any modal/pause left over
    // from a previous battle of this instance.
    this.paused = false
    this.logModal = null
    this.ticker = createTicker()
    this.ticker.start()
    this.visibilityHandler = () => {
      if (!this.battle) return
      if (document.hidden) {
        this.turnCountAtHidden = this.battle.turnCount
      } else {
        this.showAwayAudit()
      }
    }
    document.addEventListener('visibilitychange', this.visibilityHandler)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.teardownTicker()
      sweepScene(this.sys.settings.key)
    })
    this.events.once(Phaser.Scenes.Events.DESTROY, () => this.teardownTicker())

    // Phaser 4 keeps settings.data when a scene is restarted without a data
    // argument, so a finished battle's handoff would otherwise leak into the
    // next Test Battle started from the menu.
    const data = this.scene.settings.data as RunBattleData | undefined
    this.scene.settings.data = {}
    this.returnTo = data?.returnTo ?? null
    this.nextNode = data?.nextNode ?? null

    this.buildLayout(data?.returnTo ? 'Run Battle' : 'Test Battle')

    const party = data?.partyIds
      ? partyByIds(getProfile(), data.partyIds)
      : partyForBattle(getProfile())
    if (party.length === 0) {
      this.showEmptyParty()
      return
    }

    this.seed = typeof data?.seed === 'number' ? data.seed : Date.now()
    this.rng = createRng(this.seed)
    const squad = data?.squad ?? scriptedSquad()
    this.battle = createBattle(party, squad, this.seed)
    // M6 — activate the reaction event bus for both AUTO and Manual turns.
    this.battle.reactionResolver = (characterId) => this.resolveReactionScript(characterId)
    for (const actor of Object.values(this.battle.actors)) {
      if (actor.side !== 'player') continue
      const ch = getProfile().characters[actor.id]
      this.mode.set(actor.id, ch?.scriptMode === 'auto' ? 'auto' : 'manual')
    }
    // M7 — seed every player actor with the party's usable consumable pool
    // (potions + scrolls). The shared pool is mirrored onto each actor so
    // scripted rules with `source: 'items'` can pick them; spending an item
    // removes it from the shared profile and all player actors' lists.
    this.seedBattleItems()
    this.seedLabel.setText(`Seed ${this.seed}`)
    this.buildLogPanel(this.partyRowY + CARD_H + 8)
    this.pump()
  }

  private buildLayout(title: string): void {
    const t = THEME.colors
    const { pad } = THEME.spacing
    const headerH = THEME.header.height

    this.add.rectangle(0, headerH, this.scale.width, 1, t.borderLight, 0.35).setOrigin(0, 0.5)

    const titleText = uiText(this, pad, 10, title, { size: 'lg', color: t.gold, family: 'display', letterSpacing: 2 }, this.root)
    titleText.setOrigin(0, 0)

    this.seedLabel = uiText(this, this.scale.width / 2, 16, 'Seed —', { size: 'xs', color: t.textMuted }, this.root)
    this.seedLabel.setOrigin(0.5, 0.5)

    makeButton(
      this,
      this.scale.width - pad - 120,
      8,
      'Exit',
      () => this.scene.start(this.returnTo ?? 'MetaScene'),
      { width: 120, height: 32 },
      this.root,
    )

    const queuePanel = makePanel(this, pad, headerH + 4, this.scale.width - pad * 2, 34, {}, this.root)
    this.queueStrip = queuePanel
    this.queueStripW = this.scale.width - pad * 2

    this.enemyRowY = headerH + 44
    this.enemyCardsX = this.cardRowX(3, CARD_ENEMY_W)
    this.partyRowY = this.enemyRowY + CARD_H + 16
    this.partyCardsX = this.cardRowX(4, CARD_PARTY_W)

    const actionY = this.partyRowY + CARD_H + 8
    this.actionPanel = makePanel(this, pad, actionY, ACTION_PANEL_W, this.scale.height - actionY - pad, {}, this.root)
    this.actionPrompt = uiText(this, pad, actionY + 10, '', { size: 'sm', color: t.gold, family: 'display' }, this.root)
    this.actionPrompt.setOrigin(0, 0)
  }

  private buildLogPanel(actionY: number): void {
    const { pad } = THEME.spacing
    // Inline combat log with Simple/Advanced toggle
    this.inlineLog = createInlineCombatLog(
      this,
      this.root,
      LOG_PANEL_X + 8,
      actionY + 8,
      LOG_PANEL_W - 16,
      this.scale.height - actionY - pad - 16,
      this.battle.logger,
      15,
    )

    // Button to open full combat log panel. Placed left of the inline log's
    // Simple/Advanced toggle (which sits at the header's right edge) — the old
    // position covered that toggle completely.
    makeButton(this, LOG_PANEL_X + 46, actionY + 4, 'Full Log', () => {
      this.openFullCombatLog()
    }, { width: 80, height: 24, fontSize: 'xs' }, this.root)
  }

  private cardRowX(count: number, cardW: number): number {
    const total = count * cardW + (count - 1) * CARD_GAP
    return (this.scale.width - total) / 2
  }

  private showEmptyParty(): void {
    uiText(
      this,
      this.scale.width / 2,
      this.scale.height / 2 - 20,
      'Your party is empty — add champions on the Party tab first.',
      { size: 'md', color: THEME.colors.warn, align: 'center' },
      this.root,
    ).setOrigin(0.5)
    makeButton(
      this,
      this.scale.width / 2 - 80,
      this.scale.height / 2 + 20,
      'Back',
      () => this.scene.start('MetaScene'),
      { width: 160 },
      this.root,
    )
  }

  /**
   * Advance the battle to its next actor. Player turns wait for button input;
   * enemy turns fire after a short delay so the pacing is readable.
   */
  private pump(): void {
    if (this.paused) return
    if (this.battle.over) {
      this.showResult()
      return
    }
    const next = peekNext(this.battle.queue)
    if (!next) return

    this.currentActorId = next.actorId
    this.render()

    const actor = this.battle.actors[next.actorId]
    if (next.side === 'enemy') {
      this.busy = true
      this.actionPrompt.setText(`${actor?.name ?? next.actorId} is acting…`)
      this.pendingTask?.cancel()
      this.pendingTask = this.ticker.schedule(ENEMY_DELAY, () => {
        if (!this.scene.isActive('BattleScene')) return
        this.busy = false
        if (this.battle.over) return
        const a = this.battle.actors[next.actorId]
        if (!a || a.ko) {
          this.pump()
          return
        }
        this.dispatch(chooseEnemyAction(this.battle, next.actorId, this.rng))
      })
    } else {
      const m = this.mode.get(next.actorId)
      if (m && m !== 'manual' && actor && !actor.ko) {
        this.busy = true
        this.render()
        this.actionPrompt.setText(`${actor.name} (script)…`)
        this.pendingTask?.cancel()
        this.pendingTask = this.ticker.schedule(AUTO_DELAY, () => {
          if (!this.scene.isActive('BattleScene')) return
          this.busy = false
          if (this.battle.over) return
          const a = this.battle.actors[next.actorId]
          if (!a || a.ko) {
            this.pump()
            return
          }
          const script = this.resolveAutoScript(next.actorId)
          const action = chooseScriptedAction(script, buildScriptContext(this.battle, next.actorId), this.rng)
          const ch = getProfile().characters[next.actorId]
          this.dispatch(action ?? choosePartyAction(this.battle, next.actorId, ch?.autobattle ?? 'dps', this.rng))
        })
      } else {
        this.busy = false
        this.pendingTask?.cancel()
        this.pendingTask = null
      }
    }
  }

  private dispatch(action: BattleAction): void {
    if (this.paused) return
    if (!this.currentActorId || this.battle.over) return
    const snap = snapshotVitals(this.battle)
    // M7 — snapshot player actor items before the action resolves so we can
    // detect turn-action + reaction item consumption in one pass.
    const itemsBefore = Object.fromEntries(
      Object.values(this.battle.actors)
        .filter((a) => a.side === 'player' && a.items)
        .map((a) => [a.id, a.items!.slice()]),
    )
    performAction(this.battle, this.currentActorId, action, this.rng)
    // M7 — consume spent items from the shared profile and all player actors.
    const consumed = new Map<string, number>()
    for (const [id, before] of Object.entries(itemsBefore)) {
      const after = this.battle.actors[id]?.items ?? []
      for (const itemId of before) {
        if (!after.includes(itemId)) consumed.set(itemId, (consumed.get(itemId) ?? 0) + 1)
      }
    }
    if (consumed.size > 0) {
      mutate((p) => {
        for (const [itemId, n] of consumed) removeItem(p, itemId, n)
      })
      for (const [itemId, n] of consumed) {
        for (const actor of Object.values(this.battle.actors)) {
          if (actor.side !== 'player' || !actor.items) continue
          for (let i = 0; i < n; i++) {
            const idx = actor.items.indexOf(itemId)
            if (idx !== -1) actor.items.splice(idx, 1)
          }
        }
      }
    }
    const deltas = diffVitals(snap, this.battle)
    this.currentActorId = null
    this.render()
    this.spawnFloats(deltas)
    this.actionButtons.forEach((b) => b.destroy())
    this.actionButtons = []
    this.pump()
  }

  private render(): void {
    this.renderQueue()
    this.renderCards()
    this.renderLog()
    this.renderActions()
    this.renderAutoControls()
  }

  /** Draws the whole-party Auto/Manual toggle (rebuilt each render to track label/state). */
  private renderAutoControls(): void {
    if (this.partyToggle) {
      this.partyToggle.destroy()
      this.partyToggle = undefined
    }
    const players = Object.values(this.battle.actors).filter((a) => a.side === 'player')
    const anyManual = players.some((a) => this.mode.get(a.id) === 'manual')
    this.partyToggle = makeButton(
      this,
      this.scale.width - THEME.spacing.pad - 250,
      8,
      anyManual ? 'Party: Auto' : 'Party: Manual',
      () => this.toggleParty(),
      { width: 120, height: 32 },
      this.root,
    )
  }

  /**
   * M6 — resolves the script driving an AUTO turn. A library script assigned
   * to the character wins; otherwise the built-in matching the character's
   * autobattle preset (dps default) stands in, so preset-equivalence holds.
   */
  private resolveAutoScript(actorId: string): CharacterScript {
    const c = getProfile().characters[actorId]
    const lib = c?.scriptId ? getScript(c.scriptId) : undefined
    if (lib) return lib
    const preset = c?.autobattle ?? 'dps'
    return preset === 'healer' ? BUILT_IN_HEALER : BUILT_IN_DPS
  }

  /**
   * M6 — resolves the reaction script for any player character (both DPS and
   * Manual modes). Same precedence as AUTO turns: library script, then preset
   * built-in. Returns undefined for enemies / unknown actors (no reactions).
   */
  private resolveReactionScript(actorId: string): CharacterScript | undefined {
    const c = getProfile().characters[actorId]
    if (!c) return undefined
    const lib = c.scriptId ? getScript(c.scriptId) : undefined
    if (lib) return lib
    const preset = c.autobattle ?? 'dps'
    return preset === 'healer' ? BUILT_IN_HEALER : BUILT_IN_DPS
  }

  /** Flip a single character between auto and manual, persisting the choice (A10). */
  private toggleActor(actorId: string): void {
    const cur = this.mode.get(actorId)
    const next = cur === 'manual' ? 'auto' : 'manual'
    this.mode.set(actorId, next)
    setScriptMode(actorId, next)
    this.render()
  }

  /** Whole-party toggle: if anyone is Manual, switch all to Auto; else all to Manual. */
  private toggleParty(): void {
    const players = Object.values(this.battle.actors).filter((a) => a.side === 'player')
    const anyManual = players.some((a) => this.mode.get(a.id) === 'manual')
    const next = anyManual ? 'auto' : 'manual'
    for (const a of players) {
      this.mode.set(a.id, next)
      setScriptMode(a.id, next)
    }
    this.render()
  }

  // ---------------------------------------------------------------- cards

  private renderCards(): void {
    this.enemyCards.forEach((c) => c.destroy(true))
    this.partyCards.forEach((c) => c.destroy(true))
    this.enemyCards = []
    this.partyCards = []
    this.cardToggles.forEach((b) => b.destroy())
    this.cardToggles = []
    this.cardCenters.clear()

    const enemies = Object.values(this.battle.actors).filter((a) => a.side === 'enemy')
    const party = Object.values(this.battle.actors).filter((a) => a.side === 'player')

    enemies.forEach((actor, i) => {
      const x = this.enemyCardsX + i * (CARD_ENEMY_W + CARD_GAP)
      this.enemyCards.push(this.buildCard(actor, x, this.enemyRowY, CARD_ENEMY_W))
    })
    party.forEach((actor, i) => {
      const x = this.partyCardsX + i * (CARD_PARTY_W + CARD_GAP)
      this.partyCards.push(this.buildCard(actor, x, this.partyRowY, CARD_PARTY_W))
    })
  }

  private buildCard(actor: BattleActor, x: number, y: number, w: number): Phaser.GameObjects.Container {
    const t = THEME.colors
    const card = this.add.container(x, y)
    this.root.add(card)

    makePanel(this, 0, 0, w, CARD_H, {}, card)

    if (actor.id === this.currentActorId) {
      const ring = this.add
        .rectangle(w / 2, CARD_H / 2, w, CARD_H, 0x000000, 0)
        .setStrokeStyle(2, t.gold)
        .setRounded(8)
      card.add(ring)
    }

    // Card accent color for party members
    const isPlayer = actor.side === 'player'
    const ch = isPlayer ? getProfile().characters[actor.id] : null
    const cardColor = ch?.cardColor ? (ch.cardColor.startsWith('#') ? parseInt(ch.cardColor.slice(1), 16) : parseInt(ch.cardColor, 16)) : (isPlayer ? t.accentBlue : t.accent)
    const accentLine = this.add.rectangle(w / 2, 2, w, 4, cardColor).setOrigin(0.5, 0)
    card.add(accentLine)

    const nameColor = isPlayer ? t.text : t.accent
    const nameText = truncate(actor.name, 16)
    const name = uiText(this, 8, 6, nameText, { size: 'sm', color: nameColor, family: 'display' }, card)
    name.setOrigin(0, 0)

    if (actor.defending) {
      makeBadge(this, w - 40, 6, 'DEF', colorHex(t.accentBlue), { width: 32, height: 18 }, card)
    }

    const elem = actor.element ?? 'none'
    let subText: string
    let subColor: string
    if (isPlayer) {
      const cls = ch ? getClass(ch.classId) : null
      subText = cls ? cls.name : elementLabel(elem)
      subColor = elementColor(cls ? cls.element : elem)
    } else {
      subText = elementLabel(elem)
      subColor = elementColor(elem)
    }
    const sub = uiText(this, 8, 22, subText, { size: 'xs', color: subColor }, card)
    sub.setOrigin(0, 0)

    this.buildHpBar(actor, w, card)
    if ((actor.maxMp ?? 0) > 0) this.buildMpBar(actor, w, card)

    this.buildStatusIcons(actor, card)

    if (isPlayer && !actor.ko) {
      const m = this.mode.get(actor.id)
      const isAuto = m === 'auto'
      const toggleLabel = isAuto ? 'AUTO' : 'MANUAL'
      const toggle = makeButton(
        this,
        6,
        CARD_H - 24,
        toggleLabel,
        () => this.toggleActor(actor.id),
        { width: w - 12, height: 20, fontSize: 'xs', color: isAuto ? THEME.colors.accentBlue : THEME.colors.accent },
        card,
      )
      this.cardToggles.push(toggle)
    }

    this.cardCenters.set(actor.id, { x: x + w / 2, y: y + CARD_H / 2 })

    if (this.pendingTarget) {
      const sideOk =
        this.pendingTarget.targetSide === 'ally' ? actor.side === 'player' : actor.side === 'enemy'
      if (sideOk && !actor.ko) {
        card.setSize(w, CARD_H)
        card.setInteractive({ useHandCursor: true })
        tagInteractive(this, card, 'battle.player.' + actor.id)
        card.on('pointerdown', () => this.onPickTarget(actor.id))
      }
    }

    // Enemy hover tooltip showing stats
    if (!isPlayer && !actor.ko) {
      card.setSize(w, CARD_H)
      card.setInteractive({ useHandCursor: false })
      tagInteractive(this, card, 'battle.enemy.' + actor.id)
      card.on('pointerover', () => this.showEnemyStatsTooltip(actor, card))
      card.on('pointerout', () => hideTooltip(this))
    }

    if (actor.ko) {
      const veil = this.add.rectangle(w / 2, CARD_H / 2, w, CARD_H, 0x000000, 0.55).setRounded(8)
      const ko = uiText(this, 0, 0, 'K.O.', { size: 'lg', color: t.bad, family: 'display', align: 'center' }, card)
      ko.setOrigin(0.5).setPosition(w / 2, CARD_H / 2)
      card.add([veil, ko])
    }

    return card
  }

  private buildHpBar(actor: BattleActor, w: number, card: Phaser.GameObjects.Container): void {
    const maxHp = actor.stats.hp
    const pct = maxHp > 0 ? Phaser.Math.Clamp(actor.hp / maxHp, 0, 1) : 0
    const color = pct > 0.5 ? THEME.colors.good : pct > 0.25 ? THEME.colors.warn : THEME.colors.bad
    const barY = 34
    const barH = 8
    makeSubpanel(this, card, 8, barY, w - 16, barH)
    const fillW = Math.max(0, Math.round((w - 16) * pct))
    const fill = this.add.rectangle(8, barY, fillW, barH, hexColor(color)).setOrigin(0, 0)
    card.add(fill)
    const label = uiText(this, w / 2, barY + barH / 2, `${actor.hp}/${maxHp}`, { size: 'xs', color: '#ffffff' }, card)
    label.setOrigin(0.5).setStroke('#000000', 2)
  }

  private buildMpBar(actor: BattleActor, w: number, card: Phaser.GameObjects.Container): void {
    const maxMp = actor.maxMp!
    const pct = maxMp > 0 ? Phaser.Math.Clamp(actor.mp / maxMp, 0, 1) : 0
    const barY = 48
    const barH = 6
    makeSubpanel(this, card, 8, barY, w - 16, barH)
    const fillW = Math.max(0, Math.round((w - 16) * pct))
    const fill = this.add.rectangle(8, barY, fillW, barH, THEME.colors.accentBlue).setOrigin(0, 0)
    card.add(fill)
    const label = uiText(this, w / 2, barY + barH / 2, `${actor.mp}/${maxMp}`, {
      size: 'xs',
      color: THEME.colors.textOnAccent,
    }, card)
    label.setOrigin(0.5).setStroke('#000000', 2)
  }

  private buildStatusIcons(actor: BattleActor, card: Phaser.GameObjects.Container): void {
    const tones: Record<string, string> = {
      good: THEME.colors.good,
      warn: THEME.colors.warn,
      bad: THEME.colors.bad,
      info: colorHex(THEME.colors.accentBlue),
    }
    const icons = actor.statuses.slice(0, 5).map(statusIcon)
    let px = 8
    for (const icon of icons) {
      const badge = makeBadge(this, px, 60, icon.label, tones[icon.tone] ?? THEME.colors.textMuted, { height: 18 }, card)
      px += badge.width + 4
    }
  }

  private showEnemyStatsTooltip(actor: BattleActor, card: Phaser.GameObjects.Container): void {
    const lines: TooltipLine[] = [
      { kind: 'title', text: actor.name, flare: 'rarity' },
      { kind: 'subtitle', text: `Level ${actor.stats.hp ? Math.round(actor.stats.hp / 10) : 1}` },
      { kind: 'label', text: `HP ${actor.hp}/${actor.stats.hp}`, tone: 'muted' },
      { kind: 'label', text: `MP ${actor.mp}/${actor.maxMp ?? 0}`, tone: 'accent' },
      { kind: 'label', text: `ATK ${actor.stats.atk}  DEF ${actor.stats.def}`, tone: 'good' },
      { kind: 'label', text: `MAG ${actor.stats.mag}  RES ${actor.stats.res}`, tone: 'good' },
      { kind: 'label', text: `SPD ${actor.stats.spd}`, tone: 'muted' },
    ]
    showTooltip(this, card.x + card.width / 2, card.y - 10, lines)
  }

  // ---------------------------------------------------------------- actions

  private renderActions(): void {
    this.actionButtons.forEach((b) => b.destroy())
    this.actionButtons = []

    const actor = this.currentActorId ? this.battle.actors[this.currentActorId] : undefined
    if (!actor || this.busy) {
      this.itemMode = false
      this.skillMode = false
      this.pendingTarget = null
      this.actionPrompt.setText(this.busy ? 'Enemy acting…' : '')
      return
    }

    if (actor.side !== 'player') {
      this.itemMode = false
      this.skillMode = false
      this.pendingTarget = null
      return
    }

    const { pad } = THEME.spacing
    const btnW = 120
    const btnH = THEME.button.height
    let bx = pad
    let by = 40
    const addButton = (label: string, onClick: () => void, enabled = true, tooltip?: () => TooltipLine[]): void => {
      if (bx + btnW > ACTION_PANEL_W - pad) {
        bx = pad
        by += btnH + 8
      }
      const btn = makeButton(this, bx, by, label, onClick, { width: btnW, height: btnH }, this.actionPanel)
      btn.setDisabled(!enabled)
      if (tooltip) attachTooltip(this, btn.hit, tooltip)
      this.actionButtons.push(btn)
      bx += btnW + 8
    }

    if (this.pendingTarget) {
      this.actionPrompt.setText(this.pendingTarget.prompt)
      addButton('Cancel', () => {
        this.pendingTarget = null
        this.render()
      })
      return
    }

    if (this.itemMode) {
      this.actionPrompt.setText('Choose an item.')
      for (const entry of getProfile().inventory.items) {
        if (entry.count <= 0) continue
        const item = getItem(entry.itemId)
        if (!item.use && !item.castSkill) continue
        addButton(
          `×${entry.count} ${truncate(item.name, 10)}`,
          () => this.selectItem(entry.itemId),
          true,
          () => describeItem(item),
        )
      }
      addButton('Cancel', () => {
        this.itemMode = false
        this.render()
      })
      return
    }

    if (this.skillMode) {
      this.actionPrompt.setText(`${actor.name} — choose a skill.`)
      for (const skillId of actor.skills ?? []) {
        const skill = getSkill(skillId)
        const onCooldown = (actor.cooldowns?.[skillId] ?? 0) > 0
        const affordable = actor.mp >= skill.cost
        addButton(truncate(skill.name, 14), () => this.selectSkill(skillId), !onCooldown && affordable, () =>
          describeSkill(skill, { stats: actor.stats }, { mp: actor.mp }),
        )
      }
      addButton('Cancel', () => {
        this.skillMode = false
        this.render()
      })
      return
    }

    this.actionPrompt.setText(`${actor.name} — choose an action.`)

    const hasItems = getProfile().inventory.items.some((entry) => {
      if (entry.count <= 0) return false
      const item = getItem(entry.itemId)
      return !!item.use || !!item.castSkill
    })
    const basicAttack: TooltipLine[] = [
      { kind: 'subtitle', text: 'Basic attack' },
      { kind: 'desc', text: `Strike one enemy with your weapon (${BALANCE.basicAttackPower} weapon power).` },
    ]
    const defend: TooltipLine[] = [
      { kind: 'subtitle', text: 'Defend' },
      { kind: 'desc', text: 'Take a defensive stance this turn, halving all incoming damage.' },
    ]
    const itemPick: TooltipLine[] = [
      { kind: 'subtitle', text: 'Item' },
      { kind: 'desc', text: 'Use a consumable from your bag during this turn.' },
    ]
    const skillPick: TooltipLine[] = [
      { kind: 'subtitle', text: 'Skills' },
      { kind: 'desc', text: 'Cast one of your character\u2019s skills this turn.' },
    ]
    const hasSkills = (actor.skills ?? []).length > 0
    const actions: { kind: BattleAction['kind']; label: string; enabled: boolean; tooltip?: () => TooltipLine[] }[] = [
      { kind: 'attack', label: 'Attack', enabled: true, tooltip: () => basicAttack },
      { kind: 'defend', label: 'Defend', enabled: true, tooltip: () => defend },
      { kind: 'skill', label: 'Skills', enabled: hasSkills, tooltip: () => skillPick },
      { kind: 'item', label: 'Item', enabled: hasItems, tooltip: () => itemPick },
    ]

    for (const a of actions) {
      addButton(
        truncate(a.label, 14),
        () => {
          if (a.kind === 'item') {
            this.itemMode = true
            this.render()
            return
          }
          if (a.kind === 'skill') {
            this.skillMode = true
            this.render()
            return
          }
          if (a.kind === 'attack') {
            this.beginTargeting('enemy', 'Choose an enemy to attack.', (targetId) =>
              this.dispatch({ kind: 'attack', targetId }),
            )
            return
          }
          this.dispatch({ kind: a.kind })
        },
        a.enabled,
        a.tooltip,
      )
    }
  }

  /** Opens targeting for an item, or uses it directly when no target is needed. */
  private selectItem(itemId: string): void {
    const item = getItem(itemId)
    const skill = item.castSkill ? getSkill(item.castSkill) : undefined
    if (skill && skill.targets !== 'single') {
      this.dispatchItem(itemId)
      return
    }
    const targetSide = skill
      ? skill.kind === 'damage' || skill.kind === 'debuff'
        ? 'enemy'
        : 'ally'
      : 'ally'
    this.beginTargeting(targetSide, `Choose a target for ${item.name}.`, (targetId) =>
      this.dispatchItem(itemId, targetId),
    )
  }

  /** Opens manual target-picking for the current actor's pending action. */
  private selectSkill(skillId: string): void {
    const skill = getSkill(skillId)
    if (skill.targets !== 'single') {
      this.skillMode = false
      this.dispatch({ kind: 'skill', skillId })
      return
    }
    const allyFacing = skill.kind === 'heal' || skill.kind === 'utility' || skill.kind === 'buff'
    this.beginTargeting(allyFacing ? 'ally' : 'enemy', `Choose a target for ${skill.name}.`, (targetId) => {
      this.skillMode = false
      this.dispatch({ kind: 'skill', skillId, targetId })
    })
  }

  private beginTargeting(
    targetSide: 'ally' | 'enemy',
    prompt: string,
    commit: (targetId: string) => void,
  ): void {
    this.pendingTarget = { targetSide, prompt, commit }
    this.render()
  }

  private onPickTarget(targetId: string): void {
    const pending = this.pendingTarget
    if (!pending) return
    this.pendingTarget = null
    pending.commit(targetId)
  }

  private dispatchItem(itemId: string, targetId?: string): void {
    this.itemMode = false
    this.dispatch({ kind: 'item', itemId, targetId })
  }

  // ---------------------------------------------------------------- queue

  /**
   * Project turn order several actions into the future. The CTB queue holds
   * only one slot per actor, so past the current rotation we estimate each
   * actor's cadence from SPD using the default attack delay, tie-breaking the
   * same way the engine does. Called for the queue strip so it can show more
   * than a single turnaround.
   */
  private projectQueue(max: number): { actorId: string; side: 'player' | 'enemy' }[] {
    const actors = this.battle.actors
    const work = this.battle.queue.map((e) => ({ actorId: e.actorId, nextAt: e.nextAt }))
    const out: { actorId: string; side: 'player' | 'enemy' }[] = []
    while (out.length < max && work.length > 0) {
      let best = 0
      for (let i = 1; i < work.length; i++) {
        const cur = work[best]
        const cand = work[i]
        const curSide = actors[cur.actorId]?.side ?? 'enemy'
        const candSide = actors[cand.actorId]?.side ?? 'enemy'
        if (
          compareEntries(
            { actorId: cur.actorId, side: curSide, nextAt: cur.nextAt },
            { actorId: cand.actorId, side: candSide, nextAt: cand.nextAt },
          ) > 0
        ) {
          best = i
        }
      }
      const bestEntry = work[best]
      const side = actors[bestEntry.actorId]?.side ?? 'enemy'
      out.push({ actorId: bestEntry.actorId, side })
      const spd = this.battle.actors[bestEntry.actorId]?.stats.spd ?? BALANCE.spdRef
      work[best].nextAt = bestEntry.nextAt + timeToNextTurn(spd, BALANCE.actionDelays.attack)
    }
    return out
  }

  private renderQueue(): void {
    this.queueChips.forEach((c) => c.destroy(true))
    this.queueChips = []
    this.queueFade?.destroy()
    this.queueFade = null

    const t = THEME.colors
    const FADE_W = 64
    const GAP = 5
    const stripW = this.queueStripW

    const built: { chip: Phaser.GameObjects.Container; chipW: number }[] = []
    const projected = this.projectQueue(40)
    for (const entry of projected) {
      if (built.length >= 40) break
      const isFront = entry.actorId === this.currentActorId
      const chip = this.add.container(0, 0)

      const side = entry.side === 'player' ? 'P' : 'E'
      const sideColor = entry.side === 'player' ? hexColor(t.textOnAccent) : t.accent
      const tag = this.add.rectangle(12, 13, 20, 22, sideColor).setRounded(4)
      chip.add(tag)
      const tagText = uiText(this, 0, 0, side, { size: 'xs', color: '#000000' }, chip)
      tagText.setOrigin(0.5).setPosition(12, 13)

      const actor = this.battle.actors[entry.actorId]
      const label = uiText(this, 24, 5, truncate(actor?.name ?? entry.actorId, 10), { size: 'xs', color: isFront ? t.gold : t.text }, chip)

      const chipW = Math.max(72, tagText.width + label.width + 32)
      const chipBg = this.add
        .rectangle(chipW / 2, 13, chipW, 26, 0x000000, isFront ? 0.3 : 0.18)
        .setStrokeStyle(1, isFront ? t.gold : t.border, 0.6)
        .setRounded(5)
      chip.addAt(chipBg, 0)
      chip.setSize(chipW, 26)
      built.push({ chip, chipW })
    }

    // Pack turns snugly at the standard spacing, showing as many projected turns
    // as the full width allows; fade the tail when there are more turns than space.
    let px = 4
    for (const b of built) {
      if (px + b.chipW > stripW - 4) break
      b.chip.setPosition(px, 4)
      this.queueStrip.add(b.chip)
      this.queueChips.push(b.chip)
      px += b.chipW + GAP
    }
    if (this.queueChips.length < projected.length) {
      const fade = this.add.graphics()
      fade.fillGradientStyle(0x000000, 0x000000, 0x000000, 0x000000, 0, 0.9, 0, 0.9)
      fade.fillRect(stripW - FADE_W, 0, FADE_W, 26)
      this.queueStrip.add(fade)
      this.queueFade = fade
    }
  }

  // ---------------------------------------------------------------- log

  private renderLog(): void {
    this.inlineLog?.update()
  }

  /**
   * Opens the full combat log panel as a modal and PAUSES combat until it is
   * closed: the pending turn task is cancelled, `pump()`/`dispatch()` refuse to
   * advance, and a full-screen backdrop blocks pointer input to the battle UI.
   *
   * The modal lives in its own scene-level container instead of `root`:
   * `renderCards()` destroys and re-appends the cards on every render pass, and
   * container children draw in insertion order (depth is a no-op inside a
   * container) — so anything inside `root` would end up COVERED by the next
   * turn's cards. A container added to the scene after `root` always draws
   * above it.
   */
  private openFullCombatLog(): void {
    if (this.logModal || this.battle.over) return
    this.paused = true
    this.pendingTask?.cancel()
    this.pendingTask = null

    const layer = this.add.container(0, 0).setDepth(1000)
    const backdrop = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x000000, 0.55)
      .setOrigin(0)
      .setInteractive({ useHandCursor: false })
    // Registered so the UI-coverage walk sees it (inert: clicks on the
    // backdrop do nothing — only Close resumes combat).
    tagInteractive(this, backdrop, 'log backdrop')
    layer.add(backdrop)

    const panel = new CombatLogPanel({
      scene: this,
      parent: layer,
      x: (this.scale.width - 700) / 2,
      y: (this.scale.height - 500) / 2,
      width: 700,
      height: 500,
      entries: this.battle.logger.getEntries(),
      startAtEnd: true,
      onClose: () => this.closeFullCombatLog(),
    })

    this.logModal = { layer, backdrop, panel }
  }

  /** Closes the combat log modal and resumes the battle. */
  private closeFullCombatLog(): void {
    const modal = this.logModal
    if (!modal) return
    this.logModal = null
    modal.panel.destroy()
    modal.layer.destroy(true)
    this.paused = false
    // Re-derive the current actor: this reschedules a cancelled enemy/script
    // delay, or re-renders the action buttons for a waiting manual turn.
    this.pump()
  }

  // ---------------------------------------------------------------- floats

  private spawnFloats(deltas: { actorId: string; hpDelta: number; mpDelta: number }[]): void {
    const t = THEME.colors
    for (const d of deltas) {
      const center = this.cardCenters.get(d.actorId)
      if (!center) continue
      const parts: string[] = []
      const colors: string[] = []
      if (d.hpDelta > 0) {
        parts.push(`+${d.hpDelta}`)
        colors.push(t.good)
      } else if (d.hpDelta < 0) {
        parts.push(`${d.hpDelta}`)
        colors.push(t.bad)
      }
      if (d.mpDelta > 0) {
        parts.push(`MP +${d.mpDelta}`)
        colors.push(colorHex(t.accentBlue))
      } else if (d.mpDelta < 0) {
        parts.push(`MP ${d.mpDelta}`)
        colors.push(colorHex(t.accentBlue))
      }
      if (parts.length === 0) continue

      let y = center.y
      parts.forEach((part, i) => {
        const float = uiText(this, center.x, y, part, { size: 'md', color: colors[i] ?? t.text, family: 'display', align: 'center' }, this.root)
        float.setOrigin(0.5).setDepth(100)
        this.tweens.add({
          targets: float,
          y: y - 46,
          alpha: 0,
          duration: FLOAT_LIFETIME,
          onComplete: () => float.destroy(),
        })
        y += 18
      })
    }
  }

  // ---------------------------------------------------------------- result

  private showResult(): void {
    this.resultReturned = false
    const result = getBattleResult(this.battle)
    const t = THEME.colors

    const panelW = 460
    const panelH = 320
    const dim = this.add.rectangle(0, 0, this.scale.width, this.scale.height, 0x000000, 0.6).setOrigin(0)
    this.root.add(dim)

    const panel = makePanel(this, (this.scale.width - panelW) / 2, (this.scale.height - panelH) / 2, panelW, panelH, {}, this.root)
    const titleColor = result.status === 'won' ? t.gold : result.status === 'lost' ? t.bad : t.textMuted
    const titleText = result.status === 'won' ? 'Victory!' : result.status === 'lost' ? 'Defeat' : 'Fled the battle'

    const title = uiText(this, 0, 0, titleText, { size: 'xl', color: titleColor, family: 'display', align: 'center', letterSpacing: 2 }, panel)
    title.setOrigin(0.5).setPosition(panelW / 2, 40)

    let lineY = 84
    const summary =
      result.status === 'won'
        ? 'The enemy party is defeated.'
        : result.status === 'lost'
          ? 'Your party has been wiped out.'
          : 'Your party fled.'
    let line = uiText(this, 0, 0, summary, { size: 'sm', color: t.text, align: 'center' }, panel)
    line.setOrigin(0.5).setPosition(panelW / 2, lineY)
    lineY += 24

    const koNames = result.koIds.map((id) => this.battle.actors[id]?.name ?? id)
    const survivorNames = result.survivors.map((id) => this.battle.actors[id]?.name ?? id)

    line = uiText(this, 0, 0, `Lost: ${koNames.join(', ') || 'none'}`, { size: 'xs', color: t.bad, align: 'center' }, panel)
    line.setOrigin(0.5).setPosition(panelW / 2, lineY)
    lineY += 18
    line = uiText(this, 0, 0, `Survived: ${survivorNames.join(', ') || 'none'}`, { size: 'xs', color: t.good, align: 'center' }, panel)
    line.setOrigin(0.5).setPosition(panelW / 2, lineY)
    lineY += 18
    line = uiText(this, 0, 0, `Seed ${this.seed}`, { size: 'xs', color: t.textMuted, align: 'center' }, panel)
    line.setOrigin(0.5).setPosition(panelW / 2, lineY)

    if (this.returnTo) {
      const autoAdvance = result.status === 'won' && !shouldStopBeforeAdvance(getProfile().autobattle, { koIds: result.koIds, nextNode: this.nextNode })
      if (autoAdvance) {
        const delayMs = getProfile().autobattle.resultDelayMs ?? 3000
        const hint = uiText(this, 0, 0, '', { size: 'xs', color: t.textMuted, align: 'center' }, panel)
        hint.setOrigin(0.5).setPosition(panelW / 2, 224)
        const endAt = this.ticker.now() + delayMs
        const updateHint = (): void => {
          hint.setText(`Auto-advancing in ${(Math.max(0, endAt - this.ticker.now()) / 1000).toFixed(1)}s`)
        }
        updateHint()
        this.resultTick?.cancel()
        this.resultTick = this.ticker.onTick(updateHint)
        this.resultTask?.cancel()
        this.resultTask = this.ticker.schedule(delayMs, () => this.returnResult(result))
      }
      makeButton(this, (panelW - 155) / 2, 250, 'Continue', () => this.returnResult(result), { width: 155 }, panel)
    } else {
      makeButton(this, 60, 250, 'Retry (new seed)', () => this.scene.restart({}), { width: 155 }, panel)
      makeButton(this, 245, 250, 'Back to Base', () => this.scene.start('MetaScene'), { width: 155 }, panel)
    }
  }

  /**
   * Hands the battle result back to the owning scene (the run map) so the
   * run layer can apply rewards, permadeath and the next checkpoint.
   */
  private returnResult(result: BattleResult): void {
    if (this.resultReturned || !this.returnTo) return
    this.resultReturned = true
    this.resultTask?.cancel()
    this.resultTick?.cancel()
    this.scene.start(this.returnTo, { battleResult: result })
  }

  /** M5 — stop the ticker and detach listeners when the scene goes away. */
  private teardownTicker(): void {
    this.ticker?.stop()
    this.pendingTask?.cancel()
    this.resultTask?.cancel()
    this.resultTick?.cancel()
    // The scene instance is reused on restart — drop modal state so a stale
    // `paused` flag can't freeze the next battle.
    this.logModal = null
    this.paused = false
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler)
      this.visibilityHandler = undefined
    }
  }

  /** M7 — snapshot the party's usable consumables (potions + scrolls) onto every player actor. */
  private seedBattleItems(): void {
    const profile = getProfile()
    const pool: string[] = []
    for (const entry of profile.inventory.items) {
      if (entry.count <= 0) continue
      const item = getItem(entry.itemId)
      if (!item.use && !item.castSkill) continue
      for (let i = 0; i < entry.count; i++) pool.push(entry.itemId)
    }
    if (pool.length === 0) return
    for (const actor of Object.values(this.battle.actors)) {
      if (actor.side === 'player') actor.items = pool.slice()
    }
  }

  /**
   * M5 — audit log on return: when the tab regains focus, summarize how much of
   * the battle resolved while it was hidden so the player isn't surprised by the
   * current mid-battle state.
   */
  private showAwayAudit(): void {
    this.render()
    if (!this.battle) return
    const resolved = this.battle.turnCount - this.turnCountAtHidden
    if (resolved <= 0) return

    const t = THEME.colors
    let msg = `While you were away: ${resolved} turn${resolved === 1 ? '' : 's'} resolved.`
    if (this.battle.over) {
      const st = this.battle.status
      msg += st === 'won' ? ' Victory!' : st === 'lost' ? ' Defeat.' : ' Battle fled.'
    } else {
      msg += ' Battle in progress.'
    }

    const banner = uiText(
      this,
      this.scale.width / 2,
      72,
      msg,
      { size: 'sm', color: t.gold, align: 'center', family: 'display' },
      this.root,
    )
    banner.setOrigin(0.5).setDepth(200)
    this.tweens.add({
      targets: banner,
      alpha: 0,
      delay: 3500,
      duration: 600,
      onComplete: () => banner.destroy(),
    })
  }
}