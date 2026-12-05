// "Who's watching?": the profile picker, in place of the sections (at start with more than one profile or on a new device,
// or from Settings), as ARVIO's: the profiles and Add a profile (name, avatar, colour), which opens the new profile's
// guided setup. A profile's avatar (an emoji, else its initial, on its colour) and the PIN dialog. A profile with a PIN
// opens after it.
import { useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStrings } from '../i18n';
import { nav, useBack } from '../nav';
import {
  AVATARS,
  AVATAR_COLORS,
  MAX_PROFILES,
  isDraft,
  profiles,
  switchProfile,
  useProfiles,
  type Profile,
} from '../state';
import {
  BackButton,
  Button,
  Dialog,
  FocusGroup,
  Focusable,
  Icon,
  PageGlow,
  Text,
  TextField,
  color,
  useUi,
  veil,
} from '../ui';
import { useInitialFocus } from './screen';
import { shellStrings } from './strings';

/** A profile's name as shown: the main profile's default until it is named. */
export function profileName(p: Profile, main: string): string {
  return p.name.trim() || main;
}

/** The profile's colour and its avatar (else its initial); `size` is its side. */
export function Avatar({
  profile,
  size,
}: {
  profile: Pick<Profile, 'name' | 'color' | 'avatar'>;
  size: number;
}): ReactElement {
  const t = useStrings(shellStrings).profiles;
  const initial = profile.avatar ?? Array.from(profile.name.trim() || t.main)[0]!.toUpperCase();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.18),
        backgroundColor: AVATAR_COLORS[profile.color % AVATAR_COLORS.length],
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text
        style={{
          color: '#FFFFFF',
          fontSize: Math.round(size * (profile.avatar ? 0.58 : 0.5)),
          lineHeight: size,
          fontWeight: '700',
          textAlign: 'center',
        }}
      >
        {initial}
      </Text>
    </View>
  );
}

const tileKey = (id: string): string => `profile-${id}`;
const ADD = 'profile-add';

/** A new profile: its name, avatar and colour, as ARVIO's Add profile. The device's first profile (made on a new device)
 *  is filled in rather than added. It opens with its guided setup (`setup`). */
export function ProfileMaker({ onClose, onMade }: { onClose(): void; onMade(p: Profile): void }): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings).profiles;
  const list = useProfiles((s) => s.list);
  const draft = list.find(isDraft);
  const used = new Set(list.filter((p) => p !== draft).map((p) => p.color));
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<string>(AVATARS[list.length % AVATARS.length]!);
  const [tone, setTone] = useState(() =>
    Math.max(
      0,
      AVATAR_COLORS.findIndex((_, i) => !used.has(i)),
    ),
  );
  const [error, setError] = useState<string | undefined>();
  const side = u.stacked ? 40 : u.px(64);
  const gap = u.stacked ? 6 : u.px(10);
  const make = (): void => {
    const n = name.trim().slice(0, 40);
    if (!n) {
      setError(t.nameNeeded);
      return;
    }
    const made = draft
      ? (profiles.edit(draft.id, { name: n, avatar, color: tone }), { ...draft, name: n, avatar, color: tone })
      : profiles.add({ name: n, avatar, color: tone, setup: true });
    if (made) onMade(made);
  };
  return (
    <Dialog title={t.addTitle} focusKey="profile-maker" onClose={onClose} testID="profile-maker">
      <View style={{ alignItems: 'center', marginBottom: gap }}>
        <Avatar profile={{ name: name || t.main, color: tone, avatar }} size={u.stacked ? 72 : u.px(112)} />
      </View>
      <TextField
        label={t.name}
        value={name}
        onChangeText={(v) => {
          setName(v);
          setError(undefined);
        }}
        returnKeyType="done"
        focusKey="profile-maker-name"
        testID="profile-maker-name"
        {...(error ? { error } : {})}
        onSubmit={make}
      />
      <FocusGroup
        focusKey="profile-maker-avatars"
        style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: gap }}
      >
        {AVATARS.map((a) => (
          <Focusable
            key={a}
            focusKey={`profile-avatar-${a}`}
            testID={`profile-avatar-${AVATARS.indexOf(a)}`}
            label={a}
            checked={avatar === a}
            ringRadius={side / 2}
            onPress={() => setAvatar(a)}
            style={{
              width: side,
              height: side,
              borderRadius: side / 2,
              margin: gap / 2,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: avatar === a ? AVATAR_COLORS[tone] : 'transparent',
            }}
          >
            <Text style={{ fontSize: Math.round(side * 0.6), lineHeight: side, textAlign: 'center' }}>{a}</Text>
          </Focusable>
        ))}
      </FocusGroup>
      <ColorSwatches value={tone} onPick={setTone} label={t.color} />
      <Button primary label={t.create} focusKey="profile-maker-ok" testID="profile-maker-ok" onPress={make} />
    </Dialog>
  );
}

