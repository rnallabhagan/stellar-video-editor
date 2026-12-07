import { render } from '@testing-library/react';
import { createRef } from 'react';
import { StellarEditor, type StellarEditorRef } from './react';

describe('<StellarEditor>', () => {
  it('reports a browser that can’t run it through onError and onClose', () => {
    const onError = vi.fn();
    const onClose = vi.fn();
    render(
      <StellarEditor
        files={[new File(['x'], 'a.mp4')]}
        onError={onError}
        onClose={onClose}
      />,
    );
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'E_UNSUPPORTED_BROWSER' }),
    );
    expect(onClose).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'failed' }),
    );
  });

  it('a ref closes at once when nothing mounted', async () => {
    const ref = createRef<StellarEditorRef>();
    render(<StellarEditor ref={ref} files={[]} />);
    await expect(ref.current?.requestClose()).resolves.toBe(true);
  });
});
