import Phaser from 'phaser'
import { Panel } from './panel'
import { THEME } from '../theme'
import { uiText, makeButton, makeSubpanel, type Button } from '../widgets'
import { tagInteractive } from '../test-registry'
import { attachTooltip } from '../tooltip'
import { durabilityLabel, itemTypeLabel, truncate } from '../format'
import { getProfile, mutate } from '../../../core/store'
import { canBuyItem, buyItem, canSellItem, sellItem } from '../../../core/shop/shop'
import { getItem } from '../../../core'
import { describeItem } from '../../../core/tooltips'
import type { ItemDef } from '../../../core/types'

/**
 * Phase 3 M7 shop tab (decision S10/S12): always-on potions plus the rotating
 * gear and skill stock on the left, and the owned items that can be sold back
 * on the right. Buying/selling goes through the pure core guards inside
 * `mutate()`, matching the pattern established by the other meta panels.
 */
export class ShopPanel extends Panel {
  private message: string | null = null
  private buyQuantities = new Map<string, number>()

  refresh(): void {
    const content = this.rebuild()
    const profile = getProfile()
    const pad = THEME.spacing.pad
    const rowH = 34
    const gap = 2
    const btnW = 84
    const btnH = 26
    const colW = (this.rect.w - pad * 3) / 2
    const listY = pad

    uiText(this.scene, pad, listY - 2, 'FOR SALE', { size: 'xs', color: THEME.colors.accentBlue }, content)

    const stockItems: ItemDef[] = [
      ...profile.shop.always.map((id) => getItem(id)),
      ...profile.shop.rotating.gear.map((id) => getItem(id)),
      ...profile.shop.rotating.skills.map((id) => getItem(id)),
    ]

    // Stock runs two-across (potions, stat-shots, gear, skills) so the
    // always-on items fit without needing to scroll the panel.
    const cellGap = 4
    const cellW = (colW - cellGap) / 2
    stockItems.forEach((item, i) => {
      const col = i % 2
      const row = Math.floor(i / 2)
      const cx = pad + col * (cellW + cellGap)
      const ry = listY + 16 + row * (rowH + gap)
      const check = canBuyItem(profile, item.id)
      const maxBuy = check.ok ? Math.floor(profile.gold / check.price!) : 0
      const qty = this.buyQuantities.get(item.id) ?? 1
      const clampedQty = Phaser.Math.Clamp(qty, 1, Math.max(1, maxBuy))

      makeSubpanel(this.scene, content, cx, ry, cellW, rowH)
      const hit = this.scene.add.rectangle(cx, ry, cellW, rowH, 0x000000, 0)
      hit.setOrigin(0)
      hit.setInteractive({ useHandCursor: false })
      content.add(hit)
      tagInteractive(this.scene, hit, `shop.buy.${item.id}`)
      attachTooltip(this.scene, hit, () => describeItem(item))
      uiText(
        this.scene,
        cx + 6,
        ry + 7,
        truncate(item.name, 15),
        { size: 'sm', color: THEME.rarity[item.rarity] },
        content,
      )
      uiText(
        this.scene,
        cx + 6,
        ry + 22,
        itemTypeLabel(item.type),
        { size: 'xs', color: THEME.colors.textMuted },
        content,
      )

      // Quantity selector for consumables
      const isConsumable = item.type !== 'weapon' && item.type !== 'armor'
      if (isConsumable && maxBuy > 1) {
        const spinBtnW = 20
        const spinBtnH = 20
        const spinGap = 2
        const spinX = cx + cellW - btnW - spinBtnW - spinGap - spinBtnW - spinGap - 4

        makeButton(
          this.scene,
          spinX,
          ry + 4,
          '−',
          () => {
            this.buyQuantities.set(item.id, Math.max(1, clampedQty - 1))
            this.refresh()
          },
          { width: spinBtnW, height: spinBtnH, color: THEME.colors.panelAlt, fontSize: 'xs', labelColor: THEME.colors.text },
          content,
        ).setDisabled(clampedQty <= 1)

        uiText(this.scene, spinX + spinBtnW + spinGap, ry + 6, `${clampedQty}`, { size: 'xs', color: THEME.colors.text }, content)

        makeButton(
          this.scene,
          spinX + spinBtnW + spinGap + 20,
          ry + 4,
          '+',
          () => {
            if (clampedQty < maxBuy) {
              this.buyQuantities.set(item.id, clampedQty + 1)
              this.refresh()
            }
          },
          { width: spinBtnW, height: spinBtnH, color: THEME.colors.panelAlt, fontSize: 'xs', labelColor: THEME.colors.text },
          content,
        ).setDisabled(clampedQty >= maxBuy)

        const button: Button = makeButton(
          this.scene,
          cx + cellW - btnW - 4,
          ry + 4,
          `Buy ${check.price! * clampedQty} gold`,
          () => {
            try {
              mutate((p) => {
                const result = buyItem(p, item.id, clampedQty)
                this.message = result.ok ? `Purchased ${item.name} ×${clampedQty} for ${result.price} gold` : (result.error ?? 'Cannot buy')
              })
            } catch (error) {
              this.message = (error as Error).message
            }
            this.refresh()
          },
          { width: btnW, height: btnH, fontSize: 'xs' },
          content,
        )
        if (!check.ok) button.setDisabled(true)
      } else {
        // Single buy for gear/skills
        const button: Button = makeButton(
          this.scene,
          cx + cellW - btnW - 4,
          ry + 4,
          `Buy ${check.price} gold`,
          () => {
            try {
              mutate((p) => {
                const result = buyItem(p, item.id)
                this.message = result.ok ? `Purchased ${item.name} for ${result.price} gold` : (result.error ?? 'Cannot buy')
              })
            } catch (error) {
              this.message = (error as Error).message
            }
            this.refresh()
          },
          { width: btnW, height: btnH, fontSize: 'xs' },
          content,
        )
        if (!check.ok) button.setDisabled(true)
      }
    })

    const sellX = pad * 2 + colW
    uiText(this.scene, sellX, listY - 2, 'SELL', { size: 'xs', color: THEME.colors.accentBlue }, content)

    const equippedBy = new Map<string, string>()
    for (const char of Object.values(profile.characters)) {
      for (const g of [char.gear.weapon, char.gear.armor]) {
        if (g) equippedBy.set(g.id, char.name)
      }
    }

    let sy = listY + 16

    // Sell gear
    for (const g of profile.inventory.gear) {
      const item = getItem(g.itemId)
      const check = canSellItem(profile, g.id)
      const onChar = equippedBy.get(g.id)
      makeSubpanel(this.scene, content, sellX, sy, colW, rowH)
      const hit = this.scene.add.rectangle(sellX, sy, colW, rowH, 0x000000, 0)
      hit.setOrigin(0)
      hit.setInteractive({ useHandCursor: false })
      content.add(hit)
      tagInteractive(this.scene, hit, `shop.sell-gear.${g.id}`)
      attachTooltip(this.scene, hit, () => describeItem(item, { equippedBy: onChar }))
      const name = uiText(
        this.scene,
        sellX + 8,
        sy + 8,
        truncate(item.name, 16),
        { size: 'sm', color: THEME.rarity[item.rarity] },
        content,
      )
      uiText(
        this.scene,
        sellX + 8 + name.width + 10,
        sy + 10,
        `${durabilityLabel(g.durability)}${onChar ? ` · on ${truncate(onChar, 10)}` : ''}`,
        { size: 'xs', color: THEME.colors.textMuted },
        content,
      )
      const button: Button = makeButton(
        this.scene,
        sellX + colW - btnW - 6,
        sy + 4,
        `Sell ${check.price} gold`,
        () => {
          try {
            mutate((p) => {
              const result = sellItem(p, g.id)
              this.message = result.ok ? `Sold ${item.name} for ${result.price} gold` : (result.error ?? 'Cannot sell')
            })
          } catch (error) {
            this.message = (error as Error).message
          }
          this.refresh()
        },
        { width: btnW, height: btnH },
        content,
      )
      if (!check.ok || onChar) button.setDisabled(true)
      sy += rowH + gap
    }

    // Sell consumables (potions, scrolls, stat-shots)
    const consumableCounts = new Map<string, number>()
    for (const entry of profile.inventory.items) {
      const def = getItem(entry.itemId)
      if (def.type === 'weapon' || def.type === 'armor' || def.type === 'tome' || def.type === 'stat-shot') continue
      consumableCounts.set(entry.itemId, (consumableCounts.get(entry.itemId) ?? 0) + entry.count)
    }

    for (const [itemId, count] of consumableCounts) {
      if (count === 0) continue
      const item = getItem(itemId)
      const check = canSellItem(profile, itemId)
      makeSubpanel(this.scene, content, sellX, sy, colW, rowH)
      const hit = this.scene.add.rectangle(sellX, sy, colW, rowH, 0x000000, 0)
      hit.setOrigin(0)
      hit.setInteractive({ useHandCursor: false })
      content.add(hit)
      tagInteractive(this.scene, hit, `shop.sell-item.${itemId}`)
      attachTooltip(this.scene, hit, () => describeItem(item))
      uiText(
        this.scene,
        sellX + 8,
        sy + 8,
        truncate(item.name, 16),
        { size: 'sm', color: THEME.rarity[item.rarity] },
        content,
      )
      uiText(
        this.scene,
        sellX + 8,
        sy + 22,
        `×${count}  ${itemTypeLabel(item.type)}`,
        { size: 'xs', color: THEME.colors.textMuted },
        content,
      )
      const button: Button = makeButton(
        this.scene,
        sellX + colW - btnW - 6,
        sy + 4,
        `Sell ${check.price!} gold`,
        () => {
          try {
            mutate((p) => {
              const result = sellItem(p, itemId)
              this.message = result.ok ? `Sold ${item.name} for ${result.price} gold` : (result.error ?? 'Cannot sell')
            })
          } catch (error) {
            this.message = (error as Error).message
          }
          this.refresh()
        },
        { width: btnW, height: btnH },
        content,
      )
      if (!check.ok) button.setDisabled(true)
      sy += rowH + gap
    }

    if (this.message) {
      uiText(
        this.scene,
        this.rect.w - pad,
        this.rect.h - 20,
        this.message,
        { size: 'xs', color: THEME.colors.good },
        content,
      ).setOrigin(1, 1)
    }
  }
}