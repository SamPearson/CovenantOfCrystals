import Phaser from 'phaser'
import { makePanel } from '../widgets'

export interface PanelRect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Base class for a meta-UI panel. A panel owns a frame container plus a
 * `content` container drawn at local coordinates. `refresh()` rebuilds the
 * content from the current store state.
 */
export abstract class Panel {
  readonly container: Phaser.GameObjects.Container
  protected content: Phaser.GameObjects.Container

  constructor(
    protected scene: Phaser.Scene,
    protected rect: PanelRect,
  ) {
    this.container = makePanel(scene, rect.x, rect.y, rect.w, rect.h)
    this.content = scene.add.container(0, 0)
    this.container.add(this.content)
  }

  abstract refresh(): void

  /** Shows the panel (makes its container visible). */
  show(): void {
    this.container.setVisible(true)
  }

  /** Hides the panel (hides its container). */
  hide(): void {
    this.container.setVisible(false)
  }

  destroy(): void {
    this.container.destroy(true)
  }

  /** Destroys the previous content and returns a fresh container to build on. */
  protected rebuild(): Phaser.GameObjects.Container {
    const old = this.content
    this.content = this.scene.add.container(0, 0)
    this.container.add(this.content)
    old.destroy(true)
    return this.content
  }
}
