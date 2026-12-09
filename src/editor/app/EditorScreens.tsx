import type { ReactElement } from 'react';
import { strings } from '../i18n/en';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { BestPartsScreen } from '../features/best-parts/BestPartsScreen';
import { EditVideoScreen } from '../features/edit-video/EditVideoScreen';
import {
  MakingFailed,
  MakingRun,
} from '../features/making-video/MakingVideoScreen';
import { useStore } from 'zustand';
import { useServices } from './servicesContext';
import { waitingCount } from '../host/incoming';
import { HostPickCover } from './HostPickCover';
import { useDiscardAsk, useView } from './view';

/** The screen for the current view, and "Discard this edit?" over it when asked. */
export function EditorScreens(): ReactElement {
  const ask = useDiscardAsk();
  return (
    <>
      <HostPickCover>
        <Screen />
      </HostPickCover>
      {ask ? (
        <Dialog
          title={strings.discard.title}
          description={strings.discard.body}
          onClose={() => ask(false)}
        >
          <div className="dialog-actions">
            <Button onClick={() => ask(false)}>{strings.discard.keep}</Button>
            <Button variant="primary" onClick={() => ask(true)}>
              {strings.discard.discard}
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

function Screen(): ReactElement {
  const view = useView();
  const services = useServices();
  // A video still downloading can still make the edit: the failure page
  // waits until none is left (mount restarts the run when one arrives).
  const stillLoading = useStore(services.incoming, s => waitingCount(s) > 0);
  const failed =
    useStore(services.maker, s => s.status === 'failed') && !stillLoading;
  const running = useStore(
    services.maker,
    s => s.status === 'reading' || s.status === 'finishing',
  );
  // A new edit opens Edit video at once: its clips load on the timeline
  // while they're analysed, and it shows (and plays) once the first video
  // is in. The run stays mounted until the others are read, whichever page
  // is open; Edit video keeps its slot when the edit is made.
  const making = view.name === 'making';
  return (
    <>
      {making || running ? <MakingRun /> : null}
      {view.name === 'bestParts' ? (
        <BestPartsScreen />
      ) : making && failed ? (
        <MakingFailed />
      ) : (
        <EditVideoScreen />
      )}
    </>
  );
}
