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
import { HostPickCover } from './HostPickCover';
import { LoadingScreen } from './LoadingScreen';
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
  const failed = useStore(useServices().maker, s => s.status === 'failed');
  if (view.name === 'loading') {
    return <LoadingScreen done={view.done} total={view.total} />;
  }
  if (view.name === 'bestParts') return <BestPartsScreen />;
  // A new edit opens Edit video at once: its clips load on the timeline
  // while they're analysed. Same slot either way, so Edit video stays
  // mounted when the edit is made.
  const making = view.name === 'making';
  return (
    <>
      {making ? <MakingRun /> : null}
      {making && failed ? <MakingFailed /> : <EditVideoScreen />}
    </>
  );
}
