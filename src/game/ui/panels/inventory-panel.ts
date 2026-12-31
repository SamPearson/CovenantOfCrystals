import { Panel } from './panel'
import { THEME } from '../theme'
import { uiText, makeSubpanel, makeBadge } from '../widgets'
import { tagInteractive } from '../test-registry'
import { attachTooltip } from '../tooltip'
import { durabilityLabel, itemTypeLabel } from '../format'
import { getProfile } from '../../../core/store'
import { getItem, getSkill } from '../../../core'
import { describeItem } from '../../../core/tooltips'

export class InventoryPanel extends Panel {
  refresh(): void {
    const content = this.rebuild()
    const profile = getProfile()
    const pad = THEME.spacing.pad

    const equippedBy = new Map<string, string>()
    for (const char of Object.values(profile.characters)) {
      for (const g of [char.gear.weapon, char.gear.armor]) {
        if (g) equippedBy.set(g.id, char.name)
      }
    }

    const colW = (this.rect.w - pad * 3) / 2
    const colY = pad
    const rowH = 40

    uiText(this.scene, pad, colY - 2, 'GEAR INSTANCES', { size: 'xs', color: THEME.colors.accentBlue }, content)
    let gy = colY + 18
    for (const g of profile.inventory.gear) {
      const item = getItem(g.itemId)
      const onChar = equippedBy.get(g.id)
      makeSubpanel(this.scene, content, pad, gy, colW, rowH)
      const hit = this.scene.add.rectangle(pad, gy, colW, rowH, 0x000000, 0)
      hit.setOrigin(0)
      hit.setInteractive({ useHandCursor: false })
      tagInteractive(this.scene, hit, `inventory.row.${g.id}`)
      content.add(hit)
      attachTooltip(this.scene, hit, () => describeItem(item, { equippedBy: onChar }))
      uiText(
        this.scene,
        pad + 8,
        gy + 6,
        item.name,
        { size: 'sm', color: THEME.rarity[item.rarity] },
        content,
      )
      uiText(
        this.scene,
        pad + 8,
        gy + 22,
        `${itemTypeLabel(item.type)} · ${durabilityLabel(g.durability)}${onChar ? ` · equipped by ${onChar}` : ' · unequipped'}`,
        { size: 'xs', color: THEME.colors.textMuted },
        content,
      )
      gy += rowH + 4
    }

    const itemsX = pad * 2 + colW
    const itemsY = pad
    const itemRowH = 56
    uiText(this.scene, itemsX, itemsY - 2, 'CONSUMABLES & TOMES', { size: 'xs', color: THEME.colors.accentBlue }, content)
    let iy = itemsY + 18
    for (const entry of profile.inventory.items) {
      const item = getItem(entry.itemId)
      makeSubpanel(this.scene, content, itemsX, iy, colW, itemRowH)
      const hit = this.scene.add.rectangle(itemsX, iy, colW, itemRowH, 0x000000, 0)
      hit.setOrigin(0)
      hit.setInteractive({ useHandCursor: false })
      content.add(hit)
      tagInteractive(this.scene, hit, `inventory.row.${entry.itemId}`)
      attachTooltip(this.scene, hit, () => describeItem(item))
      uiText(this.scene, itemsX + 8, iy + 6, item.name, { size: 'sm' }, content)
      uiText(
        this.scene,
        itemsX + colW - 8,
        iy + 6,
        `×${entry.count}`,
        { size: 'sm', color: THEME.colors.textMuted },
        content,
      ).setOrigin(1, 0)

      let effect = ''
      if (item.type === 'stat-shot' && item.boostStat) {
        effect = `Boosts ${item.boostStat.stat.toUpperCase()} +${item.boostStat.amount} (permanent)`
      } else if (item.type === 'tome' && item.grantsSkill) {
        effect = `Teaches ${getSkill(item.grantsSkill).name}`
      } else {
        effect = `${itemTypeLabel(item.type)} · ${item.value} gold`
      }
      uiText(
        this.scene,
        itemsX + 8,
        iy + 24,
        effect,
        { size: 'xs', color: THEME.colors.textMuted, wordWrap: colW - 16 },
        content,
      )

      if (item.type === 'stat-shot' || item.type === 'tome') {
        makeBadge(
          this.scene,
          itemsX + colW - 90,
          iy + itemRowH - 18,
          'not sellable',
          THEME.colors.textDim,
          {},
          content,
        )
      }
      iy += itemRowH + 4
    }
  }
}
