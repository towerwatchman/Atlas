// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import ImporterSourceMenu from '../src/components/importer/ImporterSourceMenu.jsx'

describe('ImporterSourceMenu placement', () => {
  it('anchors the sidebar menu to the bottom of the Add button', () => {
    render(
      <ImporterSourceMenu placement="sidebar" onSelect={vi.fn()}>
        {({ toggle, buttonProps }) => (
          <button type="button" onClick={toggle} {...buttonProps}>Add</button>
        )}
      </ImporterSourceMenu>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Choose import source' }))
    const menu = screen.getByRole('menu')
    // jsdom cannot paint the menu, so pin the class that decides which edge it grows from.
    expect(menu.className).toContain('bottom-0')
    expect(menu.className).not.toContain('top-0')
  })
})
