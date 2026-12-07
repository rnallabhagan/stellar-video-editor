import type { ReactElement } from 'react';
import { strings } from '../i18n/en';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { BestPartsScreen } from '../features/best-parts/BestPartsScreen';
import { EditVideoScreen } from '../features/edit-video/EditVideoScreen';
import { MakingVideoScreen } from '../features/making-video/MakingVideoScreen';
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
  if (view.name === 'loading') {
    return <LoadingScreen done={view.done} total={view.total} />;
  }
  if (view.name === 'making') return <MakingVideoScreen />;
  if (view.name === 'bestParts') return <BestPartsScreen />;
  return <EditVideoScreen />;
}
