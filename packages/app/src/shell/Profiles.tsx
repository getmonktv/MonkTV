// "Who's watching?": the profile picker, in place of the sections (at start with more than one profile or on a new device,
// or from Settings), as ARVIO's: the profiles and Add a profile (name, avatar or photo: shell/Avatar.tsx), which opens
// the new profile's guided setup. And the PIN dialog: a profile with a PIN opens after it.
import { useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStrings } from '../i18n';
import { nav, useBack } from '../nav';
import {
  AVATAR_COLORS,
  AVATAR_IDS,
  MAX_PROFILES,
  isDraft,
  profiles,
  switchProfile,
  useProfiles,
  type Profile,
} from '../state';
import {
  BackButton,
  Busy,
  Button,
  Dialog,
  FocusGroup,
  Focusable,
  Icon,
  Lockup,
  Text,
  TextField,
  color,
  useUi,
} from '../ui';
import { Avatar, ProfileDialog } from './Avatar';
import { useInitialFocus } from './screen';
import { shellStrings } from './strings';

/** A profile's name as shown: the main profile's default until it is named. */
export function profileName(p: Profile, main: string): string {
  return p.name.trim() || main;
}

const tileKey = (id: string): string => `profile-${id}`;
const ADD = 'profile-add';

/** A new profile: its name, avatar or photo, as ARVIO's Add profile (a free colour for its initial). The device's first
 *  profile (made on a new device) is filled in rather than added. It opens with its guided setup (`setup`). */
export function ProfileMaker({ onClose, onMade }: { onClose(): void; onMade(p: Profile): void }): ReactElement {
  const t = useStrings(shellStrings).profiles;
  const list = useProfiles((s) => s.list);
  const draft = list.find(isDraft);
  const [start] = useState(() => {
    const used = new Set(list.filter((p) => p !== draft).map((p) => p.color));
    const free = AVATAR_COLORS.findIndex((_, i) => !used.has(i));
    // As ARVIO: a new profile shows an avatar, a different one for each (7 steps apart: another category).
    return { color: Math.max(0, free), avatar: AVATAR_IDS[(list.length * 7) % AVATAR_IDS.length] };
  });
  return (
    <ProfileDialog
      title={t.addTitle}
      confirm={t.create}
      profile={{ name: '', ...start }}
      askName
      testID="profile-maker"
      onClose={onClose}
      onDone={(c) => {
        const fields = { name: c.name, color: start.color, ...(c.avatar ? { avatar: c.avatar } : {}) };
        const made = draft
          ? (profiles.edit(draft.id, { avatar: undefined, ...fields }), { ...draft, ...fields })
          : profiles.add({ ...fields, setup: true });
        if (!made) return;
        if (c.photo) void profiles.setPhoto(made.id, c.photo);
        onMade(made);
      }}
    />
  );
}

export function ProfilePicker(): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings).profiles;
  const all = useProfiles((s) => s.list);
  const list = all.filter((p) => !isDraft(p));
  const current = useProfiles((s) => s.current);
  const [making, setMaking] = useState(false);
  const canAdd = all.length < MAX_PROFILES || all.some(isDraft);
  const closable = useProfiles((s) => s.picking === 'closable');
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
  // At start every PIN is asked, the last profile used included; from Settings, not the one in use.
  const choose = (p: Profile): void => {
    if (p.pin && (p.id !== current || !closable)) setAsking(p);
    else open(p);
  };
  const side = u.stacked ? 104 : u.px(200);
  const gap = u.stacked ? 20 : u.px(48);
  const keys = list.map((p) => tileKey(p.id)).concat(canAdd ? [ADD] : []);
  const cols = u.stacked ? 2 : keys.length;
  const next = (d: string, from: string): string | undefined => {
    const i = keys.indexOf(from);
    const j = d === 'left' ? i - 1 : d === 'right' ? i + 1 : d === 'up' ? i - cols : d === 'down' ? i + cols : -1;
    return keys[j];
  };
  const radius = Math.round(side * 0.18);
  return (
    <View
      style={{ flex: 1, backgroundColor: color.ink, alignItems: 'center', justifyContent: 'center', padding: gap }}
      testID="profile-picker"
    >
      {/* From Settings on touch, the way out (a TV has Back). */}
      {closable && !u.tv ? (
        <View style={{ position: 'absolute', top: insets.top + 8, left: 16 }}>
          <BackButton close onPress={() => profiles.pick(false)} testID="profiles-close" />
        </View>
      ) : null}
      <View style={{ marginBottom: u.stacked ? 24 : u.px(48) }}>
        <Lockup height={u.stacked ? 48 : u.px(72)} mood={picked ? 'awake' : 'still'} />
      </View>
      <Text variant="display" accessibilityRole="header" style={{ marginBottom: u.stacked ? 32 : u.px(72) }}>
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
            ringRadius={radius + u.ringGap}
            onPress={() => choose(p)}
            style={{ alignItems: 'center', margin: gap / 2, width: side + gap }}
          >
            <Avatar profile={p} size={side} />
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.stacked ? 10 : u.px(20) }}>
              {p.pin ? (
                <View style={{ marginRight: u.stacked ? 4 : u.px(8) }} accessibilityLabel={t.locked}>
                  <Icon name="lock" size={u.stacked ? 16 : u.px(28)} color={color.ash} />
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
              <View style={{ marginTop: u.stacked ? 8 : u.px(16) }}>
                <Busy size={u.stacked ? 24 : u.px(40)} />
              </View>
            ) : null}
          </Focusable>
        ))}
        {canAdd ? (
          <Focusable
            focusKey={ADD}
            testID={ADD}
            label={t.add}
            ringRadius={radius + u.ringGap}
            onPress={() => setMaking(true)}
            style={{ alignItems: 'center', margin: gap / 2, width: side + gap }}
          >
            <View
              style={{
                width: side,
                height: side,
                borderRadius: radius,
                borderWidth: 1,
                borderColor: color.line2,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="plus" size={Math.round(side * 0.36)} color={color.bone} />
            </View>
            <Text
              variant="heading"
              tone="ash"
              numberOfLines={2}
              style={{ marginTop: u.stacked ? 10 : u.px(20), textAlign: 'center' }}
            >
              {t.add}
            </Text>
          </Focusable>
        ) : null}
      </FocusGroup>
      {making ? (
        <ProfileMaker
          onClose={() => setMaking(false)}
          onMade={(p) => {
            setMaking(false);
            open(p);
          }}
        />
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
  const u = useUi();
  const gap = u.stacked ? 10 : u.px(16);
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
      <View style={{ flexDirection: 'row', marginTop: gap }}>
        <View style={{ marginRight: gap }}>
          <Button primary label={t.ok} focusKey="pin-ok" testID="pin-ok" onPress={submit} />
        </View>
        <Button label={t.cancel} focusKey="pin-cancel" testID="pin-cancel" onPress={cancel} />
      </View>
    </Dialog>
  );
}