/** The avatar colours in a row, the chosen one checked (a new profile, a profile's page). */
export function ColorSwatches({
  value,
  onPick,
  label,
}: {
  value: number;
  onPick(i: number): void;
  label: string;
}): ReactElement {
  const u = useUi();
  const side = u.stacked ? 36 : u.px(64);
  const gap = u.stacked ? 10 : u.px(18);
  const swatch = (i: number): string => `settings-profile-color-${i}`;
  const at = (key: string): number => Number(key.slice(key.lastIndexOf('-') + 1));
  return (
    <FocusGroup
      focusKey="settings-profile-colors"
      next={(d, from) => {
        const j = at(from) + (d === 'left' ? -1 : d === 'right' ? 1 : 0);
        return d !== 'up' && d !== 'down' && AVATAR_COLORS[j] ? swatch(j) : undefined;
      }}
      preferred={swatch(value)}
      style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: gap }}
    >
      {AVATAR_COLORS.map((c, i) => (
        <Focusable
          key={c}
          focusKey={swatch(i)}
          testID={swatch(i)}
          label={`${label} ${i + 1}`}
          checked={value === i}
          ringRadius={side / 2}
          onPress={() => onPick(i)}
          style={{
            width: side,
            height: side,
            borderRadius: side / 2,
            marginRight: gap,
            marginBottom: gap,
            backgroundColor: c,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {value === i ? <Icon name="check" size={side * 0.55} color="#FFFFFF" /> : null}
        </Focusable>
      ))}
    </FocusGroup>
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
  useInitialFocus(list.some((p) => p.id === current) ? tileKey(current) : ADD);
  // From Settings, Back keeps the profile in use; at start it goes on to the exit prompt.
  useBack(() => {
    if (!closable) return false;
    profiles.pick(false);
    return true;
  });
  // One switch at a time: a second pick while a profile's data loads is ignored.
  const switching = useRef(false);
  const open = (p: Profile): void => {
    if (switching.current) return;
    switching.current = true;
    // The sections start over before the picker closes, so the old ones never show (nor mount) for the new profile.
    void switchProfile(p.id, p.id !== current ? () => nav.restart() : undefined).finally(() => {
      switching.current = false;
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
      <PageGlow />
      {/* From Settings on touch, the way out (a TV has Back). */}
      {closable && !u.tv ? (
        <View style={{ position: 'absolute', top: insets.top + 8, left: 16 }}>
          <BackButton close onPress={() => profiles.pick(false)} testID="profiles-close" />
        </View>
      ) : null}
      <Text variant="display" accessibilityRole="header" style={{ marginBottom: u.stacked ? 32 : u.px(72) }}>
        {t.title}
      </Text>
      <FocusGroup
        focusKey="profiles"
        boundary
        next={next}
        preferred={list.some((p) => p.id === current) ? tileKey(current) : ADD}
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
            ringRadius={Math.round(side * 0.18) + u.ringGap}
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
                borderWidth: 2,
                borderColor: veil(0.25),
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="plus" size={Math.round(side * 0.36)} color={color.ash} />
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
        returnKeyType="done"
        focusKey="pin-input"
        testID="pin-input"
        {...(error ? { error } : {})}
        onSubmit={submit}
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
