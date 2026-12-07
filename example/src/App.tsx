import {
  IonApp,
  IonButton,
  IonContent,
  IonHeader,
  IonItem,
  IonLabel,
  IonList,
  IonListHeader,
  IonModal,
  IonNote,
  IonPage,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { reportText, runChecks, type Check } from './diagnostics';
import { EditorHarness } from './EditorHarness';

const ACCEPT = 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm';

export function App(): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [open, setOpen] = useState(false);
  const [checks, setChecks] = useState<Check[]>([]);
  const [timings, setTimings] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void runChecks().then(setChecks);
  }, []);

  const addTiming = useCallback(
    (line: string) => setTimings(t => [...t, line]),
    [],
  );
  const close = useCallback(() => setOpen(false), []);

  const copyReport = (): void => {
    void navigator.clipboard
      .writeText(reportText(checks, timings))
      .then(() => setCopied(true));
  };

  return (
    <IonApp>
      <IonPage>
        <IonHeader>
          <IonToolbar>
            <IonTitle>Editor test host</IonTitle>
          </IonToolbar>
        </IonHeader>
        <IonContent className="ion-padding">
          <IonList inset>
            <IonListHeader>
              <IonLabel>Videos</IonLabel>
            </IonListHeader>
            {files.map(file => (
              <IonItem key={`${file.name}-${file.size}-${file.lastModified}`}>
                <IonLabel>{file.name}</IonLabel>
                <IonNote slot="end">{(file.size / 1e6).toFixed(1)} MB</IonNote>
              </IonItem>
            ))}
            <IonItem lines="none">
              <IonButton fill="outline" onClick={() => input.current?.click()}>
                Pick videos
              </IonButton>
              <IonButton
                disabled={files.length === 0}
                onClick={() => setOpen(true)}
              >
                Make video
              </IonButton>
            </IonItem>
          </IonList>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={event => {
              setFiles(
                Array.from(event.currentTarget.files ?? []).slice(0, 20),
              );
              event.currentTarget.value = '';
            }}
          />

          <IonList inset>
            <IonListHeader>
              <IonLabel>This browser</IonLabel>
            </IonListHeader>
            {checks.map(check => (
              <IonItem key={check.label}>
                <IonLabel className="ion-text-wrap">{check.label}</IonLabel>
                <IonNote
                  slot="end"
                  color={
                    check.ok === null
                      ? undefined
                      : check.ok
                      ? 'success'
                      : 'danger'
                  }
                  className="ion-text-wrap"
                >
                  {check.value}
                </IonNote>
              </IonItem>
            ))}
            {timings.map(line => (
              <IonItem key={line}>
                <IonLabel className="ion-text-wrap">{line}</IonLabel>
              </IonItem>
            ))}
            <IonItem lines="none">
              <IonButton fill="outline" onClick={copyReport}>
                {copied ? 'Copied' : 'Copy report'}
              </IonButton>
            </IonItem>
          </IonList>
        </IonContent>

        <IonModal
          isOpen={open}
          onDidDismiss={close}
          style={{ '--width': '100%', '--height': '100%' }}
        >
          {open && (
            <EditorHarness files={files} onClose={close} onTiming={addTiming} />
          )}
        </IonModal>
      </IonPage>
    </IonApp>
  );
}
