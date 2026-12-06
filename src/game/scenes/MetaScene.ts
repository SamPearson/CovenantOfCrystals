import Phaser from 'phaser'
import { sweepScene } from '../ui/test-registry'
import { THEME, colorHex, setTheme } from '../ui/theme'
import { initThemes, getActiveTheme, themesEqual, subscribeThemes } from '../../core/themes'
import { uiText, makeButton, makeDropdown, type Button, type Dropdown, type DropdownOption } from '../ui/widgets'
import { STONE_BG_KEY, createStoneTextures } from '../ui/textures'
import { showThemeEditor, hideThemeEditor } from '../ui/theme-editor'
import { hideScriptEditor, isScriptEditorVisible } from '../ui/script-editor-panel'
import { BoxesPanel } from '../ui/panels/boxes-panel'
import { PartyPanel } from '../ui/panels/party-panel'
import { EquipPanel } from '../ui/panels/equip-panel'
import { InventoryPanel } from '../ui/panels/inventory-panel'
import { ApplyPanel } from '../ui/panels/apply-panel'
import { ShopPanel } from '../ui/panels/shop-panel'
import { RecruitmentPanel } from '../ui/panels/recruitment-panel'
import { AutomationPanel } from '../ui/panels/automation-panel'
import { ProfilePanel } from '../ui/panels/profile-panel'
import { TownSelectPanel } from '../ui/panels/town-select-panel'
import type { PanelRect } from '../ui/panels/panel'
import { initStore, getProfile, subscribe, getHomeTown } from '../../core/store'
import {
  isFullscreen,
  isFullscreenSupported,
  onFullscreenChange,
  toggleFullscreen,
} from '../../core/fullscreen'

type PanelId = 'boxes' | 'party' | 'equip' | 'inventory' | 'apply' | 'shop' | 'recruit' | 'automation' | 'profile' | 'theme' | 'townSelect'

/** Tab groups for dropdown organization. */
type TabGroupId = 'tavern' | 'armory' | 'automation' | 'profile' | 'theme'

const TAB_GROUPS: TabGroupId[] = ['tavern', 'armory', 'automation', 'profile', 'theme']

const TAB_GROUP_LABELS: Record<TabGroupId, string> = {
  tavern: 'Tavern',
  armory: 'Armory',
  automation: 'Automation',
  profile: 'Profiles',
  theme: 'Theme',
}

/** Panels that belong to each dropdown group. */
const TAVERN_PANELS: PanelId[] = ['boxes', 'party', 'recruit']
const ARMORY_PANELS: PanelId[] = ['equip', 'inventory', 'apply', 'shop']

const TAB_LABELS: Record<PanelId, string> = {
  boxes: 'Boxes',
  party: 'Party',
  equip: 'Equip',
  inventory: 'Inventory',
  apply: 'Apply',
  shop: 'Shop',
  recruit: 'Recruit',
  automation: 'Automation',
  profile: 'Profiles',
  theme: 'Theme',
  townSelect: 'Town',
}

/**
 * Persists the active tab across scene restarts (a theme change restarts the
 * scene to re-render everything; staying on the Theme tab keeps the editor
 * overlay open).
 */
let lastActiveTab: PanelId = 'boxes'

export class MetaScene extends Phaser.Scene {
  private panels!: {
    boxes: BoxesPanel
    party: PartyPanel
    equip: EquipPanel
    inventory: InventoryPanel
    apply: ApplyPanel
    shop: ShopPanel
    recruit: RecruitmentPanel
    automation: AutomationPanel
    profile: ProfilePanel
    townSelect: TownSelectPanel
  }
  private tabButtons: (Button | Dropdown)[] = []
  private active: PanelId = 'boxes'
  private headerGold!: Phaser.GameObjects.Text
  private headerProfile!: Phaser.GameObjects.Text
  private unsubscribe: (() => void) | null = null
  private themeUnsubscribe: (() => void) | null = null
  private themeTimer: Phaser.Time.TimerEvent | null = null
  private fullscreenButton!: Button
  private townSelectButton!: Button
  private fullscreenUnsubscribe: (() => void) | null = null

  constructor() {
    super('MetaScene')
  }

