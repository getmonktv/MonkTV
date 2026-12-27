// "Who's watching?": the profile picker, in place of the sections (at start with more than one profile, or from
// Settings): the profiles and Add profile, which starts the new profile's first run (its name, its picture, a first
// source: screens/settings/Setup.tsx). And the PIN dialog: a profile with a PIN opens after it.
import { useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStrings } from '../i18n';
import { nav, useBack } from '../nav';
import { pickerAdds, profiles, startProfile, switchProfile, useProfiles, type Profile } from '../state';
import {
  BackButton,
  Busy,
  Button,
  Dialog,
  DialogActions,
  FocusGroup,
  Focusable,
  Icon,
  Lockup,
  Ring,
  ScrollPage,
  Text,
  TextField,
  color,
  useUi,
} from '../ui';
import { Avatar, profileName, tileOf } from './Avatar';
import { useInitialFocus } from './screen';
import { shellStrings } from './strings';

const tileKey = (id: string): string => `profile-${id}`;
const ADD = 'profile-add';

export function ProfilePicker(): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings).profiles;
  const list = useProfiles((s) => s.list);
  const current = useProfiles((s) => s.current);
  const canAdd = pickerAdds(list);
  const picking = useProfiles((s) => s.picking);
  const closable = picking === 'closable';
  const insets = useSafeAreaInsets();
  const [asking, setAsking] = useState<Profile | undefined>();
  const first = list.some((p) => p.id === current) ? tileKey(current) : ADD;
  useInitialFocus(first);
  // From Settings, Back keeps the profile in use; at start it goes on to the exit prompt.
  useBack(() => {
    if (!closable) return false;
    profiles.pick(false);
    return true;
  });
  // One switch at a time: a second pick while a profile's data loads is ignored. The monk wakes on a pick, and a ring
  // turns under the picked avatar while its data loads (after 400 ms).
  const switching = useRef(false);
  const [picked, setPicked] = useState<string | undefined>();
  const open = (p: Profile): void => {
    if (switching.current) return;
    switching.current = true;
    setPicked(p.id);
    // The sections start over before the picker closes, so the old ones never show (nor mount) for the new profile.
    void switchProfile(p.id, p.id !== current ? () => nav.restart() : undefined).finally(() => {
      switching.current = false;
      setPicked(undefined);
    });
  };
  // Add profile: the new one's first run, at once (state's startProfile); Back on its Name comes back here.
  const add = (): void => {
    if (switching.current || !picking) return;
    switching.current = true;
    void startProfile(picking, () => nav.restart()).finally(() => {
      switching.current = false;
    });
  };
  // At start every PIN is asked, the last profile used included; from Settings, not the one in use.
  const choose = (p: Profile): void => {
    if (p.pin && (p.id !== current || !closable)) setAsking(p);
    else open(p);
  };
  const side = u.size(104, 200);
  const gap = u.size(20, 48);
  const keys = list.map((p) => tileKey(p.id)).concat(canAdd ? [ADD] : []);
  const cols = u.stacked ? 2 : keys.length;
  const next = (d: string, from: string): string | undefined => {
    const i = keys.indexOf(from);
    const j = d === 'left' ? i - 1 : d === 'right' ? i + 1 : d === 'up' ? i - cols : d === 'down' ? i + cols : -1;
    return keys[j];
  };
  const tile = tileOf(side);
  return (
    <View style={{ flex: 1, backgroundColor: color.ink }} testID="profile-picker">
      {/* Centred while it fits; a short window (a phone's browser held sideways, a split screen) scrolls. */}
      <ScrollPage contentStyle={{ minHeight: u.height, alignItems: 'center', justifyContent: 'center', padding: gap }}>
        <View style={{ marginBottom: u.size(24, 48) }}>
          <Lockup height={u.size(48, 72)} mood={picked ? 'awake' : 'still'} />
        </View>
        <Text variant="display" accessibilityRole="header" style={{ marginBottom: u.size(32, 72) }}>
          {t.title}
        </Text>
        <FocusGroup
          focusKey="profiles"
          boundary
          next={next}
          preferred={first}
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'center',
            maxWidth: cols * (side + 2 * gap),
          }}
        >
          {list.map((p) => (
            <Focusable
              key={p.id}
              focusKey={tileKey(p.id)}
              testID={tileKey(p.id)}
              label={profileName(p, t.main)}
              onPress={() => choose(p)}
              style={{ alignItems: 'center', margin: gap / 2, width: side + gap }}
            >
              {(focused) => (
                <>
                  <View style={{ width: side, height: side }}>
                    <Avatar profile={p} size={side} />
                    <Ring u={u} radius={tile.borderRadius + u.ringGap} on={focused} />
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.size(10, 20) }}>
                    {p.pin ? (
                      <View style={{ marginRight: u.size(4, 8) }} accessibilityLabel={t.locked}>
                        <Icon name="lock" size={u.size(16, 28)} color={color.ash} />
                      </View>
                    ) : null}
                    <Text variant="heading" numberOfLines={2} style={{ flexShrink: 1, textAlign: 'center' }}>
                      {profileName(p, t.main)}
                    </Text>
                  </View>
                  {p.kids ? (
                    <Text variant="caption" tone="ash">
                      {t.kids}
                    </Text>
                  ) : null}
                  {picked === p.id ? (
                    <View style={{ marginTop: u.size(8, 16) }}>
                      <Busy size={u.size(24, 40)} />
                    </View>
                  ) : null}
                </>
              )}
            </Focusable>
          ))}
          {canAdd ? (
            <Focusable
              focusKey={ADD}
              testID={ADD}
              label={t.add}
              onPress={add}
              style={{ alignItems: 'center', margin: gap / 2, width: side + gap }}
            >
              {(focused) => (
                <>
                  <View style={{ width: side, height: side }}>
                    <View style={[tile, { borderWidth: 1, borderColor: color.line2 }]}>
                      <Icon name="plus" size={Math.round(side * 0.36)} color={color.bone} />
                    </View>
                    <Ring u={u} radius={tile.borderRadius + u.ringGap} on={focused} />
                  </View>
                  <Text
                    variant="heading"
                    tone="ash"
                    numberOfLines={2}
                    style={{ marginTop: u.size(10, 20), textAlign: 'center' }}
                  >
                    {t.addShort}
                  </Text>
                </>
              )}
            </Focusable>
          ) : null}
        </FocusGroup>
      </ScrollPage>
      {/* From Settings on touch, the way out (a TV has Back). */}
      {closable && !u.tv ? (
        <View style={{ position: 'absolute', top: insets.top + 8, left: 16 }}>
          <BackButton close onPress={() => profiles.pick(false)} testID="profiles-close" />
        </View>
      ) : null}
      {asking ? (
        <PinDialog
          title={t.enter.replace('{name}', profileName(asking, t.main))}
          check={asking.pin!}
          onDone={() => open(asking)}
          onClose={() => setAsking(undefined)}
        />
      ) : null}
    </View>
  );
}

