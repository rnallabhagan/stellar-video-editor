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

  it('while picked clips are attached: covered with their progress, no keys, no Cancel', () => {
    const { services, button } = renderCover();
    const shortcut = vi.fn();
    window.addEventListener('keydown', shortcut);
    act(() => services.hostPick.setState({ adding: { done: 0, total: 3 } }));

    expect(screen.getByRole('status')).toHaveTextContent('Adding 3 clips…');
    const bar = screen.getByRole('progressbar', { name: 'Clips added so far' });
    expect(bar).toHaveAttribute('aria-valuenow', '0');
    expect(bar).toHaveAttribute('aria-valuetext', '0 of 3 ready');
    expect(button.closest('[inert]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(shortcut).not.toHaveBeenCalled();
    expect(services.hostPick.getState().adding).not.toBeNull();

    act(() => services.hostPick.setState({ adding: { done: 2, total: 3 } }));
    expect(bar).toHaveAttribute('aria-valuetext', '2 of 3 ready');

    act(() => services.hostPick.setState({ adding: null }));
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(button.closest('[inert]')).toBeNull();
    fireEvent.keyDown(document.body, { key: ' ' });
    expect(shortcut).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', shortcut);
  });
});