  create(): void {
    const { width, height } = this.scale
    initStore()
    initThemes()
    setTheme(getActiveTheme())
    createStoneTextures(this)

    this.add.rectangle(0, 0, width, height, THEME.colors.bg).setOrigin(0)
    this.add.image(width / 2, height / 2, STONE_BG_KEY).setOrigin(0.5)
    this.add
      .rectangle(width / 2, height / 2, width - 8, height - 8, 0x000000, 0)
      .setStrokeStyle(1, THEME.colors.borderLight, 0.4)

    // Deep-green header band (title + gold + profile sit on it).
    const headerH = THEME.header.height
    this.add.rectangle(width / 2, headerH / 2, width, headerH, THEME.colors.panel).setOrigin(0.5)
    this.add
      .rectangle(width / 2, headerH - 1, width, 1, THEME.colors.borderLight, 0.3)
      .setOrigin(0.5, 0.5)

    uiText(this, THEME.spacing.pad, 10, 'Covenant of Crystals', {
      size: 'xl',
      color: THEME.colors.gold,
      family: 'display',
      letterSpacing: 2,
    })
    this.headerGold = uiText(this, width - THEME.spacing.pad, 8, '', {
      testId: 'MetaScene.text.header-gold',
      size: 'md',
      color: THEME.colors.gold,
      family: 'display',
    }).setOrigin(1, 0)
    this.headerProfile = uiText(
      this,
      width - THEME.spacing.pad,
      28,
      '',
      { size: 'sm', color: THEME.colors.borderLight },
    ).setOrigin(1, 0)

    makeButton(
      this,
      width / 2 - 235,
      8,
      'Start Run',
      () => this.scene.start('RunScene'),
      { width: 150, height: 32, testId: 'MetaScene.button.start-run' },
    )
    makeButton(
      this,
      width / 2 - 75,
      8,
      'Test Battle',
      () => this.scene.start('BattleScene'),
      { width: 150, height: 32 },
    )

    // Town selection button
    this.townSelectButton = makeButton(
      this,
      width / 2 + 90,
      8,
      `Town: ${getHomeTown()}`,
      () => this.openTownSelect(),
      {
        width: 150,
        height: 32,
        color: THEME.colors.accentBlue,
        labelColor: colorHex(THEME.colors.borderLight),
      },
    )

    // Utility control, so it wears the inactive-tab colors rather than the
    // accent the two action buttons use.
    this.fullscreenButton = makeButton(
      this,
      width / 2 + 250,
      8,
      'Fullscreen',
      () => void toggleFullscreen(),
      {
        width: 150,
        height: 32,
        color: THEME.colors.accentBlue,
        labelColor: colorHex(THEME.colors.borderLight),
      },
    )
    this.fullscreenButton.setDisabled(!isFullscreenSupported())
    this.syncFullscreenButton()
    // Pressing Escape (or leaving the tab to another window) ends fullscreen
    // without going through `toggleFullscreen`, so the caption has to follow
    // the real `fullscreenElement` state. FIT mode also has to re-fit the
    // canvas to the new viewport.
    this.fullscreenUnsubscribe = onFullscreenChange(() => {
      this.syncFullscreenButton()
      this.scale.refresh()
    })

    const contentRect: PanelRect = {
      x: 10,
      y: THEME.header.height + THEME.tabs.height + 6,
      w: width - 20,
      h: height - (THEME.header.height + THEME.tabs.height + 6) - 10,
    }

    this.panels = {
      boxes: new BoxesPanel(this, contentRect, {
        onEquipCharacter: (charId: string) => this.openEquip(charId),
      }),
      party: new PartyPanel(this, contentRect),
      equip: new EquipPanel(this, contentRect),
      inventory: new InventoryPanel(this, contentRect),
      apply: new ApplyPanel(this, contentRect),
      shop: new ShopPanel(this, contentRect),
      recruit: new RecruitmentPanel(this, contentRect),
      automation: new AutomationPanel(this, contentRect),
      profile: new ProfilePanel({
        ...contentRect,
        scene: this,
        onProfileChange: () => this.updateHeader(),
      }),
      townSelect: new TownSelectPanel(this, contentRect, () => {
        this.refreshActivePanel()
        this.townSelectButton?.setLabel(`Town: ${getHomeTown()}`)
      }),
    }

    this.unsubscribe = subscribe(() => {
      this.updateHeader()
      if (this.active !== 'theme') this.panels[this.active].refresh()
    })

    this.themeUnsubscribe = subscribeThemes(() => this.scheduleThemeApply())

    // Phaser 4 never invokes a custom `shutdown()` method — stopping a scene
    // only dispatches the SHUTDOWN event. The store `subscribeThemes`/`subscribe`
    // and window `fullscreenchange` listeners must be torn down there or they
    // leak across scene starts and `updateHeader()` runs against display objects
    // DisplayList has destroyed. (DisplayList already destroys every scene child
    // on SHUTDOWN, so this does not touch the tab buttons or panels.)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.onSceneShutdown, this)

    this.active = lastActiveTab
    this.showTab(this.active)
  }

  private onSceneShutdown(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
    this.themeUnsubscribe?.()
    this.themeUnsubscribe = null
    this.themeTimer?.remove(false)
    this.themeTimer = null
    this.fullscreenUnsubscribe?.()
    this.fullscreenUnsubscribe = null
    sweepScene(this.sys.settings.key)
  }

  private syncFullscreenButton(): void {
    const on = isFullscreen()
    this.fullscreenButton.setLabel(on ? 'Exit Fullscreen' : 'Fullscreen')
  }

  private openEquip(charId: string): void {
    ;(this.panels.equip as EquipPanel).setSelection(charId)
    this.showTab('equip')
  }