/** Asks for a PIN: the current one (`check`), or a new one (4 to 8 digits). `onClose` runs whenever it closes, before
 *  `onDone`; `onCancel`, when given, instead of it on Cancel and Back. */
export function PinDialog({
  title,
  check,
  onDone,
  onClose,
  onCancel,
}: {
  title: string;
  check?: string;
  onDone(pin: string): void;
  onClose(): void;
  onCancel?(): void;
}): ReactElement {
  const cancel = onCancel ?? onClose;
  const t = useStrings(shellStrings).pin;
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | undefined>();
  const submit = (): void => {
    const v = value.trim();
    if (check !== undefined ? v !== check : !/^\d{4,8}$/.test(v)) {
      setError(check !== undefined ? t.wrong : t.shape);
      return;
    }
    onClose();
    onDone(v);
  };
  return (
    <Dialog title={title} focusKey="pin-dialog" onClose={cancel} testID="pin-dialog">
      <TextField
        label={t.label}
        hideLabel
        value={value}
        onChangeText={(v) => {
          setValue(v.replace(/\D/g, '').slice(0, 8));
          setError(undefined);
        }}
        secret
        keyboard="numeric"
        autoFocus
        focusKey="pin-input"
        testID="pin-input"
        then="pin-ok"
        {...(error ? { error } : {})}
      />
      <DialogActions>
        <Button primary label={t.ok} focusKey="pin-ok" testID="pin-ok" onPress={submit} />
        <Button label={t.cancel} focusKey="pin-cancel" testID="pin-cancel" onPress={cancel} />
      </DialogActions>
    </Dialog>
  );
}
