// Settings > Diagnostics: the app log, without addresses or credentials.
import { useEffect, useState } from 'react';
import { redactForLog } from '@monktv/source-core';
import { Platform, ScrollView, Text } from 'react-native';
import { Button, FocusGroup, Para, Row, useControls } from '../../../features/settings/controls';
import { strings } from '../../../features/settings/strings';
import { downloadText } from '../../../platform/download';
import { useServices } from '../../../services';
import { knownSecrets, type LoadedDiagnostics } from '../../../settings/prefs';

const DIAG_LINES = 300;
/** The log as shown and exported: already redacted by the data layer; here redactForLog redacts the URLs again and masks
 *  this session's secrets, which the worker may not have seen. */
export function diagnosticsLines(log: readonly string[]): string[] {
  const secrets = knownSecrets();
  return log.slice(-DIAG_LINES).map((l) => String(redactForLog(String(l), secrets)));
}

export function DiagnosticsSection() {
  const { diagnostics, locale } = useServices();
  const s = strings[locale];
  const { u, st } = useControls();
  // The log is in the worker: read once, when this opens. The export is what is shown: a download has to start inside the
  // click, without waiting for an answer.
  const load = (diagnostics as Partial<LoadedDiagnostics>).load;
  const [log, setLog] = useState<readonly string[] | undefined>(() => (load ? undefined : diagnostics.log()));
  useEffect(() => {
    if (!load) return;
    let live = true;
    load().then((l) => { if (live) setLog(l); }, () => { if (live) setLog([]); });
    return () => { live = false; };
  }, [load]);
  const lines = log && diagnosticsLines(log);
  const [exported, setExported] = useState(false);
  return (
    <FocusGroup testID="settings-diagnostics">
      <Para tone="dim">{s.diagNote}</Para>
      {Platform.OS === 'web' ? (
        <Row>
          <Button testID="diag-export" label={exported ? s.diagExported : s.diagExport}
            disabled={!lines} onPress={() => { if (lines) setExported(downloadText('monktv-diagnostics.txt', lines.join('\n'))); }} />
        </Row>
      ) : null}
      <ScrollView style={{ maxHeight: Math.round(u.height * 0.6) }} testID="diag-log">
        {!lines ? null : lines.length ? <Text style={st.mono} selectable>{lines.join('\n')}</Text> : <Para tone="dim">{s.diagEmpty}</Para>}
      </ScrollView>
    </FocusGroup>
  );
}
