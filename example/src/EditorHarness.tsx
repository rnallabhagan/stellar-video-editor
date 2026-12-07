/**
 * Mounts the editor's copied screens with the host's files, the way the
 * package will once it has its own mount API. Global CSS for now: the
 * editor's styles move into its shadow root later.
 */
import { useEffect, useState, type ReactElement } from 'react';
import { createServices } from '../../src/editor/app/services';
import { ServicesContext } from '../../src/editor/app/servicesContext';
import '../../src/editor/styles/base.css';
import '../../src/editor/styles/tokens.css';
import { EditorScreens } from '../../src/editor/temporary/EditorScreens';
import {
  NavigatorProvider,
  createMemoryNavigator,
} from '../../src/editor/temporary/router';
import { ThemeProvider } from '../../src/editor/theme/ThemeProvider';
import './fonts.css';

type Props = {
  files: readonly File[];
  onClose: () => void;
  /** Timings for the findings ("Making video: 12.3 s for 3 files"). */
  onTiming: (line: string) => void;
};

export function EditorHarness({
  files,
  onClose,
  onTiming,
}: Props): ReactElement | null {
  const [services] = useState(() => createServices({ assetsUrl: '/stellar/' }));
  const [navigator] = useState(() => createMemoryNavigator('/new/making'));
  const [started, setStarted] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      const added = await Promise.all(
        files.map(async file => ({
          uri: await services.mediaLibrary.add({ file }),
          name: file.name,
        })),
      );
      if (!live) return;
      services.chosen.getState().add(added);
      const t0 = performance.now();
      const totalMb = files.reduce((sum, f) => sum + f.size, 0) / 1e6;
      const stop = services.maker.subscribe(state => {
        if (state.status === 'made' || state.status === 'failed') {
          stop();
          onTiming(
            `Making video: ${state.status} in ${(
              (performance.now() - t0) /
              1000
            ).toFixed(1)} s ` +
              `(${files.length} files, ${totalMb.toFixed(0)} MB)`,
          );
        }
      });
      // Sets status 'reading' at once, so the Making screen doesn't leave.
      void services.maker.getState().start(
        added.map(a => a.uri),
        { order: 'given' },
      );
      setStarted(true);
    })();
    return () => {
      live = false;
      services.maker.getState().cancel();
    };
  }, [files, services, onTiming]);

  useEffect(() => () => services.mediaLibrary.clear(), [services]);

  if (!started) return null;
  return (
    <ServicesContext.Provider value={services}>
      <ThemeProvider>
        <NavigatorProvider navigator={navigator}>
          <EditorScreens onLeave={onClose} />
        </NavigatorProvider>
      </ThemeProvider>
    </ServicesContext.Provider>
  );
}
