// Settings > Parental: the PIN and what it locks.
import { useMemo, useState } from 'react';
import { lockNow, useAccess } from '../../../data/access';
import { Button, FocusGroup, Panel, Para, Row, TextField, Toggle } from '../../../features/settings/controls';
import { formatTime } from '../../../features/settings/model';
import { strings } from '../../../features/settings/strings';
import { fmt } from '../../../lib/text';
import { useServices } from '../../../services';
import { useLocal } from '../../../settings/hooks';
import { PIN_RE, pinGate } from '../../../settings/pin';
import { PREF, settingsBackendOf } from '../../../settings/prefs';

/** The unlock here (`p`) protects the PIN settings while Settings is open; it never opens the categories (data/access.ts). */
export function ParentalSection(p: { unlocked: boolean; setUnlocked: (v: boolean) => void }) {
  const services = useServices();
  const { data, locale } = services;
  const s = strings[locale];
  const [publicNeedsPin, setPublicNeedsPin] = useLocal<boolean>(settingsBackendOf(services), PREF.publicNeedsPin, true);
  const open = useAccess((a) => a.unlocked);
  const pin = data.user.pin;
  const gate = useMemo(() => pinGate(pin), [pin]);
  const [isSet, setIsSet] = useState(() => pin.isSet());
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'err' } | undefined>();
  const unlocked = p.unlocked || !isSet;
  const unlock = async () => {
    const r = await gate.verify(current.trim());
    setCurrent('');
    if (r.ok) { p.setUnlocked(true); setMsg(undefined); return; }
    if (r.reason === 'locked') setMsg({ tone: 'err', text: fmt(s.pinLocked, { time: formatTime(r.until, locale) }) });
    else if (r.reason === 'format') setMsg({ tone: 'err', text: s.pinFormat });
    else setMsg({ tone: 'err', text: fmt(s.pinWrong, { left: r.left }) });
  };
  const save = async () => {
    const v = next.trim();
    if (!PIN_RE.test(v)) { setMsg({ tone: 'err', text: s.pinFormat }); return; }
    await pin.set(v);
    setNext(''); setIsSet(true); p.setUnlocked(true);
    setMsg({ tone: 'ok', text: s.pinSaved });
  };
  const remove = () => {
    lockNow();
    void pin.clear().then(() => { setIsSet(false); p.setUnlocked(false); setMsg({ tone: 'ok', text: s.pinRemoved }); });
  };
  const lockAgain = () => { lockNow(); p.setUnlocked(false); setMsg({ tone: 'ok', text: s.lockedAgain }); };
  return (
    <FocusGroup testID="settings-parental">
      {!unlocked ? (
        <Panel>
          <Para>{s.pinUnlock}</Para>
          <TextField testID="pin-current" label={s.pinCurrent} value={current} onChangeText={setCurrent} secret keyboard="numeric" onSubmit={() => { void unlock(); }} />
          <Row><Button testID="pin-unlock" label={s.pinOk} onPress={() => { void unlock(); }} /></Row>
        </Panel>
      ) : (
        <Panel>
          <TextField testID="pin-new" label={s.pinNew} value={next} onChangeText={setNext} secret keyboard="numeric" />
          <Row>
            <Button testID="pin-save" label={isSet ? s.pinChange : s.pinSet} onPress={() => { void save(); }} />
            {isSet ? <Button testID="pin-remove" tone="danger" label={s.pinRemove} onPress={remove} /> : null}
          </Row>
          <Toggle testID="parental-public" label={s.publicNeedsPin} value={publicNeedsPin} onText={s.on} offText={s.off} disabled={!isSet} onChange={setPublicNeedsPin} />
        </Panel>
      )}
      {/* Also before the PIN is typed here, while the categories are open. */}
      {isSet && (p.unlocked || open) ? <Row><Button testID="parental-lock" label={s.lockAgain} onPress={lockAgain} /></Row> : null}
      {msg ? <Para tone={msg.tone} testID="pin-msg">{msg.text}</Para> : null}
    </FocusGroup>
  );
}
