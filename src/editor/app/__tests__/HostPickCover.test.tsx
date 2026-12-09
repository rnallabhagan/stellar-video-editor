import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { testServices } from '../../test/fixtures';
import { HostPickCover } from '../HostPickCover';
import { ServicesContext } from '../servicesContext';

function renderCover(): {
  services: ReturnType<typeof testServices>;
  button: HTMLElement;
} {
  const services = testServices();
  render(
    <ServicesContext.Provider value={services}>
      <HostPickCover>
        <button type="button">Edit</button>
      </HostPickCover>
    </ServicesContext.Provider>,
  );
  return { services, button: screen.getByRole('button', { name: 'Edit' }) };
}

describe('HostPickCover', () => {
  it('shows nothing extra while no pick is open', () => {
    const { button } = renderCover();
    expect(screen.queryByRole('status')).toBeNull();
    expect(button.closest('[inert]')).toBeNull();
  });

  it('while the host picks: the editor is inert, Cancel and Escape cancel, shortcuts don’t run', () => {
    const { services, button } = renderCover();
    const cancel = vi.fn();
    const shortcut = vi.fn();
    window.addEventListener('keydown', shortcut);
    act(() => services.hostPick.setState({ active: 'audio', cancel }));

    expect(screen.getByRole('status')).toHaveTextContent(
      'Choosing music from your library…',
    );
    expect(button.closest('[inert]')).not.toBeNull();

    fireEvent.keyDown(document.body, { key: ' ' });
    expect(shortcut).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(cancel).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(cancel).toHaveBeenCalledTimes(2);

    act(() =>
      services.hostPick.setState({ active: null, cancel: () => undefined }),
    );
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.keyDown(document.body, { key: ' ' });
    expect(shortcut).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', shortcut);
  });
});
