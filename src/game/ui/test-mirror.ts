import { onChange, snapshot } from './test-registry'
import type { UiSnapshotEntry } from './test-registry'

interface MirrorHandle {
	dispose: () => void
}

let renderScheduled = false
function scheduleRender(root: HTMLElement): void {
	if (renderScheduled) return
	renderScheduled = true
	queueMicrotask(() => {
		renderScheduled = false
		render(root)
	})
}

function toElement(e: UiSnapshotEntry): HTMLElement {
	const tag = e.kind === 'text' || e.kind === 'hit' ? 'span' : 'button'
	const el = document.createElement(tag)
	el.setAttribute('data-testid', e.id)
	el.setAttribute('data-role', e.kind)
	el.setAttribute('data-visible', e.visible)
	if (e.disabled === true) el.setAttribute('data-disabled', 'true')
	if (e.checked !== undefined) el.setAttribute('data-checked', String(e.checked))
	if (e.bounds) el.setAttribute('data-bounds', JSON.stringify(e.bounds))
	el.textContent = e.text ?? e.label
	return el
}

function render(root: HTMLElement): void {
	root.replaceChildren(...snapshot().map(toElement))
}

export function mountMirror(getRoot: () => HTMLElement): MirrorHandle {
	const renderRoot = () => scheduleRender(getRoot())
	const dispose = () => {}
	onChange(renderRoot)
	const game = (window as unknown as { game?: { scene?: { getScenes?: (activeOnly: boolean) => { events?: Phaser.Scene['events'] }[] } } }).game
	for (const scene of game?.scene?.getScenes?.(true) ?? []) {
		if (!scene.events?.on) continue
		const onShutdown = () => renderRoot()
		scene.events.on('shutdwn', onShutdown)
		scene.events.once('shutdwn', () => scene.events?.off?.('shutdwn', onShutdown))
	}
	return { dispose }
}