  private openTownSelect(): void {
    this.panels.townSelect.show()
    // Hide the currently active panel
    const currentPanel = this.panels[this.active as keyof typeof this.panels]
    currentPanel.container.setVisible(false)
  }

  private refreshActivePanel(): void {
    if (this.active !== 'theme' && this.active !== 'townSelect') {
      const currentPanel = this.panels[this.active as keyof typeof this.panels]
      currentPanel.refresh()
    }
  }

  private showTab(id: PanelId): void {
    this.active = id
    lastActiveTab = id
    const isTheme = id === 'theme'
    const isTownSelect = id === 'townSelect'
    const panelKeys = Object.keys(this.panels) as (keyof typeof this.panels)[]
    for (const key of panelKeys) {
      (this.panels[key] as { container: Phaser.GameObjects.Container }).container.setVisible(key === id)
    }
    // Hide townSelect overlay when switching to a regular tab
    if (!isTownSelect) {
      this.panels.townSelect.hide()
    }
    if (isTheme) showThemeEditor()
    else hideThemeEditor()
    // The script editor floats over the canvas like Theme Studio; closing the
    // Automation tab must dismiss it so it doesn't linger over other tabs.
    if (isScriptEditorVisible()) hideScriptEditor()
    this.buildTabs(id)
    this.updateHeader()
    if (!isTheme && !isTownSelect) {
      const panel = this.panels[id as keyof typeof this.panels]
      panel.refresh()
    }
  }

  private buildTabs(active: PanelId): void {
    for (const button of this.tabButtons) button.destroy()
    this.tabButtons = []
    let x = THEME.spacing.pad
    const y = THEME.header.height + 4

    for (const groupId of TAB_GROUPS) {
      const isActiveGroup = this.isGroupActive(groupId, active)
      const groupPanels = this.getGroupPanels(groupId)

      if (groupPanels.length > 1) {
        // Dropdown group (Tavern, Armory)
        const options: DropdownOption[] = groupPanels.map((panelId) => ({
          label: TAB_LABELS[panelId],
          onClick: () => this.showTab(panelId),
          disabled: panelId === active,
        }))

        const dropdown = makeDropdown(
          this,
          x,
          y,
          TAB_GROUP_LABELS[groupId],
          options,
          {
            width: 110,
            height: THEME.tabs.height - 8,
            color: isActiveGroup ? THEME.colors.accent : THEME.colors.accentBlue,
            labelColor: isActiveGroup ? THEME.colors.textOnAccent : colorHex(THEME.colors.borderLight),
          },
        )
        this.tabButtons.push(dropdown)
        x += 118
      } else {
        // Single tab (Automation, Profiles, Theme)
        const panelId = groupPanels[0]
        const isActive = panelId === active
        const button = makeButton(
          this,
          x,
          y,
          TAB_GROUP_LABELS[groupId],
          () => this.showTab(panelId),
          {
            width: 110,
            height: THEME.tabs.height - 8,
            color: isActive ? THEME.colors.accent : THEME.colors.accentBlue,
            labelColor: isActive ? THEME.colors.textOnAccent : colorHex(THEME.colors.borderLight),
          },
        )
        this.tabButtons.push(button)
        x += 118
      }
    }
  }

  private isGroupActive(groupId: TabGroupId, activePanel: PanelId): boolean {
    const panels = this.getGroupPanels(groupId)
    return panels.includes(activePanel)
  }

  private getGroupPanels(groupId: TabGroupId): PanelId[] {
    switch (groupId) {
      case 'tavern':
        return TAVERN_PANELS
      case 'armory':
        return ARMORY_PANELS
      case 'automation':
        return ['automation']
      case 'profile':
        return ['profile']
      case 'theme':
        return ['theme']
    }
  }

  private updateHeader(): void {
    if (!this.headerGold?.active || !this.headerProfile?.active) return
    const profile = getProfile()
    this.headerGold.setText(`${profile.gold} gold`)
    this.headerProfile.setText(profile.displayName)
  }

  /**
   * Applies the active profile's colors to `THEME` and re-renders the scene.
   * Debounced so rapid color edits (native pickers fire `input` continuously)
   * coalesce into a single restart. Rename-only changes are skipped (colors
   * are unchanged), so typing a name never tears down the scene.
   */
  private scheduleThemeApply(): void {
    const next = getActiveTheme()
    if (themesEqual(THEME, next)) return
    setTheme(next)
    if (this.themeTimer) this.themeTimer.remove(false)
    this.themeTimer = this.time.delayedCall(150, () => {
      this.themeTimer = null
      // Don't rebuild textures here: createStoneTextures() destroys the
      // textures still referenced by this live scene, and scene.restart()
      // only takes effect on the next Scene Manager update. Rendering the
      // old scene in between then crashes on a destroyed frame (frame.source
      // is null). The restarted scene's create() rebuilds them instead.
      this.scene.restart()
    })
  }
}
